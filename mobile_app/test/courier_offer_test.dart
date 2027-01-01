import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/core/services/courier_ring_notification.dart';
import 'package:sangoub_customer_app/core/services/courier_service.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/courier_controller.dart';
import 'package:sangoub_customer_app/providers/courier_picker_controller.dart';
import 'package:sangoub_customer_app/screens/cashier/courier_picker_screen.dart';
import 'package:sangoub_customer_app/screens/courier/courier_home_screen.dart';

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

Map<String, dynamic> _offer(String id, {Map<String, dynamic>? pay}) => {
  'id': id,
  'storeName': 'كشري التحرير',
  'orderNumber': id,
  'expiresAt': DateTime.now()
      .add(const Duration(seconds: 50))
      .toUtc()
      .toIso8601String(),
  'pay': ?pay,
};

CourierService _service(
  FutureOr<List<Map<String, dynamic>>> Function() inbox,
) => CourierService(
  token: () async => 'token',
  client: MockClient((request) async {
    final action = (jsonDecode(request.body) as Map)['action'];
    final Object reply = switch (action) {
      'portal-active' => {'items': const []},
      'courier-dispatch-inbox' => {'enabled': true, 'requests': await inbox()},
      'respond-to-dispatch' => {'ok': true, 'assigned': true},
      _ => {'ok': true},
    };
    return http.Response.bytes(
      utf8.encode(jsonEncode(reply)),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
  }),
);

/// The store's view while [count] couriers are asked at once.
class _Broadcast extends CashierService {
  _Broadcast(this.count) : super(token: () async => 'token');
  int count;
  final asked = <String>[];

  @override
  Future<DispatchState> dispatchState(String orderId, String storeId) async =>
      DispatchState.fromMap({
        'ready': true,
        'couriers': [
          {'id': 'n1', 'name': 'كريم', 'own': false, 'distanceMeters': 300},
        ],
        if (count > 0)
          'pending': {
            'courierId': 'n1',
            'name': 'أقرب $count مناديب',
            'count': count,
            'expiresAt': DateTime.now()
                .add(const Duration(seconds: 150))
                .toUtc()
                .toIso8601String(),
          },
      });

  @override
  Future<void> requestCourier(String o, String s, String courierId) async =>
      asked.add(courierId);
}

void main() {
  setUpAll(loadBundledTestFonts);

  Future<void> open(WidgetTester tester, CourierController controller) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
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
    await tester.runAsync(controller.checkInbox);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
  }

  final accept = find.byKey(const ValueKey('courier-request-accept'));

  testWidgets('an offer shows the net pay and closes when it is taken', (
    tester,
  ) async {
    var inbox = [
      _offer('77', pay: {'net': 39, 'fee': 40, 'commission': 6, 'tip': 5}),
      _offer('78'),
    ];
    final controller = CourierController(service: _service(() => inbox));
    await open(tester, controller);
    expect(accept, findsOneWidget);
    expect(find.text('39 ج.م'), findsOneWidget);
    expect(find.text('منهم 5 ج.م إكرامية من العميل'), findsOneWidget);
    expect(find.textContaining('عمولة'), findsNothing);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/courier_offer.png'),
      );
    }

    controller.closeRequests(['77'], 'taken');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('الطلب اتاخد. مندوب تاني سبقك.'), findsOneWidget);
    expect(find.textContaining('#77'), findsNothing);
    expect(accept, findsNothing, reason: 'a pause before the next order');
    await tester.pump(const Duration(milliseconds: 1500));
    await tester.pump(const Duration(milliseconds: 400));
    // The other order waiting comes up by itself, without a pay line.
    expect(find.textContaining('#78'), findsOneWidget);
    expect(find.byKey(const ValueKey('courier-request-pay')), findsNothing);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/courier_offer_taken.png'),
      );
    }

    // Without a message, the next look at the inbox closes it too.
    inbox = [];
    await tester.runAsync(controller.checkInbox);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(accept, findsNothing);
    // Both messages come and go before the app closes.
    for (var second = 0; second < 10; second++) {
      await tester.pump(const Duration(seconds: 1));
    }
    // The inbox was read on the real clock, and so the message it caused
    // ends there too.
    await tester.runAsync(() => Future<void>.delayed(Duration.zero));
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });

  test('a slow inbox answer does not undo a newer one', () async {
    final first = Completer<List<Map<String, dynamic>>>();
    var calls = 0;
    final controller = CourierController(
      service: _service(() => calls++ == 0 ? first.future : [_offer('1')]),
    );
    addTearDown(controller.dispose);
    final slow = controller.checkInbox();
    await pumpEventQueue();
    await controller.checkInbox();
    first.complete([]);
    await slow;
    expect(controller.isWaiting('1'), isTrue);
  });

  test(
    'accepting one order puts the others away until it is delivered',
    () async {
      final controller = CourierController(
        service: _service(() => [_offer('1'), _offer('2')]),
      );
      addTearDown(controller.dispose);
      await controller.checkInbox();
      expect(await controller.respond(controller.requests.first, true), isTrue);
      expect(controller.requests, isEmpty);
    },
  );

  test('only the ring of the orders that are over is stopped', () {
    Map<String, dynamic> over(String ids, {bool keep = false}) => {
      'dispatchClosed': 'taken',
      'orderIds': ids,
      if (keep) 'keepRinging': '1',
    };
    expect(CourierRingNotification.endsRing('a', over('a')), isTrue);
    expect(CourierRingNotification.endsRing('a,b', over('b,a')), isTrue);
    expect(CourierRingNotification.endsRing('c', over('a')), isFalse);
    expect(
      CourierRingNotification.endsRing('a', over('a', keep: true)),
      isFalse,
    );
    expect(CourierRingNotification.endsRing('a', const {'ring': '1'}), isFalse);
    // A ring from before the server named its orders.
    expect(CourierRingNotification.endsRing(null, over('a')), isTrue);
    expect(
      CourierRingNotification.details({'orderIds': 'a,b'}).android!.groupKey,
      'a,b',
    );
    expect(CourierRingNotification.details({}).android!.groupKey, isNull);
  });

  test('couriers are counted in correct Arabic', () {
    expect([2, 8, 12].map(couriersCount), ['مندوبين', '8 مناديب', '12 مندوب']);
  });

  testWidgets('the cashier sees how many couriers are asked', (tester) async {
    final service = _Broadcast(8);
    final controller = CourierPickerController(
      orderId: 'o',
      storeId: 's',
      service: service,
      refreshEvery: const Duration(hours: 1),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: CourierPickerScreen(
          showMap: false,
          controller: controller,
          order: CashierOrder.fromMap({
            'id': 'o',
            'orderNumber': '77',
            'orderStatus': 'ready',
            'createdAt': '2026-12-28T10:00:00Z',
            'items': const [],
            'paymentReady': true,
          }, 's'),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('بنسأل 8 مناديب'), findsOneWidget);
    expect(find.text('أول واحد يوافق هياخد الطلب.'), findsOneWidget);
    expect(controller.remaining.inSeconds, greaterThan(140));
    if (_shots) {
      tester.view.physicalSize = const Size(1170, 2532);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pump();
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/cashier_broadcast.png'),
      );
    }

    // Nobody answered: the server asks again, this screen asks nobody.
    service.count = 0;
    await controller.refresh();
    await tester.pump();
    expect(service.asked, isEmpty);
    expect(controller.passed, isEmpty);
    expect(controller.notice, contains('8 مناديب'));
    await tester.pumpWidget(const SizedBox());
  });
}
