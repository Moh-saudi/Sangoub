import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/cashier_alerts.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/providers/cashier_controller.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_home_screen.dart';

import 'bundled_fonts.dart';

const _store = 'store-1';
const _shots = bool.fromEnvironment('VOLT_SHOTS');

Map<String, dynamic> _order(
  String id,
  String ticket, {
  String status = 'received',
  bool paid = true,
}) => {
  'id': id,
  'orderNumber': 'N$id',
  'orderStatus': status,
  'fulfillmentVersion': 2,
  'createdAt': '2026-12-27T10:00:00Z',
  'kitchenStatus': {_store: ticket},
  'paymentReady': paid,
  'notes': id == 'a' ? 'من غير بصل' : '',
  'items': [
    {
      'id': 'i1',
      'quantity': 2,
      'selectedOptions': {
        'الإضافات': 'طحينة + سلطة',
        'العيش': ['فينو'],
      },
      'notes': 'زيادة شطة',
      'product': {'id': 'p1', 'name': 'ساندوتش فول'},
    },
  ],
};

http.Response _json(Object body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

class _Alerts extends CashierAlerts {
  _Alerts({this.sound = true, this.vibrateOn = true});
  final bool sound;
  final bool vibrateOn;
  int vibrations = 0;

  @override
  Future<({bool sound, bool vibrate})> load() async =>
      (sound: sound, vibrate: vibrateOn);

  @override
  Future<void> vibrate() async => vibrations++;
}

class _Server {
  _Server(this.rows);
  List<Map<String, dynamic>> rows;
  final List<Map<String, dynamic>> calls = [];

  CashierService service() => CashierService(
    token: () async => 'token',
    client: MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      calls.add(body);
      switch (body['action']) {
        case 'profile':
          return _json(({
            'duty': 'cashier',
            'storeId': _store,
            'store': {'id': _store, 'name': 'الشبراوي'},
          }), 200);
        case 'portal-active':
          return _json(({'items': rows}), 200);
        case 'store-handover':
          return body['code'] == '1234'
              ? _json({'ok': true})
              : _json({'error': 'الكود غير صحيح.'}, 400);
        case 'store-stage':
          return _json(({'ticket': true, 'status': body['next']}), 200);
      }
      return _json(({'error': 'غير متاح'}), 400);
    }),
  );
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  test('reads the cashier profile and the stage of each order', () async {
    final server = _Server([
      _order('a', 'received'),
      _order('b', 'preparing'),
      _order('c', 'ready'),
      _order('d', 'picked_up', status: 'with_courier'),
    ]);
    final profile = await server.service().profile();
    expect(profile.isCashier, true);
    expect(profile.storeName, 'الشبراوي');
    final orders = await server.service().activeOrders(_store);
    expect(orders.map((o) => o.stage), [
      CashierStage.received,
      CashierStage.preparing,
      CashierStage.ready,
      CashierStage.withCourier,
    ]);
    expect(orders.first.items.single.options, ['طحينة', 'سلطة', 'فينو']);
    expect(orders.first.pieces, 2);
    expect(server.calls.last['storeId'], _store);
  });

  test('rings only for orders that arrive after the first load', () async {
    final server = _Server([_order('a', 'received')]);
    final rung = <String>[];
    final controller = CashierController(
      storeId: _store,
      service: server.service(),
      onNewOrder: (order) => rung.add(order.id),
    );
    await controller.refresh();
    expect(rung, isEmpty);
    server.rows = [
      _order('a', 'received'),
      _order('b', 'received'),
      _order('c', 'ready'),
    ];
    await controller.refresh();
    expect(rung, ['b']);
    controller.dispose();
  });

  test('moving an order sends the store stage for this store', () async {
    final server = _Server([_order('a', 'received')]);
    final controller = CashierController(
      storeId: _store,
      service: server.service(),
    );
    await controller.refresh();
    final problem = await controller.advance(
      controller.orders.single,
      CashierStage.preparing,
    );
    expect(problem, isNull);
    final stage = server.calls.firstWhere((c) => c['action'] == 'store-stage');
    expect(stage, {
      'action': 'store-stage',
      'orderId': 'a',
      'storeId': _store,
      'next': 'preparing',
    });
    controller.dispose();
  });

  testWidgets('the card shows what to prepare and the next step', (
    tester,
  ) async {
    CashierStage? pressed;
    final order = CashierOrder.fromMap(_order('a', 'received'), _store);
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: CashierOrderCard(
              order: order,
              now: DateTime.parse('2026-12-27T10:05:00Z'),
              onAdvance: (next) => pressed = next,
            ),
          ),
        ),
      ),
    );
    expect(find.text('ساندوتش فول'), findsOneWidget);
    expect(find.text('- طحينة'), findsOneWidget);
    expect(find.text('ملاحظة: زيادة شطة'), findsOneWidget);
    expect(find.text('ملاحظات الطلب: من غير بصل'), findsOneWidget);
    expect(find.text('من 5 دقيقة'), findsOneWidget);
    await tester.tap(find.text('قبول وبدء التحضير'));
    expect(pressed, CashierStage.preparing);
  });

  testWidgets('an unpaid online order waits instead of offering to prepare', (
    tester,
  ) async {
    final order = CashierOrder.fromMap(
      _order('a', 'received', paid: false),
      _store,
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: CashierOrderCard(order: order, onAdvance: (_) {}),
        ),
      ),
    );
    expect(find.text('قبول وبدء التحضير'), findsNothing);
    expect(find.textContaining('تأكيد الدفع'), findsOneWidget);
  });

  testWidgets('the screen lists orders by stage with counts', (tester) async {
    final server = _Server([_order('a', 'received'), _order('b', 'preparing')]);
    final controller = CashierController(
      storeId: _store,
      service: server.service(),
    );
    await tester.pumpWidget(
      MaterialApp(
        builder: (context, child) =>
            Directionality(textDirection: TextDirection.rtl, child: child!),
        home: CashierHomeScreen(
          profile: const CashierProfile(
            duty: 'cashier',
            storeId: _store,
            storeName: 'الشبراوي',
          ),
          controller: controller,
          ring: () async {},
          alerts: _Alerts(),
        ),
      ),
    );
    await tester.runAsync(() => controller.refresh());
    await tester.pump();
    expect(find.text('جديدة (1)'), findsOneWidget);
    expect(find.text('قيد التحضير (1)'), findsOneWidget);
    expect(find.text('#Na'), findsOneWidget);
    if (_shots) {
      tester.view.physicalSize = const Size(1170, 2532);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pump();
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/cashier_home.png'),
      );
    }
    controller.stop();
  });

  test('handing over sends the code and reports a wrong one', () async {
    final server = _Server([_order('a', 'ready')]);
    final controller = CashierController(
      storeId: _store,
      service: server.service(),
    );
    await controller.refresh();
    final order = controller.orders.single;
    expect(await controller.handOver(order, '9999'), 'الكود غير صحيح.');
    expect(await controller.handOver(order, '1234'), isNull);
    final sent = server.calls.lastWhere((c) => c['action'] == 'store-handover');
    expect(sent, {
      'action': 'store-handover',
      'orderId': 'a',
      'storeId': _store,
      'code': '1234',
    });
    controller.dispose();
  });

  testWidgets('a ready order with a courier offers the handover', (
    tester,
  ) async {
    var asked = false;
    final row = _order('a', 'ready')..['courierName'] = 'أحمد';
    final order = CashierOrder.fromMap(row, _store);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: CashierOrderCard(
              order: order,
              onAdvance: (_) {},
              onHandOver: () => asked = true,
            ),
          ),
        ),
      ),
    );
    expect(find.text('المندوب جاي يستلم: أحمد'), findsOneWidget);
    await tester.tap(find.text('تسليم للمندوب بالكود'));
    expect(asked, isTrue);
  });

  testWidgets('the code dialog accepts only four digits', (tester) async {
    String? result = 'none';
    final order = CashierOrder.fromMap(_order('a', 'ready'), _store);
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async => result = await showDialog<String>(
              context: context,
              builder: (_) => HandoverCodeDialog(order: order),
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '12');
    await tester.pump();
    final confirm = find.widgetWithText(FilledButton, 'تأكيد التسليم');
    expect(tester.widget<FilledButton>(confirm).onPressed, isNull);
    await tester.enterText(find.byType(TextField), '1234');
    await tester.pump();
    await tester.tap(confirm);
    await tester.pumpAndSettle();
    expect(result, '1234');
  });

  for (final (vibrateOn, soundOn) in [
    (true, true),
    (false, true),
    (true, false),
  ]) {
    testWidgets('a new order vibrates: $vibrateOn, rings: $soundOn', (
      tester,
    ) async {
      final server = _Server([_order('a', 'received')]);
      final alerts = _Alerts(sound: soundOn, vibrateOn: vibrateOn);
      var rings = 0;
      final controller = CashierController(
        storeId: _store,
        service: server.service(),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: CashierHomeScreen(
            profile: const CashierProfile(
              duty: 'cashier',
              storeId: _store,
              storeName: 'الشبراوي',
            ),
            controller: controller,
            ring: () async => rings++,
            alerts: alerts,
          ),
        ),
      );
      await tester.runAsync(() => controller.refresh());
      server.rows = [_order('a', 'received'), _order('b', 'received')];
      await tester.runAsync(() => controller.refresh());
      await tester.pump();
      expect(alerts.vibrations, vibrateOn ? 1 : 0);
      expect(rings, soundOn ? 1 : 0);
      controller.stop();
    });
  }
}
