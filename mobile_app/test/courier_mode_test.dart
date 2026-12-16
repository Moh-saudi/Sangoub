import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/courier_service.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/courier_controller.dart';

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

  CourierService service() => CourierService(
    token: () async => 'token',
    client: MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      calls.add(body);
      final Object reply = switch (body['action']) {
        'portal-active' => {'items': tasks},
        'courier-dispatch-inbox' => {'enabled': true, 'requests': requests},
        'respond-to-dispatch' => {'ok': true, 'assigned': body['accept']},
        _ => {'ok': true},
      };
      return http.Response(jsonEncode(reply), 200);
    }),
  );

  Iterable<Map<String, dynamic>> actions(String action) =>
      calls.where((call) => call['action'] == action);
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
    controller.start();
    await pumpEventQueue();
    await controller.refreshTasks();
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
    expect(server.calls.last, {
      'action': 'deliver',
      'orderId': 'o1',
      'otpCode': '1234',
      'collectedAmount': 80.0,
    });
  });
}
