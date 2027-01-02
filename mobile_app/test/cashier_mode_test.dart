import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/services/cashier_alerts.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/design/design.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cashier_controller.dart';
import 'package:sangoub_customer_app/providers/notification_inbox_provider.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_home_screen.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_queue.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_order_page.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_order_parts.dart';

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

class _Auth extends Fake with ChangeNotifier implements AuthProvider {
  @override
  UserModel? get currentUser => UserModel(
    id: 'cashier-1',
    name: 'سارة محمود',
    email: 'cashier@example.test',
    phone: '',
    role: UserRole.restaurant,
  );

  @override
  String? get authenticatedUserId => 'cashier-1';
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
            'store': {
              'id': _store,
              'name': 'الشبراوي',
              'logoUrl': '/api/catalog-images?key=logo.webp',
            },
          }), 200);
        case 'portal-active':
          return _json(({'items': rows}), 200);
        case 'store-handover':
          return body['code'] == '1234'
              ? _json({'ok': true})
              : _json({'error': 'الكود غير صحيح.'}, 400);
        case 'report-issue':
          for (final row in rows.where((r) => r['id'] == body['orderId'])) {
            row
              ..['issueOpen'] = true
              ..['issue'] = body['reason'];
          }
          return _json({'ok': true});
        case 'print-request':
          return _json({'ok': true, 'id': 'j1'});
        case 'store-stage':
          for (final row in rows.where((r) => r['id'] == body['orderId'])) {
            row['kitchenStatus'] = {_store: body['next']};
          }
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
    expect(profile.storeLogo, '/api/catalog-images?key=logo.webp');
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

  testWidgets('an open order shows what to prepare and the next step', (
    tester,
  ) async {
    var pressed = false;
    final order = CashierOrder.fromMap(_order('a', 'received'), _store);
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: CashierOrderPage(
            order: order,
            now: DateTime.parse('2026-12-27T10:05:00Z'),
            step: (
              label: 'الكل متوفر، قبول',
              color: Colors.orange,
              run: () => pressed = true,
            ),
          ),
        ),
      ),
    );
    expect(find.text('ساندوتش فول'), findsOneWidget);
    expect(find.text('طحينة، سلطة، فينو'), findsOneWidget);
    expect(find.text('ملاحظة: زيادة شطة'), findsOneWidget);
    expect(find.text('ملاحظات الطلب: من غير بصل'), findsOneWidget);
    expect(find.text('منذ 5 دقائق'), findsOneWidget);
    await tester.tap(find.text('الكل متوفر، قبول'));
    expect(pressed, isTrue);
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
    NotificationInboxProvider? inbox,
  }) async {
    tester.view.physicalSize = size * 2;
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    final server = _Server(rows);
    final controller = CashierController(
      storeId: _store,
      service: server.service(),
    );
    final app = MaterialApp(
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
          storeLogo: 'assets/images/sangoub_market_logo.jpg',
        ),
        controller: controller,
        ring: () async {},
        alerts: _Alerts(),
      ),
    );
    await tester.pumpWidget(
      inbox == null
          ? app
          : MultiProvider(
              providers: [
                ChangeNotifierProvider.value(value: inbox),
                ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth()),
              ],
              child: app,
            ),
    );
    await tester.runAsync(() => controller.refresh());
    await tester.pumpAndSettle();
    return (server, controller);
  }

  Future<void> shot(WidgetTester tester, String name) async {
    if (!_shots) return;
    for (final image in find.byType(Image).evaluate()) {
      await tester.runAsync(
        () => precacheImage((image.widget as Image).image, image),
      );
    }
    await tester.pump();
    await expectLater(
      find.byType(MaterialApp),
      matchesGoldenFile('volt_shots/$name.png'),
    );
  }

  final ready = {
    'ticket': 'kitchen',
    'state': 'printed',
    'at': '2027-01-01T10:05:00Z',
  };
  // Made for each test: a step changes the rows.
  List<Map<String, dynamic>> busyStore() => [
    busyOrder('41', 'received', 12, 7),
    busyOrder('42', 'received', 1, 2),
    {
      ...busyOrder('38', 'preparing', 22, 4),
      'prints': [ready],
    },
    {...busyOrder('36', 'ready', 18, 2), 'prints': const []},
    busyOrder('35', 'ready', 20, 1, courier: 'أحمد'),
    {
      ...busyOrder('30', 'picked_up', 50, 1, courier: 'سيد'),
      'orderStatus': 'with_courier',
    },
  ];
  const phone = Size(390, 844);
  Finder tile(String id) => find.byKey(ValueKey('cashier-order-$id'));

  testWidgets('the top counts what needs the cashier, and the guide walks it', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, busyStore(), phone);
    final hero = find.byKey(const ValueKey('cashier-hero'));
    expect(find.descendant(of: hero, matching: find.text('3')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('cashier-help')));
    await tester.pumpAndSettle();
    for (var step = 1; step <= 5; step++) {
      expect(find.text('$step من 5'), findsOneWidget);
      await shot(tester, 'cashier_tour_$step');
      await tester.tap(find.byKey(const ValueKey('app-tour-next')));
      await tester.pumpAndSettle();
    }
    expect(find.byKey(const ValueKey('app-tour')), findsNothing);
    // Down the list the orders have the room of the number, and back up it
    // returns.
    await tester.drag(find.byType(CashierQueue), const Offset(0, -150));
    await tester.pumpAndSettle();
    expect(hero, findsNothing);
    await shot(tester, 'cashier_scrolled');
    await tester.drag(find.byType(CashierQueue), const Offset(0, 500));
    await tester.pumpAndSettle();
    expect(hero, findsOneWidget);
    // Another stage has the room of the number.
    await tester.tap(find.byKey(const ValueKey('app-tab-2')));
    await tester.pumpAndSettle();
    expect(hero, findsNothing);
    expect(tester.takeException(), isNull);
    controller.stop();
  });

  /// Scrolls the list down to an order that is not built yet.
  Future<void> reveal(WidgetTester tester, Finder order) async {
    for (var i = 0; i < 10 && order.evaluate().isEmpty; i++) {
      await tester.drag(find.byType(CashierQueue), const Offset(0, -200));
      await tester.pumpAndSettle();
    }
    await tester.ensureVisible(order);
  }

  testWidgets('one list puts what needs the cashier first', (tester) async {
    final (_, controller) = await openScreen(
      tester,
      busyStore(),
      const Size(390, 1800),
    );
    final tops = [
      for (final id in ['41', '42', '36', '38', '35'])
        tester.getTopLeft(tile(id)).dy,
    ];
    expect(tops, [...tops]..sort());
    // Orders that left stay folded until asked for.
    expect(tile('30'), findsNothing);
    await tester.tap(find.byKey(const ValueKey('cashier-group-out')));
    await tester.pumpAndSettle();
    expect(tile('30'), findsOneWidget);
    controller.stop();
  });

  testWidgets('an accepted order moves on from the list or its own page', (
    tester,
  ) async {
    final (server, controller) = await openScreen(tester, busyStore(), phone);
    await shot(tester, 'cashier_queue');
    await tester.tap(find.text('الكل متوفر، قبول').first);
    await tester.pumpAndSettle();
    // The cashier stays on the list; the kitchen has the order now.
    expect(find.byKey(const ValueKey('cashier-page-41')), findsNothing);
    await tester.pump(const Duration(seconds: 6));
    await tester.pumpAndSettle();
    await reveal(tester, tile('41'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('#1041'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-page-41')), findsOneWidget);
    await shot(tester, 'cashier_order');

    // The kitchen prepares: nothing to tick, and only its own paper.
    expect(find.text('متوفر'), findsNothing);
    await tester.tap(find.text('الطلب جاهز').last);
    await tester.pumpAndSettle();
    expect(
      server.calls.where((c) => c['action'] == 'store-stage'),
      hasLength(2),
    );
    await tester.pump(const Duration(seconds: 6));
    await tester.pumpAndSettle();

    // The next order is one tap away, and back returns to the list.
    await tester.tap(find.byKey(const ValueKey('cashier-next-order')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-page-42')), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView).first, const Offset(0, 900));
    await tester.pumpAndSettle();
    expect(tile('42'), findsOneWidget);
    controller.stop();
  });

  testWidgets('what the store does not have goes to the administration', (
    tester,
  ) async {
    final (server, controller) = await openScreen(tester, busyStore(), phone);
    await tester.tap(find.text('#1041'));
    await tester.pumpAndSettle();
    expect(find.text('متوفر'), findsNWidgets(7));
    expect(find.byKey(const ValueKey('cashier-print-kitchen')), findsNothing);
    await shot(tester, 'cashier_new');
    await tester.tap(find.text('أرز بسمتي'));
    await tester.tap(find.text('عيش بلدي'));
    await tester.pumpAndSettle();
    expect(find.text('غير متوفر'), findsNWidgets(2));
    await shot(tester, 'cashier_missing');
    await tester.tap(find.text('إبلاغ الإدارة (2 غير متوفر)'));
    await tester.pumpAndSettle();
    expect(server.calls.singleWhere((c) => c['action'] == 'report-issue'), {
      'action': 'report-issue',
      'orderId': '41',
      'storeId': _store,
      'reason': 'غير متوفر: 2 أرز بسمتي، 5 عيش بلدي',
    });
    // It waits for the answer, and nobody can move it on.
    expect(find.text('بانتظار رد الإدارة.'), findsOneWidget);
    expect(find.text('متوفر'), findsNothing);
    await shot(tester, 'cashier_waiting');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('بانتظار رد الإدارة'), findsOneWidget);

    // The answer lets it go on, and is read on the order.
    server.rows.firstWhere((r) => r['id'] == '41')
      ..['issueOpen'] = false
      ..['issueAnswer'] = 'العميل موافق من غيرهم';
    await tester.runAsync(() => controller.refresh());
    await tester.pumpAndSettle();
    await reveal(tester, tile('41'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('#1041'));
    await tester.pumpAndSettle();
    expect(find.text('رد الإدارة: العميل موافق من غيرهم'), findsOneWidget);
    expect(find.text('الكل متوفر، قبول'), findsOneWidget);
    controller.stop();
  });

  testWidgets('something that ran out while preparing is said too', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, busyStore(), phone);
    await reveal(tester, tile('38'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('#1038'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('cashier-ran-out')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('فرخة مشوية'));
    await tester.pumpAndSettle();
    expect(find.text('إبلاغ الإدارة (1 غير متوفر)'), findsOneWidget);
    controller.stop();
  });

  test('each stage has its own paper', () {
    expect(CashierStage.values.map(paperOf), [
      null,
      StoreTicket.kitchen,
      StoreTicket.customer,
      StoreTicket.customer,
      null,
    ]);
  });

  testWidgets('a stage offers its own paper to print again', (tester) async {
    final (server, controller) = await openScreen(tester, busyStore(), phone);
    final kitchen = find.byKey(const ValueKey('cashier-print-kitchen'));
    final customer = find.byKey(const ValueKey('cashier-print-customer'));
    await reveal(tester, tile('38'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('#1038'));
    await tester.pumpAndSettle();
    await shot(tester, 'cashier_print');
    expect(customer, findsNothing);
    await tester.tap(kitchen);
    await tester.pumpAndSettle();
    expect(server.calls.singleWhere((c) => c['action'] == 'print-request'), {
      'action': 'print-request',
      'orderId': '38',
      'storeId': _store,
      'ticket': 'kitchen',
    });
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await reveal(tester, tile('36'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('#1036'));
    await tester.pumpAndSettle();
    expect(kitchen, findsNothing);
    expect(customer, findsOneWidget);
    await shot(tester, 'cashier_invoice');
    controller.stop();
  });

  testWidgets('a failed kitchen ticket is said on the list', (tester) async {
    final rows = busyStore();
    rows[2]['prints'] = [
      {...ready, 'state': 'failed', 'error': 'الطابعة مقفولة'},
    ];
    final (_, controller) = await openScreen(tester, rows, phone);
    await reveal(tester, tile('38'));
    await tester.pumpAndSettle();
    expect(find.textContaining('لم يُطبع بون المطبخ'), findsOneWidget);
    await tester.tap(tile('38'));
    await tester.pumpAndSettle();
    expect(find.text('الطابعة مقفولة'), findsOneWidget);
    await shot(tester, 'cashier_print_failed');
    controller.stop();
  });

  testWidgets('an unpaid online order waits and a courier takes by code', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, [
      _order('a', 'received', paid: false),
      _order('b', 'ready')..['courierName'] = 'أحمد',
    ], phone);
    expect(find.text('الكل متوفر، قبول'), findsNothing);
    await tester.tap(tile('a'));
    await tester.pumpAndSettle();
    expect(find.textContaining('تأكيد الدفع'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tester.tap(find.text('تسليم للمندوب بالرمز'));
    await tester.pumpAndSettle();
    expect(find.byType(HandoverCodeDialog), findsOneWidget);
    await shot(tester, 'cashier_code');
    controller.stop();
  });

  testWidgets('a new order is said above the open one', (tester) async {
    final (server, controller) = await openScreen(tester, busyStore(), phone);
    await reveal(tester, tile('38'));
    await tester.pumpAndSettle();
    await tester.tap(tile('38'));
    await tester.pumpAndSettle();
    server.rows = [...server.rows, busyOrder('50', 'received', 0, 3)];
    await tester.runAsync(() => controller.refresh());
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-arrival')), findsOneWidget);
    await shot(tester, 'cashier_arrival');
    await tester.tap(find.byKey(const ValueKey('cashier-arrival-open')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-page-50')), findsOneWidget);
    expect(find.byKey(const ValueKey('cashier-arrival')), findsNothing);
    controller.stop();
  });

  testWidgets('the work log is one tap away and back returns to the orders', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, busyStore(), phone);
    await tester.tap(find.byKey(const ValueKey('cashier-section-1')));
    await tester.pumpAndSettle();
    expect(tile('41'), findsNothing);
    // What needs the cashier stays in sight.
    expect(
      find.descendant(of: find.byType(AppDock), matching: find.text('3')),
      findsWidgets,
    );
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(tile('41'), findsOneWidget);
    controller.stop();
  });

  testWidgets('the sections stay under every page, clear of the phone edges', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, busyStore(), phone);
    // An iPhone: its clock above and its line below.
    tester.view.padding = const FakeViewPadding(top: 118, bottom: 68);
    await tester.pumpAndSettle();
    final dock = find.byType(AppDock);
    expect(tester.getSize(dock).height, lessThan(120));
    await reveal(tester, tile('41'));
    await tester.pumpAndSettle();
    await tester.tap(tile('41'));
    await tester.pumpAndSettle();
    final page = find.byKey(const ValueKey('cashier-page-41'));
    expect(page, findsOneWidget);
    expect(dock, findsOneWidget);
    expect(tester.getRect(page).bottom, lessThan(tester.getRect(dock).top + 1));
    await shot(tester, 'cashier_order_dock');
    await tester.tap(find.byKey(const ValueKey('cashier-section-0')));
    await tester.pumpAndSettle();
    expect(page, findsNothing);
    expect(tile('41'), findsOneWidget);
    await shot(tester, 'cashier_list_dock');
    await tester.tap(tile('41'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('cashier-section-1')));
    await tester.pumpAndSettle();
    expect(page, findsNothing);
    expect(tester.widget<AppDock>(dock).selected, 1);
    controller.stop();
  });

  testWidgets('swiping turns the stages, the work log and back', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, busyStore(), phone);
    Future<void> swipe(double dx) async {
      await tester.fling(find.byType(PageView), Offset(dx, 0), 1200);
      await tester.pumpAndSettle();
    }

    // In Arabic the next page is on the left: the finger goes right.
    await swipe(300);
    expect(tile('41'), findsOneWidget);
    expect(tile('38'), findsNothing);
    await shot(tester, 'cashier_stage_new');
    await swipe(300);
    expect(tile('38'), findsOneWidget);
    expect(tile('41'), findsNothing);
    await swipe(-300);
    expect(tile('41'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('app-tab-4')));
    await tester.pumpAndSettle();
    expect(tile('30'), findsOneWidget);
    // After the last stage comes the work log.
    await swipe(300);
    expect(find.text('قيمة الطلبات'), findsNothing);
    expect(find.byKey(const ValueKey('work-today')), findsOneWidget);
    controller.stop();
  });

  testWidgets('an open order is swiped back to the list or on to the next', (
    tester,
  ) async {
    final (_, controller) = await openScreen(tester, busyStore(), phone);
    await tester.tap(find.text('#1041'));
    await tester.pumpAndSettle();
    final page = find.byKey(const ValueKey('cashier-page-41'));

    // Half a push shows the list behind, and lets go without leaving.
    final finger = await tester.startGesture(const Offset(300, 400));
    for (var i = 0; i < 5; i++) {
      await finger.moveBy(const Offset(-20, 0));
      await tester.pump();
    }
    expect(tile('42'), findsOneWidget);
    await shot(tester, 'cashier_swipe');
    await finger.up();
    await tester.pumpAndSettle();
    expect(page, findsOneWidget);

    await tester.fling(page, const Offset(300, 0), 1200);
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-page-42')), findsOneWidget);
    await tester.fling(
      find.byKey(const ValueKey('cashier-page-42')),
      const Offset(-300, 0),
      1200,
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-page-42')), findsNothing);
    expect(tile('42'), findsOneWidget);
    controller.stop();
  });

  testWidgets('the bell counts, lowers its curtain and opens the order', (
    tester,
  ) async {
    final read = <String>[];
    Map<String, dynamic> row(String id, String title, String? order) => {
      'id': id,
      'title': title,
      'body': order == null ? 'تحديث مهم من الإدارة.' : 'طلب محتاج تحضير.',
      'is_read': read.contains(id),
      'created_at': DateTime.now()
          .toUtc()
          .subtract(const Duration(minutes: 4))
          .toIso8601String(),
      'target_screen': order == null ? null : 'merchant-orders',
      'data': {'targetId': ?order},
    };
    final inbox = NotificationInboxProvider(
      load: () async => {
        'notifications': [
          row('n1', 'طلب جديد #SNG-1042', '42'),
          row('n2', 'مواعيد العيد', null),
          row('n3', 'طلب جديد #SNG-0999', '99'),
        ],
        'unreadCount': 3 - read.length,
      },
      saveRead: (id, {bool all = false}) async => read.add(id),
    )..setAccount('cashier-1');
    final (_, controller) = await openScreen(
      tester,
      busyStore(),
      phone,
      inbox: inbox,
    );
    // The store and the cashier are in the header.
    expect(find.byType(StoreLogo), findsOneWidget);
    expect(
      tester.widget<StoreLogo>(find.byType(StoreLogo)).url,
      'assets/images/sangoub_market_logo.jpg',
    );
    expect(find.text('الشبراوي'), findsOneWidget);
    expect(find.text('الكاشير: سارة محمود'), findsOneWidget);
    await shot(tester, 'cashier_header');
    final bell = find.byKey(const ValueKey('notification-bell'));
    expect(find.descendant(of: bell, matching: find.text('3')), findsOneWidget);
    await tester.tap(bell);
    await tester.pumpAndSettle();
    expect(find.text('الإشعارات (3 جديد)'), findsOneWidget);
    // It hangs under the header, which stays in sight.
    final edge = tester.getBottomLeft(find.byType(StoreLogo)).dy;
    expect(
      tester.getTopLeft(find.text('الإشعارات (3 جديد)')).dy,
      greaterThan(edge),
    );
    await shot(tester, 'cashier_curtain');

    // An order that ended says so and stays on the list.
    await tester.tap(find.byKey(const ValueKey('notification-n3')));
    await tester.pumpAndSettle();
    expect(find.textContaining('انتهى هذا الطلب'), findsOneWidget);

    await tester.tap(bell);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('notification-n1')));
    await tester.pumpAndSettle();
    expect(read, ['n3', 'n1']);
    expect(find.byKey(const ValueKey('cashier-page-42')), findsOneWidget);
    controller.stop();
  });

  testWidgets('a tablet keeps the list beside the open order', (tester) async {
    final (_, controller) = await openScreen(
      tester,
      busyStore(),
      const Size(1280, 800),
    );
    expect(find.byType(NavigationRail), findsOneWidget);
    expect(find.byKey(const ValueKey('cashier-page-41')), findsOneWidget);
    await tester.tap(find.text('#1042'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('cashier-page-42')), findsOneWidget);
    expect(tile('41'), findsOneWidget);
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
        busyStore(),
        size,
        text: text,
      );
      expect(tester.takeException(), isNull);
      await shot(tester, 'cashier_$name');
      // The open order too.
      await reveal(tester, tile('41'));
      await tester.tap(find.text('#1041').first);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      await shot(tester, 'cashier_${name}_order');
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
