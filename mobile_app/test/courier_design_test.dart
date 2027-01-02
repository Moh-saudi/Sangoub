import 'dart:async';
import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:latlong2/latlong.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/design/design.dart';
import 'package:sangoub_customer_app/core/services/courier_profile.dart';
import 'package:sangoub_customer_app/core/services/courier_service.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/customer_notification.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/courier_controller.dart';
import 'package:sangoub_customer_app/providers/notification_inbox_provider.dart';
import 'package:sangoub_customer_app/screens/courier/courier_home_screen.dart';
import 'package:sangoub_customer_app/screens/courier/courier_offer_dialog.dart';
import 'package:sangoub_customer_app/screens/courier/courier_order_screen.dart';
import 'package:sangoub_customer_app/screens/courier/courier_route_map.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

class _Courier extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => true;
  @override
  String? get authenticatedUserId => 'c1';
  @override
  UserModel? get currentUser =>
      UserModel(id: 'c1', name: 'أيمن', email: 'c@x.test', phone: '');
}

String? _avatar;

class _Profiles extends CourierProfileStore {
  _Profiles({this.storeId});
  final String? storeId;

  @override
  Future<CourierProfile?> load() async => CourierProfile(
    fullName: 'أيمن سعيد',
    storeId: storeId,
    phone: '01012345678',
    courierStatus: 'active',
    avatarUrl: _avatar,
    vehiclePlate: 'س ع ق 194',
  );
}

class _Inbox extends Fake
    with ChangeNotifier
    implements NotificationInboxProvider {
  @override
  List<CustomerNotification> notifications = [
    CustomerNotification.fromMap({
      'id': 'n1',
      'title': 'طلب توصيل جديد #SNG-D014B565CE58',
      'body': 'كشري التحرير جهّز الطلب. روح استلمه.',
      'target_screen': 'courier-tasks',
      'targetId': 'o1',
      'is_read': false,
      'created_at': DateTime.now()
          .subtract(const Duration(minutes: 4))
          .toUtc()
          .toIso8601String(),
    }),
    CustomerNotification.fromMap({
      'id': 'n2',
      'title': 'رسالة من الإدارة',
      'body': 'اتسجلت تسوية 250 ج.م في حسابك.',
      'is_read': true,
      'created_at': DateTime.now()
          .subtract(const Duration(hours: 5))
          .toUtc()
          .toIso8601String(),
    }),
  ];
  @override
  int get unreadCount => notifications.where((item) => !item.isRead).length;
  @override
  bool get isLoading => false;
  @override
  String? get errorMessage => null;
  @override
  Future<void> refresh() async {}
  @override
  Future<void> markRead(String id, {bool all = false}) async {}
}

/// A drawn sign, standing in for a store's picture.
Future<String> _sign() async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawRect(
    const Rect.fromLTWH(0, 0, 200, 200),
    Paint()..color = const Color(0xFF8B1E1E),
  );
  canvas.drawCircle(
    const Offset(100, 110),
    62,
    Paint()..color = const Color(0xFFF7D9A0),
  );
  canvas.drawRect(
    const Rect.fromLTWH(38, 48, 124, 26),
    Paint()..color = const Color(0xFFFFFFFF),
  );
  final image = await recorder.endRecording().toImage(200, 200);
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  return 'data:image/png;base64,${base64Encode(bytes!.buffer.asUint8List())}';
}

Map<String, dynamic> _order(
  String id,
  String number, {
  String status = 'ready',
  String store = 'كشري التحرير',
  String stop = 'ready',
  double tip = 0,
  String payment = 'cash',
  int minutes = 2,
  String? logo,
}) => {
  'id': id,
  'orderNumber': number,
  'orderStatus': status,
  'profileName': 'منى عبد الله',
  'phone': '01098765432',
  'ministry': 'وزارة الإسكان',
  'floorNumber': '3',
  'roomNumber': '12',
  'coordinates': {'latitude': 30.016, 'longitude': 31.738},
  'paymentMethod': payment,
  'paymentStatus': payment == 'card' ? 'paid' : 'pending',
  'total': 145 + tip,
  'tip': tip,
  'amountToCollect': payment == 'cash' ? 145 + tip : 0,
  'createdAt': DateTime.now()
      .subtract(Duration(minutes: minutes))
      .toUtc()
      .toIso8601String(),
  'items': [
    {
      'quantity': 2,
      'selectedOptions': {'size': 'كبير'},
      'product': {'name': 'كشري باللحمة', 'price': 45},
    },
    {
      'quantity': 1,
      'product': {'name': 'أرز باللبن', 'price': 25},
    },
  ],
  'pickupPoints': [
    {
      'storeId': 's1',
      'name': store,
      'address': 'الحي الحكومي، مبنى 4',
      'coordinates': {'latitude': 30.010, 'longitude': 31.730},
      'logoUrl': ?logo,
    },
  ],
  'stops': [
    {'storeId': 's1', 'status': stop, 'issueOpen': false},
  ],
  'received': stop == 'picked_up',
};

class _Server {
  List<Map<String, dynamic>> tasks = [];
  List<Map<String, dynamic>> requests = [];
  Map<String, dynamic>? delivered;
  bool offDuty = false;
  Map<String, dynamic> missed = {'count': 0, 'net': 0};

  CourierService service() => CourierService(
    token: () async => 'token',
    client: MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      if (body['action'] == 'deliver') delivered = body;
      if (body['action'] == 'courier-duty') offDuty = body['working'] != true;
      final Object reply = switch (body['action']) {
        'portal-active' => {'items': tasks},
        'courier-dispatch-inbox' => {'enabled': true, 'requests': requests},
        'portal-history' => {
          'items': [
            for (final (index, store) in [
              'كشري التحرير',
              'صيدلية النور',
              'سوبر ماركت هايبر',
            ].indexed)
              {
                'id': 'h$index',
                'orderNumber': 'SG-10$index',
                'orderStatus': index == 2 ? 'cancelled' : 'delivered',
                'storeName': store,
                'total': 130 + index * 15,
                'deliveryFee': 25,
                'tip': index == 0 ? 10 : 0,
                'paymentMethod': index == 0 ? 'cash' : 'card',
                'createdAt': '2026-12-31T10:00:00Z',
                'readyAt': '2026-12-31T10:12:00Z',
                'pickedUpAt': '2026-12-31T10:15:00Z',
                'deliveredAt': '2026-12-31T10:33:00Z',
              },
          ],
          'nextCursor': null,
        },
        'courier-missed' when body['seen'] == true => missed = {
          'count': 0,
          'net': 0,
        },
        'courier-missed' => missed,
        'courier-handover-code' => {'code': '4821'},
        'courier-account' => {
          'balance': -85.5,
          'cashHeld': 120,
          'commissionPercent': 15,
          'cashLimit': 1500,
          'blocked': false,
          'offDuty': offDuty,
          'nationalId': '29501011234567',
          'drugTestStatus': 'passed',
          'entries': [
            {
              'kind': 'trip',
              'orderNumber': 'SG-100',
              'deliveryFee': 25,
              'commission': 3.75,
              'tip': 10,
              'cashCollected': 130,
              'amount': -98.75,
              'createdAt': '2026-12-31T10:33:00Z',
            },
            {
              'kind': 'settlement',
              'method': 'vodafone_cash',
              'amount': 50,
              'createdAt': '2026-12-31T12:00:00Z',
            },
          ],
        },
        'courier-earnings' => {
          'today': {
            'count': 6,
            'cash': 420,
            'fees': 150,
            'tips': 25,
            'averageMinutes': 18,
            'net': 152.5,
          },
          'yesterday': {'count': 4, 'cash': 300, 'fees': 100, 'tips': 0},
          'week': {'count': 31, 'cash': 2100, 'fees': 775, 'tips': 60},
          'month': {
            'count': 96,
            'cash': 7800,
            'fees': 2400,
            'tips': 185,
            'averageMinutes': 21,
          },
          'days': {'today': '2026-12-31', 'yesterday': '2026-12-30'},
          'trips': [
            {
              'id': 't1',
              'orderNumber': 'SG-100',
              'storeName': 'كشري التحرير',
              'day': '2026-12-31',
              'total': 130,
              'cash': 130,
              'tip': 10,
              'paymentMethod': 'cash',
              'minutes': 18,
              'net': 31.25,
              'deliveredAt': '2026-12-31T10:33:00Z',
            },
            {
              'id': 't2',
              'orderNumber': 'SG-101',
              'storeName': 'صيدلية النور',
              'day': '2026-12-31',
              'total': 145,
              'cash': 0,
              'paymentMethod': 'card',
              'minutes': 15,
              'net': 21.25,
              'deliveredAt': '2026-12-31T09:12:00Z',
            },
          ],
        },
        _ => {'ok': true},
      };
      return http.Response.bytes(
        utf8.encode(jsonEncode(reply)),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    }),
  );
}

/// A courier whose phone finds its place at once.
class _Ready extends CourierController {
  _Ready(CourierService service)
    : super(
        service: service,
        profiles: _Profiles(),
        wantedAvailable: () async => false,
        rememberAvailable: (_) async {},
      );
  bool _on = false;
  @override
  bool get available => _on;
  @override
  DateTime? get lastShared => DateTime(2027, 1, 2, 16, 39);
  @override
  Future<void> setAvailable(
    bool value, {
    bool quiet = false,
    bool remember = true,
  }) async {
    _on = value;
    notifyListeners();
  }
}

Future<void> _shot(WidgetTester tester, String name) async {
  if (!_shots) return;
  // Pictures are read outside the test's own clock.
  await tester.runAsync(
    () => Future<void>.delayed(const Duration(milliseconds: 150)),
  );
  await tester.pump();
  await expectLater(
    find.byType(MaterialApp),
    matchesGoldenFile('volt_shots/courier_$name.png'),
  );
}

void main() {
  setUpAll(loadBundledTestFonts);

  final home = GlobalKey<CourierHomeScreenState>();

  Future<CourierController> open(
    WidgetTester tester,
    _Server server, {
    double textScale = 1,
    Size size = const Size(390, 844),
    CourierController? ready,
  }) async {
    tester.view.physicalSize = size * 2;
    tester.view.devicePixelRatio = 2;
    tester.platformDispatcher.textScaleFactorTestValue = textScale;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    final controller =
        ready ??
        CourierController(
          service: server.service(),
          profiles: _Profiles(),
          wantedAvailable: () async => false,
          rememberAvailable: (_) async {},
        );
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AuthProvider>(create: (_) => _Courier()),
          ChangeNotifierProvider<NotificationInboxProvider>(
            create: (_) => _Inbox(),
          ),
        ],
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: AppTheme.lightTheme,
          home: CourierHomeScreen(
            key: home,
            controller: controller,
            pushStatus: (_) async => true,
          ),
        ),
      ),
    );
    await tester.runAsync(() async {
      await controller.refreshProfile();
      await controller.refreshRecord();
      await controller.refreshEarnings();
      await controller.refreshTasks();
      await controller.checkInbox();
    });
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    return controller;
  }

  Future<void> close(WidgetTester tester, CourierController controller) async {
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  }

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 4; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 20)),
      );
      await tester.pump(const Duration(milliseconds: 300));
    }
  }

  testWidgets('pictures of every courier page', (tester) async {
    final logo = await tester.runAsync(_sign);
    _avatar = logo;
    final server = _Server();
    final controller = await open(tester, server);
    await _shot(tester, '1_home_empty');
    server.tasks = [
      _order('o1', 'SG-2041', tip: 10, logo: logo),
      _order(
        'o2',
        'SG-2044',
        store: 'صيدلية النور',
        stop: 'preparing',
        status: 'preparing',
        payment: 'card',
        minutes: 6,
      ),
    ];
    await tester.runAsync(controller.refreshTasks);
    await settle(tester);
    await _shot(tester, '2_home_orders');
    for (final (name, label) in [
      ('3_history', 'الطلبات'),
      ('4_earnings', 'المحفظة'),
      ('5_account', 'حسابي'),
    ]) {
      await tester.tap(
        find.descendant(of: find.byType(AppDock), matching: find.text(label)),
      );
      await settle(tester);
      await _shot(tester, name);
    }
    await tester.tap(
      find.descendant(
        of: find.byType(AppDock),
        matching: find.text('الرئيسية'),
      ),
    );
    await settle(tester);
    final bell = find.byTooltip('الإشعارات');
    await tester.tap(bell);
    await settle(tester);
    await _shot(tester, '6_notifications');
    await tester.tapAt(const Offset(190, 800));
    Navigator.of(home.currentContext!).popUntil((route) => route.isFirst);
    await settle(tester);

    Future<void> order(String name) async {
      await tester.ensureVisible(find.byKey(const ValueKey('courier-open-o1')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('courier-open-o1')));
      await settle(tester);
      await _shot(tester, name);
      await tester.dragFrom(const Offset(6, 740), const Offset(0, -600));
      await settle(tester);
      await _shot(tester, '${name}_more');
      Navigator.of(home.currentContext!).popUntil((route) => route.isFirst);
      await settle(tester);
    }

    await order('7_pickup');
    server.tasks = [
      _order(
        'o1',
        'SG-2041',
        tip: 10,
        logo: logo,
        status: 'with_courier',
        stop: 'picked_up',
      ),
    ];
    await tester.runAsync(controller.refreshTasks);
    await tester.pump();
    await order('8_deliver');

    server
      ..tasks = []
      ..requests = [
        {
          'id': 'r1',
          'storeName': 'كشري التحرير',
          'orderNumber': 'SG-2050',
          'expiresAt': DateTime.now()
              .add(const Duration(seconds: 48))
              .toUtc()
              .toIso8601String(),
          'pay': {'net': 31.25, 'fee': 21.25, 'commission': 0, 'tip': 10},
          'storeLogo': logo,
          'storeLatitude': 30.010,
          'storeLongitude': 31.730,
          'tripMeters': 900,
          'radiusMeters': 5000,
        },
      ];
    await tester.runAsync(() async {
      await controller.refreshTasks();
      await controller.checkInbox();
    });
    await settle(tester);
    await _shot(tester, '9_offer');
    expect(tester.takeException(), isNull);
    Navigator.of(home.currentContext!).popUntil((route) => route.isFirst);
    await tester.pump(const Duration(seconds: 2));
    await close(tester, controller);
  }, skip: !_shots);

  for (final (who, profiles) in [
    ('Sangoub', _Profiles()),
    ('a store', _Profiles(storeId: 's1')),
  ]) {
    testWidgets('a courier of $who stops and starts work with an order in '
        'hand, and the account says the same', (tester) async {
      final server = _Server()..tasks = [_order('o1', 'SG-1')];
      final controller = await open(
        tester,
        server,
        ready: CourierController(
          service: server.service(),
          profiles: profiles,
          wantedAvailable: () async => false,
          rememberAvailable: (_) async {},
        ),
      );
      final button = find.byKey(const ValueKey('courier-available'));
      DutySwitch shown() => tester.widget<DutySwitch>(button);
      bool inAccount() => tester
          .widget<AppSwitchRow>(
            find.byKey(
              const ValueKey('courier-setting-work'),
              skipOffstage: false,
            ),
          )
          .value;
      Future<void> section(int index) async {
        await tester.tap(find.byKey(ValueKey('courier-section-$index')));
        await settle(tester);
      }

      // What is drawn, not only what was asked for.
      Color drawn() =>
          (tester
                      .widget<Container>(
                        find
                            .descendant(
                              of: button,
                              matching: find.byType(Container),
                            )
                            .first,
                      )
                      .decoration!
                  as BoxDecoration)
              .color!;

      await settle(tester);
      expect(shown().on, isTrue);
      expect(drawn(), Palette.success);
      await tester.tap(button);
      await settle(tester);
      expect(server.offDuty, isTrue);
      expect(shown().on, isFalse);
      expect(drawn(), Palette.line);
      expect(find.text('أكمل طلبك. لن تصلك طلبات جديدة بعده.'), findsOneWidget);
      await _shot(tester, 'duty_off_with_order');
      await section(3);
      expect(inAccount(), isFalse);

      await section(0);
      await tester.tap(button);
      await settle(tester);
      expect(server.offDuty, isFalse);
      expect(shown().on, isTrue);
      expect(controller.available, isFalse);
      await section(3);
      expect(inAccount(), isTrue);
      await close(tester, controller);
    });
  }

  testWidgets('on a phone set to large text the words fit their cards', (
    tester,
  ) async {
    final server = _Server()..tasks = [_order('o1', 'SNG-19F9C5756F1C')];
    final controller = await open(tester, server, textScale: 1.35);
    await _shot(tester, 'large_1_home');
    await tester.tap(find.byKey(const ValueKey('courier-section-2')));
    await settle(tester);
    await _shot(tester, 'large_2_wallet');
    await tester.tap(find.byKey(const ValueKey('courier-section-3')));
    await settle(tester);
    await _shot(tester, 'large_3_account');
    // A button that breaks its words in two lines is taller than one line.
    final button = find.widgetWithText(OutlinedButton, 'تغيير الصورة');
    expect(tester.getSize(button).height, 48);
    await close(tester, controller);
  });

  testWidgets('a courier back from a break sees what the area brought', (
    tester,
  ) async {
    final server = _Server()..missed = {'count': 7, 'net': 161.5};
    final controller = await open(
      tester,
      server,
      ready: _Ready(server.service()),
    );
    await settle(tester);
    expect(find.textContaining('7 طلبات وصلت إلى منطقتك'), findsOneWidget);
    await _shot(tester, 'missed');
    await tester.tap(find.byKey(const ValueKey('courier-missed-start')));
    await settle(tester);
    expect(controller.available, isTrue);
    expect(find.byKey(const ValueKey('courier-missed')), findsNothing);
    expect(server.missed['count'], 0, reason: 'the server counts from here');
    await tester.runAsync(controller.refreshMissed);
    await tester.pump();
    expect(find.byKey(const ValueKey('courier-missed')), findsNothing);
    await close(tester, controller);
  });

  testWidgets('the pages turn under the finger and the bar follows', (
    tester,
  ) async {
    final controller = await open(tester, _Server());
    AppDock bar() => tester.widget(find.byType(AppDock));
    // In Arabic the next page lies on the left, so the finger goes right.
    for (var page = 1; page < 4; page++) {
      await tester.fling(find.byType(PageView), const Offset(300, 0), 1200);
      await tester.pumpAndSettle();
      await settle(tester);
      expect(bar().selected, page);
    }
    await tester.fling(find.byType(PageView), const Offset(-300, 0), 1200);
    await tester.pumpAndSettle();
    expect(bar().selected, 2);
    await close(tester, controller);
  });

  testWidgets('the tip is shown to the courier apart from the cash', (
    tester,
  ) async {
    final server = _Server()..tasks = [_order('o1', 'SG-1', tip: 10)];
    final controller = await open(tester, server);
    final tip = find.byKey(const ValueKey('courier-tip'));
    expect(
      find.descendant(of: tip, matching: find.text('10 ج.م')),
      findsOneWidget,
    );
    expect(find.text('155 ج.م'), findsOneWidget);
    server.tasks = [_order('o1', 'SG-1')];
    await tester.runAsync(controller.refreshTasks);
    await tester.pump();
    expect(tip, findsNothing);
    await close(tester, controller);
  });

  testWidgets('the sections stay under an open order and leave it', (
    tester,
  ) async {
    final server = _Server()..tasks = [_order('o1', 'SG-1')];
    final controller = await open(tester, server);
    final button = find.byKey(const ValueKey('courier-open-o1'));
    await tester.ensureVisible(button);
    await tester.pump();
    await tester.tap(button);
    await settle(tester);
    await tester.tap(find.byKey(const ValueKey('courier-section-2')).last);
    await settle(tester);
    await settle(tester);
    expect(find.byType(CourierOrderScreen), findsNothing);
    expect(tester.widget<AppDock>(find.byType(AppDock)).selected, 2);
    await close(tester, controller);
  });

  for (final (name, here, far) in [
    ('near', const LatLng(30.018, 31.735), false),
    ('far', const LatLng(30.163, 31.626), true),
  ]) {
    for (final (size, scale) in [
      (const Size(390, 844), 1.0),
      (const Size(320, 568), 1.0),
      (const Size(360, 740), 1.6),
    ]) {
      testWidgets('an offer tells how $name the store is, ${size.width}', (
        tester,
      ) async {
        await loadBundledTestFonts();
        tester.view.physicalSize = size * 2;
        tester.view.devicePixelRatio = 2;
        addTearDown(tester.view.reset);
        final logo = _shots ? await tester.runAsync(_sign) : null;
        await tester.pumpWidget(
          MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: AppTheme.lightTheme,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(scale)),
              child: Directionality(
                textDirection: TextDirection.rtl,
                child: DesignScope(type: AppType.work, child: child!),
              ),
            ),
            home: ColoredBox(
              color: Palette.shade,
              child: CourierOfferDialog(
                here: here,
                request: CourierDispatchRequest.fromMap({
                  'id': 'r1',
                  'storeName': 'لفه ولذة',
                  'orderNumber': 'SNG-19F9C5756F1C',
                  'expiresAt': DateTime.now()
                      .add(const Duration(seconds: 90))
                      .toUtc()
                      .toIso8601String(),
                  'pay': {'net': 31.25, 'tip': 10},
                  'storeLogo': logo,
                  'storeLatitude': 30.010618,
                  'storeLongitude': 31.739902,
                  'tripMeters': 900,
                  'radiusMeters': 5000,
                }),
              ),
            ),
          ),
        );
        await settle(tester);
        expect(find.text(far ? 'خارج النطاق' : 'قريب منك'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('courier-request-far')),
          far ? findsOneWidget : findsNothing,
        );
        expect(find.text(far ? '27 كم' : '1.3 كم'), findsOneWidget);
        if (far) expect(find.textContaining('أكثر من 5 كم'), findsOneWidget);
        expect(tester.takeException(), isNull);
        if (_shots) {
          await _shot(tester, 'offer_${name}_${size.width.round()}');
        }
        await tester.pumpWidget(const SizedBox());
      });
    }
  }

  testWidgets('the switch starts the work, and the guide walks the home', (
    tester,
  ) async {
    RideHero.moveInTests = _shots;
    addTearDown(() => RideHero.moveInTests = false);
    final controller = _Ready(_Server().service());
    await open(tester, _Server(), ready: controller);
    await settle(tester);
    var frame = 0;
    Future<void> film(int frames) async {
      for (var i = 0; i < frames; i++) {
        await tester.pump(const Duration(milliseconds: 50));
        if (_shots) {
          await expectLater(
            find.byType(MaterialApp),
            matchesGoldenFile(
              'volt_shots/film/${'${frame++}'.padLeft(3, '0')}.png',
            ),
          );
        }
      }
    }

    expect(find.text('أنت غير متصل'), findsOneWidget);
    await film(12);
    await tester.tap(find.byKey(const ValueKey('courier-available')));
    await film(46);
    expect(find.text('أنت متصل'), findsOneWidget);
    expect(find.text('جارٍ البحث عن طلبات قريبة'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('courier-help')));
    await film(8);
    final next = find.byKey(const ValueKey('app-tour-next'));
    for (var step = 1; step <= 6; step++) {
      await film(22);
      expect(find.text('$step من 6'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.tap(next);
      await tester.pump();
    }
    await film(14);
    expect(find.byKey(const ValueKey('app-tour')), findsNothing);
    await close(tester, controller);
  });

  testWidgets('the store and the customer do not hide each other on the map', (
    tester,
  ) async {
    final server = _Server()..tasks = [_order('o1', 'SG-1')];
    final controller = await open(tester, server);
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: CourierRouteMap(
            task: controller.tasks.single,
            // So far that both are one point.
            here: const LatLng(31.2, 29.9),
          ),
        ),
      ),
    );
    await settle(tester);
    final store = tester.getRect(find.byType(StoreLogo));
    final customer = tester.getRect(find.bySemanticsLabel('العميل'));
    expect(store.overlaps(customer.deflate(4)), isFalse);
    expect(tester.takeException(), isNull);
    await close(tester, controller);
  });

  testWidgets('the sheet gives way to the map, and the keyboard gets room', (
    tester,
  ) async {
    final server = _Server()
      ..tasks = [
        _order('o1', 'SG-1', status: 'with_courier', stop: 'picked_up'),
      ];
    final controller = await open(tester, server);
    final button = find.byKey(const ValueKey('courier-open-o1'));
    await tester.ensureVisible(button);
    await tester.pump();
    await tester.tap(button);
    await settle(tester);
    final sheet = find.byKey(const ValueKey('app-map-sheet'));
    final before = tester.getSize(sheet).height;
    await tester.drag(
      find.byKey(const ValueKey('app-map-sheet-handle')),
      const Offset(0, 600),
    );
    await settle(tester);
    await settle(tester);
    expect(tester.getSize(sheet).height, lessThan(before * 0.5));
    await _shot(tester, '8_deliver_map');
    await tester.tap(find.byKey(const ValueKey('app-map-sheet-handle')));
    await settle(tester);
    await settle(tester);
    final code = find.byKey(const ValueKey('courier-delivery-code'));
    await tester.scrollUntilVisible(
      code,
      200,
      scrollable: find
          .descendant(of: sheet, matching: find.byType(Scrollable))
          .first,
    );
    await settle(tester);
    tester.view.viewInsets = FakeViewPadding(
      bottom: 336 * tester.view.devicePixelRatio,
    );
    addTearDown(tester.view.resetViewInsets);
    await tester.showKeyboard(code);
    await settle(tester);
    await settle(tester);
    await _shot(tester, '8_deliver_typing');
    expect(code.hitTestable(), findsOneWidget);
    expect(tester.takeException(), isNull);
    tester.view.resetViewInsets();
    await settle(tester);
    await close(tester, controller);
  });

  testWidgets('a swipe leaves the order page', (tester) async {
    final server = _Server()..tasks = [_order('o1', 'SG-1')];
    final controller = await open(tester, server);
    final button = find.byKey(const ValueKey('courier-open-o1'));
    await tester.ensureVisible(button);
    await tester.pump();
    await tester.tap(button);
    await settle(tester);
    expect(find.byType(CourierOrderScreen), findsOneWidget);
    await tester.flingFrom(const Offset(320, 560), const Offset(-280, 0), 1200);
    await settle(tester);
    await settle(tester);
    expect(find.byType(CourierOrderScreen), findsNothing);
    await close(tester, controller);
  });

  testWidgets('the bell opens the order it is about', (tester) async {
    final server = _Server()..tasks = [_order('o1', 'SG-1')];
    final controller = await open(tester, server);
    await tester.tap(find.byTooltip('الإشعارات'));
    await settle(tester);
    await tester.tap(find.textContaining('طلب توصيل جديد'));
    await settle(tester);
    expect(find.byType(CourierOrderScreen), findsOneWidget);
    Navigator.of(home.currentContext!).popUntil((route) => route.isFirst);
    await settle(tester);
    await close(tester, controller);
  });

  for (final (name, size, scale) in [
    ('small phone', const Size(320, 568), 1.0),
    ('big text', const Size(360, 740), 2.0),
    ('landscape', const Size(740, 360), 1.0),
    ('tablet', const Size(820, 1180), 1.0),
  ]) {
    testWidgets('nothing overflows on a $name', (tester) async {
      final server = _Server()
        ..tasks = [
          _order('o1', 'SG-2041', tip: 10),
          _order(
            'o2',
            'SG-2044',
            tip: 5,
            status: 'with_courier',
            stop: 'picked_up',
          ),
        ];
      final controller = await open(
        tester,
        server,
        size: size,
        textScale: scale,
      );
      Future<void> through(Finder scope) async {
        final list = find
            .descendant(of: scope, matching: find.byType(Scrollable))
            .first;
        for (var i = 0; i < 12; i++) {
          final box = tester.getRect(list);
          // The edge of the list, clear of the map.
          await tester.dragFrom(
            Offset(box.left + 6, box.bottom - 20),
            Offset(0, -box.height * 0.7),
          );
          await tester.pump(const Duration(milliseconds: 200));
        }
        expect(tester.takeException(), isNull);
      }

      await through(find.byType(CourierHomeScreen));
      for (var page = 1; page < 4; page++) {
        await tester.tap(find.byKey(ValueKey('courier-section-$page')));
        await settle(tester);
        await through(find.byType(CourierHomeScreen));
      }
      for (final id in ['o1', 'o2']) {
        unawaited(
          Navigator.of(home.currentContext!).push(
            MaterialPageRoute<void>(
              builder: (_) =>
                  CourierOrderScreen(orderId: id, controller: controller),
            ),
          ),
        );
        await settle(tester);
        await through(find.byType(CourierOrderScreen));
        Navigator.of(home.currentContext!).pop();
        await settle(tester);
      }
      await close(tester, controller);
    });
  }
}
