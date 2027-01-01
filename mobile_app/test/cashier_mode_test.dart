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
import 'package:sangoub_customer_app/screens/cashier/cashier_order_card.dart';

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
    expect(find.text('طحينة، سلطة، فينو'), findsOneWidget);
    expect(find.text('ملاحظة: زيادة شطة'), findsOneWidget);
    expect(find.text('ملاحظات الطلب: من غير بصل'), findsOneWidget);
    expect(find.text('من 5 دقايق'), findsOneWidget);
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
    String count(String stage) =>
        tester.widget<Text>(find.byKey(ValueKey('cashier-count-$stage'))).data!;
    expect(count('received'), '1');
    expect(count('preparing'), '1');
    expect(count('ready'), '0');
    // Every stage is on screen without scrolling the bar.
    expect(find.text('مع المندوب').hitTestable(), findsOneWidget);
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

  testWidgets('a wrong handover code is said in the dialog and retried', (
    tester,
  ) async {
    bool? result;
    final sent = <String>[];
    final order = CashierOrder.fromMap(_order('a', 'ready'), _store);
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async => result = await showDialog<bool>(
              context: context,
              builder: (_) => HandoverCodeDialog(
                order: order,
                onConfirm: (code) async {
                  sent.add(code);
                  return code == '1234' ? null : 'الكود غير صحيح.';
                },
              ),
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
    await tester.enterText(find.byType(TextField), '9999');
    await tester.pump();
    await tester.tap(confirm);
    await tester.pumpAndSettle();
    expect(find.text('الكود غير صحيح.'), findsOneWidget);
    expect(result, isNull);
    await tester.enterText(find.byType(TextField), '1234');
    await tester.pump();
    await tester.tap(confirm);
    await tester.pumpAndSettle();
    expect(sent, ['9999', '1234']);
    expect(result, isTrue);
  });

  test('an order warns, then alarms, by how long it has waited', () {
    OrderWait wait(String ticket, int minutes, {bool paid = true}) {
      final order = CashierOrder.fromMap(
        _order('a', ticket, paid: paid),
        _store,
      );
      return OrderWait.of(
        order,
        order.createdAt.add(Duration(minutes: minutes)),
      );
    }

    expect(wait('received', 4), OrderWait.fine);
    expect(wait('received', 5), OrderWait.slow);
    expect(wait('received', 10), OrderWait.late);
    expect(wait('received', 60, paid: false), OrderWait.fine);
    expect(wait('preparing', 19), OrderWait.fine);
    expect(wait('preparing', 35), OrderWait.late);
    expect(wait('picked_up', 90), OrderWait.fine);
  });

  Map<String, dynamic> busyOrder(
    String id,
    String ticket,
    int minutes,
    int items, {
    String courier = '',
  }) => {
    ..._order(id, ticket),
    'orderNumber': '10$id',
    'notes': '',
    'courierName': courier,
    'createdAt': DateTime.now()
        .toUtc()
        .subtract(Duration(minutes: minutes))
        .toIso8601String(),
    'items': [
      for (var i = 0; i < items; i++)
        {
          'quantity': i + 1,
          'selectedOptions': i == 0 ? {'الحجم': 'كبير'} : null,
          'notes': i == 1 ? 'من غير بصل' : '',
          'product': {
            'name': [
              'فرخة مشوية',
              'أرز بسمتي',
              'سلطة خضرا',
              'بيبسي لتر',
              'عيش بلدي',
              'طحينة',
              'مخلل',
            ][i % 7],
          },
        },
    ],
  };

  Future<(_Server, CashierController)> openScreen(
    WidgetTester tester,
    List<Map<String, dynamic>> rows,
    Size size, {
    double text = 1,
  }) async {
    tester.view.physicalSize = size * 2;
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    final server = _Server(rows);
    final controller = CashierController(
      storeId: _store,
      service: server.service(),
    );
    await tester.pumpWidget(
      MaterialApp(
        debugShowCheckedModeBanner: false,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(text)),
          child: child!,
        ),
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
    await tester.pumpAndSettle();
    return (server, controller);
  }

  Future<void> shot(WidgetTester tester, String name) async {
    if (!_shots) return;
    await expectLater(
      find.byType(MaterialApp),
      matchesGoldenFile('volt_shots/$name.png'),
    );
  }

  final busyStore = [
    busyOrder('41', 'received', 12, 7),
    busyOrder('42', 'received', 1, 2),
    busyOrder('38', 'preparing', 22, 4),
    busyOrder('36', 'ready', 18, 2),
  ];

  testWidgets('a long new order is shortened and opens in full', (
    tester,
  ) async {
    final (_, controller) = await openScreen(
      tester,
      busyStore,
      const Size(390, 844),
    );
    await shot(tester, 'cashier_new');
    expect(find.text('مخلل'), findsNothing);
    await tester.tap(find.byKey(const ValueKey('cashier-more-items')));
    await tester.pump();
    expect(find.text('مخلل'), findsOneWidget);
    controller.stop();
  });

  testWidgets('ticking items shows progress and asks about the missed ones', (
    tester,
  ) async {
    final (server, controller) = await openScreen(
      tester,
      busyStore,
      const Size(390, 844),
    );
    await tester.tap(find.text('بتتحضّر'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('فرخة مشوية'));
    await tester.tap(find.text('أرز بسمتي'));
    await tester.pumpAndSettle();
    expect(find.text('جهّزت 2 من 4'), findsOneWidget);
    await shot(tester, 'cashier_preparing');

    await tester.tap(find.text('الطلب جاهز للتسليم'));
    await tester.pumpAndSettle();
    expect(find.text('لسه صنفين من غير علامة'), findsOneWidget);
    await tester.tap(find.text('أكمّل التحضير'));
    await tester.pumpAndSettle();
    expect(server.calls.where((c) => c['action'] == 'store-stage'), isEmpty);
    await tester.tap(find.text('سلطة خضرا'));
    await tester.tap(find.text('بيبسي لتر'));
    await tester.pump();
    await tester.tap(find.text('الطلب جاهز للتسليم'));
    await tester.pumpAndSettle();
    expect(
      server.calls.where((c) => c['action'] == 'store-stage'),
      hasLength(1),
    );
    expect(find.text('شوفه'), findsOneWidget);
    controller.stop();
  });

  testWidgets('the work log is one tap away and back returns to the orders', (
    tester,
  ) async {
    final (_, controller) = await openScreen(
      tester,
      busyStore,
      const Size(390, 844),
    );
    await tester.tap(find.byKey(const ValueKey('cashier-section-1')));
    await tester.pumpAndSettle();
    expect(find.text('#1041'), findsNothing);
    // New orders stay in sight.
    expect(
      find.descendant(of: find.byType(NavigationBar), matching: find.text('2')),
      findsWidgets,
    );
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('#1041'), findsOneWidget);
    controller.stop();
  });

  testWidgets('a tablet shows the four stages side by side', (tester) async {
    final (_, controller) = await openScreen(
      tester,
      busyStore,
      const Size(1280, 800),
    );
    expect(find.byType(NavigationRail), findsOneWidget);
    for (final number in ['#1041', '#1042', '#1038', '#1036']) {
      expect(find.text(number), findsOneWidget);
    }
    await shot(tester, 'cashier_tablet');
    controller.stop();
  });

  for (final (name, size, text) in [
    ('small_phone', const Size(320, 640), 1.0),
    ('big_text', const Size(360, 740), 1.6),
    ('landscape', const Size(800, 360), 1.0),
    ('small_tablet', const Size(800, 1280), 1.0),
  ]) {
    testWidgets('nothing overflows: $name', (tester) async {
      final (_, controller) = await openScreen(
        tester,
        busyStore,
        size,
        text: text,
      );
      expect(tester.takeException(), isNull);
      await shot(tester, 'cashier_$name');
      controller.stop();
    });
  }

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
