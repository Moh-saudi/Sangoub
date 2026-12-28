import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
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
        'assigned': accepted ? {'name': 'كريم', 'phone': '010'} : null,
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
    expect(find.text('مناديب المتجر (1)'), findsOneWidget);
    expect(find.text('مناديب سنجوب القريبين (1)'), findsOneWidget);
    await tester.tap(
      find.descendant(
        of: find.byKey(const ValueKey('picker-courier-own-1')),
        matching: find.text('اطلبه'),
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
