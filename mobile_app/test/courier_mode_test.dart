import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/services/courier_profile.dart';
import 'package:sangoub_customer_app/core/services/courier_service.dart';
import 'package:sangoub_customer_app/models/notification_tap.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/courier_controller.dart';
import 'package:sangoub_customer_app/screens/courier/courier_home_screen.dart';
import 'package:sangoub_customer_app/screens/courier/courier_order_screen.dart';

import 'bundled_fonts.dart';

class _FakeProfileStore extends Fake implements CourierProfileStore {
  _FakeProfileStore(this.profile);
  final CourierProfile? profile;

  @override
  Future<CourierProfile?> load() async => profile;
}

class _Courier extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => true;

  @override
  String? get authenticatedUserId => 'c1';

  @override
  UserModel? get currentUser =>
      UserModel(id: 'c1', name: 'أيمن', email: 'c@x.test', phone: '');
}

String _token(Map<String, dynamic> claims) {
  String part(Object value) =>
      base64Url.encode(utf8.encode(jsonEncode(value))).replaceAll('=', '');
  return '${part({'alg': 'HS256'})}.${part(claims)}.signature';
}

Position _position({double accuracy = 20}) => Position(
  latitude: 30.01,
  longitude: 31.73,
  timestamp: DateTime.now(),
  accuracy: accuracy,
  altitude: 0,
  altitudeAccuracy: 0,
  heading: 0,
  headingAccuracy: 0,
  speed: 0,
  speedAccuracy: 0,
);

/// A fake Sangoub server that records the courier's calls.
class _Server {
  final calls = <Map<String, dynamic>>[];
  List<Map<String, dynamic>> tasks = [];
  List<Map<String, dynamic>> requests = [];
  List<Map<String, dynamic>> history = [];
  Map<String, dynamic> earnings = {
    'today': {'count': 0, 'cash': 0, 'fees': 0, 'averageMinutes': null},
    'yesterday': {'count': 0, 'cash': 0, 'fees': 0, 'averageMinutes': null},
    'week': {'count': 0, 'cash': 0, 'fees': 0, 'averageMinutes': null},
    'days': {'today': '2026-12-16', 'yesterday': '2026-12-15'},
    'trips': [],
  };

  CourierService service() => CourierService(
    token: () async => 'token',
    client: MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      calls.add(body);
      final Object reply = switch (body['action']) {
        'portal-active' => {'items': tasks},
        'courier-dispatch-inbox' => {'enabled': true, 'requests': requests},
        'respond-to-dispatch' => {'ok': true, 'assigned': body['accept']},
        'portal-history' => {'items': history, 'nextCursor': null},
        'courier-earnings' => earnings,
        'courier-handover-code' => {'code': '4821'},
        _ => {'ok': true},
      };
      return http.Response.bytes(
        utf8.encode(jsonEncode(reply)),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    }),
  );

  Iterable<Map<String, dynamic>> actions(String action) =>
      calls.where((call) => call['action'] == action);
}

class _PhotoProfiles extends CourierProfileStore {
  @override
  Future<CourierProfile?> load() async =>
      const CourierProfile(fullName: 'أيمن', courierStatus: 'active');
}

void main() {
  group('who gets the courier screens', () {
    test('reads the sign-in method from the session token', () {
      expect(
        AuthProvider.sessionAuthMethod(
          _token({
            'amr': [
              {'method': 'password', 'timestamp': 1},
            ],
          }),
        ),
        'password',
      );
      expect(
        AuthProvider.sessionAuthMethod(
          _token({
            'amr': [
              {'method': 'oauth', 'timestamp': 1},
            ],
          }),
        ),
        'oauth',
      );
    });

    test('an unreadable or missing token never opens the courier screens', () {
      expect(AuthProvider.sessionAuthMethod(null), isNull);
      expect(AuthProvider.sessionAuthMethod('not-a-token'), isNull);
      expect(AuthProvider.sessionAuthMethod(_token({'sub': 'x'})), isNull);
    });
  });

  test('a task reads pickup readiness, money to collect and the address', () {
    final task = CourierTask.fromMap({
      'id': 'o1',
      'orderNumber': 'SNG-1',
      'orderStatus': 'ready',
      'profileName': 'أحمد',
      'phone': '01012345678',
      'ministry': 'وزارة الإسكان',
      'floorNumber': '3',
      'roomNumber': '12',
      'amountToCollect': 150,
      'paymentMethod': 'cash',
      'received': false,
      'items': [
        {
          'quantity': 2,
          'product': {'name': 'شاي'},
        },
      ],
      'pickupPoints': [
        {'storeId': 's1', 'name': 'ماركت', 'address': 'الحي الحكومي'},
        {'storeId': 's2', 'name': 'صيدلية', 'address': ''},
      ],
      'stops': [
        {'storeId': 's1', 'status': 'ready', 'issueOpen': false},
        {'storeId': 's2', 'status': 'ready', 'issueOpen': true},
      ],
    });
    expect(task.address, 'وزارة الإسكان، دور 3، مكتب 12');
    expect(task.amountToCollect, 150);
    expect(task.items.single.name, 'شاي');
    expect(task.pickupPoints.first.ready, isTrue);
    // A store with an open problem is not ready for pickup.
    expect(task.pickupPoints.last.ready, isFalse);
    expect(task.onTheWay, isFalse);
  });

  test('a new nearby request is announced once and can be accepted', () async {
    final server = _Server()
      ..requests = [
        {
          'id': 'r1',
          'storeName': 'ماركت',
          'orderNumber': 'SNG-9',
          'expiresAt': DateTime.now()
              .add(const Duration(seconds: 60))
              .toUtc()
              .toIso8601String(),
        },
      ];
    final announced = <String>[];
    final controller = CourierController(
      service: server.service(),
      onNewRequest: (request) => announced.add(request.id),
    );
    addTearDown(controller.dispose);
    await controller.checkInbox();
    await controller.checkInbox();
    expect(announced, ['r1']);
    expect(controller.requests.single.storeName, 'ماركت');

    expect(await controller.respond(controller.requests.single, true), isTrue);
    expect(server.actions('respond-to-dispatch').single, {
      'action': 'respond-to-dispatch',
      'requestId': 'r1',
      'accept': true,
    });
    expect(controller.requests, isEmpty);
  });

  test(
    'going available shares the first precise position and going off says so',
    () async {
      final server = _Server();
      final positions = StreamController<Position>.broadcast();
      addTearDown(positions.close);
      final controller = CourierController(
        service: server.service(),
        positions: () => positions.stream,
        ensurePermission: () async {},
      );
      addTearDown(controller.dispose);

      final switching = controller.setAvailable(true);
      await pumpEventQueue();
      positions.add(_position(accuracy: 400));
      positions.add(_position(accuracy: 25));
      await switching;

      expect(controller.available, isTrue);
      final shared = server.actions('courier-availability').single;
      expect(shared['available'], isTrue);
      expect((shared['coordinates'] as Map)['accuracy'], 25);

      await controller.setAvailable(false);
      expect(controller.available, isFalse);
      expect(server.actions('courier-availability').last, {
        'action': 'courier-availability',
        'available': false,
      });
    },
  );

  test('a courier carrying an order stops taking nearby requests', () async {
    final server = _Server();
    final positions = StreamController<Position>.broadcast();
    addTearDown(positions.close);
    final controller = CourierController(
      service: server.service(),
      positions: () => positions.stream,
      ensurePermission: () async {},
    );
    addTearDown(controller.dispose);
    final switching = controller.setAvailable(true);
    await pumpEventQueue();
    positions.add(_position());
    await switching;
    expect(controller.available, isTrue);

    server.tasks = [
      {'id': 'o1', 'orderNumber': 'SNG-1', 'orderStatus': 'ready'},
    ];
    await controller.refreshTasks();
    expect(controller.hasActiveTask, isTrue);
    expect(controller.available, isFalse);
  });

  test('a courier carrying an order shares the trip, then stops', () async {
    final server = _Server();
    final trip = StreamController<Position>.broadcast();
    addTearDown(trip.close);
    final controller = CourierController(
      service: server.service(),
      tripPositions: () => trip.stream,
      ensurePermission: () async {},
    );
    addTearDown(controller.dispose);
    server.tasks = [
      {'id': 'o1', 'orderNumber': 'SNG-1', 'orderStatus': 'ready'},
    ];
    await controller.refreshTasks();
    await pumpEventQueue();
    expect(controller.tripOrderId, 'o1');

    trip.add(_position(accuracy: 400));
    trip.add(_position());
    await pumpEventQueue();
    // A second position within ten seconds is not sent again.
    trip.add(_position());
    await pumpEventQueue();
    expect(server.actions('courier-location').toList(), [
      {
        'action': 'courier-location',
        'orderId': 'o1',
        'active': true,
        'coordinates': {'latitude': 30.01, 'longitude': 31.73},
      },
    ]);

    server.tasks = [];
    await controller.refreshTasks();
    expect(controller.tripOrderId, isNull);
    expect(trip.hasListener, isFalse);
  });

  test('a courier who left the app available is available when it opens, '
      'and again after delivering', () async {
    final server = _Server();
    final positions = StreamController<Position>.broadcast();
    addTearDown(positions.close);
    final remembered = <bool>[];
    final controller = CourierController(
      service: server.service(),
      positions: () => positions.stream,
      tripPositions: () => const Stream<Position>.empty(),
      ensurePermission: () async {},
      wantedAvailable: () async => true,
      rememberAvailable: (value) async => remembered.add(value),
    );
    addTearDown(controller.dispose);
    controller.start();
    for (var i = 0; i < 5 && !controller.switching; i++) {
      await pumpEventQueue();
    }
    positions.add(_position());
    await pumpEventQueue();
    expect(controller.available, isTrue);

    server.tasks = [
      {'id': 'o1', 'orderNumber': 'SNG-1', 'orderStatus': 'ready'},
    ];
    await controller.refreshTasks();
    expect(controller.available, isFalse);

    server.tasks = [];
    await controller.refreshTasks();
    await pumpEventQueue();
    positions.add(_position());
    await pumpEventQueue();
    expect(controller.available, isTrue);
    // Only the courier's own taps change the kept choice.
    expect(remembered, isEmpty);

    await controller.setAvailable(false);
    expect(remembered, [false]);
    server.tasks = [];
    await controller.refreshTasks();
    await pumpEventQueue();
    expect(controller.available, isFalse);
  });

  test('going available uses the phone position at once when the live '
      'positions are slow', () async {
    final server = _Server();
    final controller = CourierController(
      service: server.service(),
      positions: () => const Stream<Position>.empty(),
      quickPosition: () async => _position(accuracy: 120),
      ensurePermission: () async {},
      wantedAvailable: () async => false,
      rememberAvailable: (_) async {},
    );
    addTearDown(controller.dispose);
    await controller.setAvailable(true);
    expect(controller.available, isTrue);
    expect(server.actions('courier-availability').single['available'], true);
  });

  test('delivery sends the code and the cash to collect', () async {
    final server = _Server();
    final controller = CourierController(service: server.service());
    addTearDown(controller.dispose);
    final task = CourierTask.fromMap({
      'id': 'o1',
      'orderNumber': 'SNG-1',
      'orderStatus': 'with_courier',
      'amountToCollect': 80,
    });
    await controller.deliver(task, code: '1234');
    expect(server.actions('deliver').single, {
      'action': 'deliver',
      'orderId': 'o1',
      'otpCode': '1234',
      'collectedAmount': 80.0,
    });
  });

  test('earnings and history read the server totals', () async {
    final server = _Server()
      ..earnings = {
        'today': {'count': 2, 'cash': 150, 'fees': 30, 'averageMinutes': 18},
        'yesterday': {'count': 0, 'cash': 0, 'fees': 0},
        'week': {'count': 5, 'cash': 400, 'fees': 75, 'averageMinutes': 20},
        'days': {'today': '2026-12-16', 'yesterday': '2026-12-15'},
        'trips': [
          {
            'id': 't1',
            'orderNumber': 'SNG-123456',
            'storeName': 'ماركت',
            'day': '2026-12-16',
            'total': 150,
            'cash': 150,
            'paymentMethod': 'cash',
            'minutes': 18,
          },
        ],
      }
      ..history = [
        {
          'id': 'h1',
          'orderNumber': 'SNG-5',
          'orderStatus': 'delivered',
          'storeName': 'صيدلية',
          'total': 90,
          'deliveryFee': 15,
          'paymentMethod': 'instapay',
        },
      ];
    final service = server.service();
    final earnings = await service.earnings();
    expect(earnings.today.count, 2);
    expect(earnings.today.cash, 150);
    expect(earnings.trips.single.minutes, 18);
    // An older server without the month total still reads.
    expect(earnings.month, isNull);
    final page = await service.history();
    expect(page.items.single.storeName, 'صيدلية');
    expect(page.items.single.delivered, isTrue);
    expect(page.nextCursor, isNull);
  });

  test('order details: steps, item prices and what is paid', () {
    final task = CourierTask.fromMap({
      'id': 'o1',
      'orderNumber': 'SNG-2',
      'orderStatus': 'ready',
      'paymentMethod': 'card',
      'paymentStatus': 'paid',
      'total': 120,
      'items': [
        {
          'quantity': 2,
          'selectedOptions': {'size': 'كبير'},
          'product': {'name': 'عصير', 'price': 50, 'imageUrl': 'https://x/y.jpg'},
        },
      ],
      'pickupPoints': [
        {
          'storeId': 's1',
          'name': 'كافيه',
          'coordinates': {'latitude': 30.16, 'longitude': 31.62},
        },
      ],
      'stops': [
        {'storeId': 's1', 'status': 'ready'},
      ],
    });
    expect(task.pickupPoints.single.latitude, 30.16);
    expect(task.step, 1);
    expect(task.readyPickup?.storeId, 's1');
    expect(task.paidOnline, isTrue);
    expect(task.itemsTotal, 100);
    expect(task.items.single.options, ['كبير']);
    expect(task.items.single.imageUrl, 'https://x/y.jpg');
  });

  testWidgets('the courier app opens an order and confirms delivery', (
    tester,
  ) async {
    await loadBundledTestFonts();
    final server = _Server()
      ..tasks = [
        {
          'id': 'o1',
          'orderNumber': 'SNG-7',
          'orderStatus': 'with_courier',
          'profileName': 'منى',
          'phone': '01012345678',
          'paymentMethod': 'cash',
          'total': 95,
          'amountToCollect': 95,
          'items': [
            {
              'quantity': 1,
              'product': {'name': 'قهوة', 'price': 80},
            },
          ],
          'pickupPoints': [
            {'storeId': 's1', 'name': 'كافيه', 'address': ''},
          ],
          'stops': [
            {'storeId': 's1', 'status': 'picked_up'},
          ],
          'received': true,
        },
      ];
    final controller = CourierController(service: server.service());
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => _Courier(),
        child: MaterialApp(
          home: CourierHomeScreen(
            controller: controller,
            pushStatus: (_) async => true,
          ),
        ),
      ),
    );
    await tester.runAsync(() async {
      await controller.refreshTasks();
      await controller.refreshEarnings();
    });
    await tester.pump();

    expect(find.text('الكابتن أيمن'), findsOneWidget);
    expect(find.text('#SNG-7'), findsOneWidget);
    expect(find.text('الرئيسية'), findsOneWidget);
    expect(find.text('المحفظة'), findsOneWidget);

    final open = find.byKey(const ValueKey('courier-open-o1'));
    await tester.ensureVisible(open);
    await tester.pump();
    await tester.tap(open);
    await tester.pumpAndSettle();
    expect(find.text('تفاصيل الطلب'), findsOneWidget);

    final confirm = find.byKey(const ValueKey('courier-delivery-confirm'));
    expect(confirm, findsOneWidget, reason: 'the next step needs no scrolling');
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('courier-collected')),
      200,
      scrollable: find
          .descendant(
            of: find.byType(CourierOrderScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.enterText(
      find.byKey(const ValueKey('courier-delivery-code')),
      '4321',
    );
    // The page moves the code above the keyboard first.
    await tester.pumpAndSettle();
    final collected = find.byKey(const ValueKey('courier-collected'));
    await tester.ensureVisible(collected);
    await tester.pump();
    await tester.tap(collected);
    await tester.pump();
    await tester.tap(confirm);
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pump();

    expect(server.actions('deliver').single['otpCode'], '4321');
    expect(server.actions('deliver').single['collectedAmount'], 95);

    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });

  testWidgets('a phone without notifications is told how to turn them on', (
    tester,
  ) async {
    await loadBundledTestFonts();
    final server = _Server();
    final controller = CourierController(service: server.service());
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => _Courier(),
        child: MaterialApp(
          home: CourierHomeScreen(
            controller: controller,
            pushStatus: (_) async => false,
          ),
        ),
      ),
    );
    await tester.runAsync(controller.refreshTasks);
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const ValueKey('courier-push-off')), findsOneWidget);
    expect(find.text('تفعيل الإشعارات'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });

  testWidgets('a courier without a photo is reminded until he closes it', (
    tester,
  ) async {
    await loadBundledTestFonts();
    final profiles = _PhotoProfiles();
    final controller = CourierController(service: _Server().service(), profiles: profiles);
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => _Courier(),
        child: MaterialApp(
          home: CourierHomeScreen(controller: controller, pushStatus: (_) async => true),
        ),
      ),
    );
    await tester.runAsync(controller.refreshProfile);
    await tester.pump();
    await tester.pump();
    final reminder = find.byKey(const ValueKey('courier-no-photo'));
    expect(reminder, findsOneWidget);
    await tester.tap(find.text('لاحقًا'));
    await tester.pump();
    expect(reminder, findsNothing);

    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });

  testWidgets('a tapped notification opens the courier order it is about', (
    tester,
  ) async {
    await loadBundledTestFonts();
    final server = _Server()
      ..tasks = [
        {
          'id': 'o1',
          'orderNumber': 'SNG-7',
          'orderStatus': 'ready',
          'profileName': 'أحمد',
          'paymentMethod': 'cash',
          'total': 95,
          'amountToCollect': 95,
          'items': <Object>[],
          'pickupPoints': <Object>[],
          'stops': <Object>[],
          'received': true,
        },
      ];
    final controller = CourierController(service: server.service());
    final screen = GlobalKey<CourierHomeScreenState>();
    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => _Courier(),
        child: MaterialApp(
          home: CourierHomeScreen(
            key: screen,
            controller: controller,
            pushStatus: (_) async => true,
          ),
        ),
      ),
    );
    await tester.pump();

    // An order that is not the courier's opens the tasks, not a page.
    await tester.runAsync(
      () => screen.currentState!.openNotification(
        const NotificationTap(screen: 'courier-tasks', targetId: 'other'),
      ),
    );
    await tester.pump();
    expect(find.byType(CourierOrderScreen), findsNothing);

    await tester.runAsync(
      () => screen.currentState!.openNotification(
        const NotificationTap(screen: 'courier-tasks', targetId: 'o1'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(CourierOrderScreen), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });

  test(
    'presence reports gps_off and permission_denied from the phone',
    () async {
      final server = _Server();
      final controller = CourierController(
        service: server.service(),
        wantedAvailable: () async => false,
        locationStatusCheck: () async => 'gps_off',
      );
      addTearDown(controller.dispose);
      controller.start();
      await pumpEventQueue();
      final call = server.actions('courier-presence').last;
      expect(call['receiving'], isFalse);
      expect(call['locationStatus'], 'gps_off');
    },
  );

  test(
    'on-duty store courier sends receiving=true and GPS position, then false when off duty',
    () async {
      final server = _Server();
      final controller = CourierController(
        service: server.service(),
        profiles: _FakeProfileStore(const CourierProfile(storeId: 'store-1')),
        wantedAvailable: () async => false,
        locationStatusCheck: () async => 'ok',
        quickPosition: () async => _position(accuracy: 25),
      );
      addTearDown(controller.dispose);

      await controller.refreshProfile();
      await pumpEventQueue();
      final onDutyCall = server.actions('courier-presence').last;
      expect(onDutyCall['receiving'], isTrue);
      expect(onDutyCall['locationStatus'], 'ok');
      expect((onDutyCall['coordinates'] as Map)['latitude'], 30.01);
      expect((onDutyCall['coordinates'] as Map)['longitude'], 31.73);
      expect((onDutyCall['coordinates'] as Map)['accuracy'], 25);

      expect(await controller.setWorking(false), isTrue);
      await pumpEventQueue();
      final offDutyCall = server.actions('courier-presence').last;
      expect(offDutyCall['receiving'], isFalse);
      expect(offDutyCall.containsKey('coordinates'), isFalse);
    },
  );

  testWidgets(
    'ready order shows handover code without a bypass pickup button',
    (tester) async {
      await loadBundledTestFonts();
      final server = _Server()
        ..tasks = [
          {
            'id': 'o2',
            'orderNumber': 'SNG-42',
            'orderStatus': 'ready',
            'profileName': 'سارة',
            'phone': '01099999999',
            'paymentMethod': 'cash',
            'total': 120,
            'amountToCollect': 120,
            'items': [
              {
                'quantity': 1,
                'product': {'name': 'فول', 'price': 100},
              },
            ],
            'pickupPoints': [
              {'storeId': 's1', 'name': 'فول وفلافل', 'address': ''},
            ],
            'stops': [
              {'storeId': 's1', 'status': 'ready', 'issueOpen': false},
            ],
            'received': false,
          },
        ];
      final controller = CourierController(service: server.service());
      await tester.runAsync(controller.refreshTasks);
      await tester.pumpWidget(
        MaterialApp(
          home: CourierOrderScreen(orderId: 'o2', controller: controller),
        ),
      );
      await tester.pumpAndSettle();

      final handoverFinder = find.byKey(const ValueKey('courier-handover-s1'));
      await tester.scrollUntilVisible(
        handoverFinder,
        200,
        scrollable: find
            .descendant(
              of: find.byType(CourierOrderScreen),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      await tester.pumpAndSettle();

      expect(handoverFinder, findsOneWidget);
      expect(find.byKey(const ValueKey('courier-pickup-s1')), findsNothing);
      final refreshFinder = find.byKey(
        const ValueKey('courier-handover-refresh'),
      );
      await tester.scrollUntilVisible(
        refreshFinder,
        150,
        scrollable: find
            .descendant(
              of: find.byType(CourierOrderScreen),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      expect(refreshFinder, findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      controller.dispose();
    },
  );
}
