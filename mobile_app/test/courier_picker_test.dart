import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/design/design.dart';
import 'package:sangoub_customer_app/providers/courier_picker_controller.dart';
import 'package:sangoub_customer_app/screens/cashier/courier_picker_screen.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');
const _store = '22222222-2222-2222-2222-222222222222';

/// Answers like the server: a courier asked stays pending until told to
/// decline or accept.
class _FakeService extends CashierService {
  _FakeService() : super(token: () async => 'token');

  final asked = <String>[];
  String? pending;
  bool accepted = false;
  Map<String, dynamic> trip = const {};

  static const couriers = [
    {'id': 'own-1', 'name': 'سامح', 'own': true, 'distanceMeters': 120},
    {'id': 'near-1', 'name': 'كريم', 'own': false, 'distanceMeters': 300},
  ];

  @override
  Future<DispatchState> dispatchState(String orderId, String storeId) async =>
      DispatchState.fromMap({
        'ready': true,
        'store': {'latitude': 30.0, 'longitude': 31.0},
        'couriers': couriers,
        'pending': pending == null
            ? null
            : {
                'courierId': pending,
                'name': 'x',
                'expiresAt': '2030-01-01T00:00:00Z',
              },
        'assigned': accepted
            ? {
                'courierId': 'near-1',
                'name': 'كريم',
                'phone': '010',
                'vehicle': 'motorcycle',
                'orderStatus': 'ready',
                ...trip,
              }
            : null,
      });

  @override
  Future<void> requestCourier(
    String orderId,
    String storeId,
    String courierId,
  ) async {
    asked.add(courierId);
    pending = courierId;
  }
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  test('the store stays in the middle of the map', () {
    const store = LatLng(30.0106, 31.7399);
    final points = aroundStore(store, const [
      LatLng(30.05, 31.70),
      LatLng(30.02, 31.741),
    ]);
    double middle(double Function(LatLng) of) {
      final values = points.map(of).toList()..sort();
      return (values.first + values.last) / 2;
    }

    expect(middle((p) => p.latitude), closeTo(store.latitude, 1e-9));
    expect(middle((p) => p.longitude), closeTo(store.longitude, 1e-9));
  });

  test('the next courier is asked when one does not answer', () async {
    var now = DateTime(2026, 12, 28, 12);
    final service = _FakeService();
    final controller = CourierPickerController(
      orderId: 'o',
      storeId: _store,
      service: service,
      clock: () => now,
    );
    await controller.refresh();
    expect(controller.nextCourier?.id, 'own-1');
    await controller.ask(controller.nextCourier!);
    expect(controller.askingId, 'own-1');
    expect(controller.remaining, const Duration(seconds: 60));
    now = now.add(const Duration(seconds: 45));
    expect(controller.remaining, const Duration(seconds: 15));

    // The request ran out on the server.
    service.pending = null;
    await controller.refresh();
    expect(controller.passed, {'own-1'});
    expect(service.asked, ['own-1', 'near-1']);
    expect(controller.askingId, 'near-1');

    service.accepted = true;
    service.pending = null;
    await controller.refresh();
    expect(controller.assigned, isTrue);
    controller.dispose();
  });

  test('with auto-next off the cashier chooses again', () async {
    final service = _FakeService();
    final controller = CourierPickerController(
      orderId: 'o',
      storeId: _store,
      service: service,
    );
    controller.autoNext = false;
    await controller.refresh();
    await controller.ask(controller.nextCourier!);
    service.pending = null;
    await controller.refresh();
    expect(service.asked, ['own-1']);
    expect(controller.askingId, isNull);
    expect(controller.notice, 'سامح لم يقبل الطلب.');
    controller.dispose();
  });

  test('the arrival time follows the distance and the vehicle', () {
    expect(courierEtaMinutes(null), isNull);
    expect(courierEtaMinutes(50, vehicle: 'motorcycle'), 0);
    expect(courierEtaMinutes(300, vehicle: 'motorcycle'), 1);
    // 1.5 km straight is about 2 km by road: 5 minutes at 25 km/h.
    expect(courierEtaMinutes(1500, vehicle: 'motorcycle'), 5);
    expect(courierEtaMinutes(5000, vehicle: 'motorcycle'), 17);
    expect(courierEtaMinutes(1500), 7);
  });

  test('after acceptance the courier is followed until he collects', () async {
    final service = _FakeService()..accepted = true;
    final controller = CourierPickerController(
      orderId: 'o',
      storeId: _store,
      service: service,
      refreshEvery: const Duration(hours: 1),
    );
    controller.start();
    await pumpEventQueue();
    expect(controller.assigned, isTrue);
    expect(controller.state?.etaMinutes, isNull);

    service.trip = {
      'latitude': 30.01,
      'longitude': 31.0,
      'distanceMeters': 1500,
    };
    await controller.refresh();
    expect(controller.state?.etaMinutes, 5);
    expect(controller.state?.assignedLatitude, 30.01);

    service.trip = {'orderStatus': 'picked_up', 'distanceMeters': 10};
    await controller.refresh();
    expect(controller.state?.collected, isTrue);
    controller.dispose();
  });

  testWidgets('the screen stays open and shows the courier coming', (
    tester,
  ) async {
    final service = _FakeService()
      ..accepted = true
      ..trip = {'latitude': 30.01, 'longitude': 31.0, 'distanceMeters': 1500};
    final order = CashierOrder.fromMap({
      'id': 'o',
      'orderNumber': '77',
      'orderStatus': 'ready',
      'createdAt': '2026-12-28T10:00:00Z',
      'items': const [],
      'paymentReady': true,
    }, _store);
    await tester.pumpWidget(
      MaterialApp(
        home: CourierPickerScreen(
          order: order,
          showMap: false,
          controller: CourierPickerController(
            orderId: 'o',
            storeId: _store,
            service: service,
            refreshEvery: const Duration(hours: 1),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.textContaining('مندوب الطلب'), findsOneWidget);
    expect(find.text('يوصل خلال 5 دقائق تقريبًا'), findsOneWidget);
    expect(find.text('كريم على بعد 1.5 كم من المتجر.'), findsOneWidget);
    expect(find.byKey(const ValueKey('picker-tracking-call')), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  for (final (name, size) in [
    ('phone', const Size(390, 844)),
    ('small phone', const Size(320, 568)),
    ('landscape', const Size(740, 360)),
  ]) {
    testWidgets('the couriers are pushed down to see more map: $name', (
      tester,
    ) async {
      tester.view.physicalSize = size * 2;
      tester.view.devicePixelRatio = 2;
      if (name == 'phone') {
        tester.view.padding = const FakeViewPadding(top: 118, bottom: 68);
      }
      addTearDown(tester.view.reset);
      int? section;
      await tester.pumpWidget(
        MaterialApp(
          debugShowCheckedModeBanner: false,
          home: CourierPickerScreen(
            order: CashierOrder.fromMap({
              'id': 'o',
              'orderNumber': '77',
              'orderStatus': 'ready',
              'createdAt': '2026-12-28T10:00:00Z',
              'items': const [],
              'paymentReady': true,
            }, _store),
            dock: (_) => AppDock(
              keyName: 'dock',
              selected: 0,
              onSelect: (index) => section = index,
              items: const [
                (icon: AppIcons.receiptText, label: 'الطلبات', count: 2),
                (icon: AppIcons.clipboardCheck, label: 'سجل العمل', count: 0),
                (icon: AppIcons.user, label: 'حسابي', count: 0),
              ],
            ),
            controller: CourierPickerController(
              orderId: 'o',
              storeId: _store,
              service: _FakeService(),
              refreshEvery: const Duration(hours: 1),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      final sheet = find.byKey(const ValueKey('app-map-sheet'));
      final handle = find.byKey(const ValueKey('app-map-sheet-handle'));
      final map = find.byType(FlutterMap);
      final pin = find.byType(StoreLogo);
      double seen() => tester.getRect(sheet).top - tester.getRect(map).top;
      void storeInTheMiddle() {
        final middle = tester.getRect(map).top + (seen() + 20) / 2;
        expect(tester.getCenter(pin).dy, closeTo(middle, 2));
      }

      Future<void> shot(String suffix) async {
        if (!_shots) return;
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('volt_shots/picker_${name}_$suffix.png'),
        );
      }

      final before = seen();
      storeInTheMiddle();
      await shot('half');
      await tester.drag(handle, Offset(0, size.height));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      await tester.pump(const Duration(seconds: 1));
      expect(seen(), greaterThan(before * 1.3));
      storeInTheMiddle();
      // The title stays in sight, above the sections.
      expect(
        tester.getRect(find.text('اختيار المندوب')).bottom,
        lessThan(tester.getRect(find.byType(AppDock)).top),
      );
      await shot('down');
      await tester.tap(handle);
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      await tester.pump(const Duration(seconds: 1));
      expect(seen(), closeTo(before, 2));
      await tester.drag(handle, Offset(0, -size.height));
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      await tester.pump(const Duration(seconds: 1));
      expect(seen(), lessThan(before));
      await shot('up');
      await tester.tap(find.byKey(const ValueKey('dock-1')));
      expect(section, 1);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
    });
  }

  testWidgets('the screen lists both kinds of couriers and counts down', (
    tester,
  ) async {
    final service = _FakeService();
    final order = CashierOrder.fromMap({
      'id': 'o',
      'orderNumber': '77',
      'orderStatus': 'ready',
      'createdAt': '2026-12-28T10:00:00Z',
      'items': const [],
      'paymentReady': true,
    }, _store);
    await tester.pumpWidget(
      MaterialApp(
        home: CourierPickerScreen(
          order: order,
          showMap: false,
          controller: CourierPickerController(
            orderId: 'o',
            storeId: _store,
            service: service,
            refreshEvery: const Duration(hours: 1),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('مناديب المتجر'), findsOneWidget);
    expect(find.text('مناديب سنجوب القريبين'), findsOneWidget);
    await tester.tap(
      find.descendant(
        of: find.byKey(const ValueKey('picker-courier-own-1')),
        matching: find.text('طلب المندوب'),
      ),
    );
    await tester.pump();
    expect(service.asked, ['own-1']);
    expect(find.text('بانتظار موافقة المندوب'), findsOneWidget);
    if (_shots) {
      tester.view.physicalSize = const Size(1170, 2532);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pump();
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/courier_picker.png'),
      );
    }
    await tester.pumpWidget(const SizedBox());
  });
}
