import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/core/services/courier_ring_notification.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_courier_tracker.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_order_page.dart';

import 'bundled_fonts.dart';

Widget _app(Widget child) => MaterialApp(
  home: Directionality(
    textDirection: TextDirection.rtl,
    child: Scaffold(body: SingleChildScrollView(child: child)),
  ),
);

void main() {
  setUpAll(loadBundledTestFonts);

  test('the server position reads with the store and the distance', () {
    final position = CourierOnTheWay.fromMap({
      'coordinates': {'latitude': 30.01, 'longitude': 31.74},
      'updatedAt': '2026-12-31T10:00:00Z',
      'comingToStore': true,
      'store': {'latitude': 30.012, 'longitude': 31.739},
      'storeDistanceMeters': 640.4,
    })!;
    expect(position.storeDistanceMeters, 640);
    expect(position.hasStore, isTrue);
    expect(CourierOnTheWay.fromMap(null), isNull);
    expect(CourierOnTheWay.fromMap({'coordinates': {}}), isNull);
  });

  testWidgets('the cashier sees how far the courier is from the store', (
    tester,
  ) async {
    await tester.pumpWidget(
      _app(
        CashierCourierTracker(
          showMap: false,
          locate: () async => CourierOnTheWay(
            latitude: 30.01,
            longitude: 31.74,
            updatedAt: DateTime.now(),
            storeLatitude: 30.012,
            storeLongitude: 31.739,
            storeDistanceMeters: 1250,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('المندوب على بعد 1.3 كم من المتجر'), findsOneWidget);
    expect(find.text('محدّث الآن'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a courier at the door reads as arrived', (tester) async {
    await tester.pumpWidget(
      _app(
        CashierCourierTracker(
          showMap: false,
          locate: () async => CourierOnTheWay(
            latitude: 30.01,
            longitude: 31.74,
            updatedAt: DateTime.now(),
            storeDistanceMeters: 40,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('المندوب على وشك الوصول إلى المتجر'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a ready order with a courier follows the courier on the card', (
    tester,
  ) async {
    var asked = 0;
    final order = CashierOrder.fromMap({
      'id': 'a',
      'orderNumber': 'SNG-1',
      'orderStatus': 'ready',
      'kitchenStatus': {'store-1': 'ready'},
      'createdAt': '2026-12-31T10:00:00Z',
      'courierName': 'أحمد',
      'items': [],
    }, 'store-1');
    await tester.pumpWidget(
      MaterialApp(
        home: CashierOrderPage(
          order: order,
          step: null,
          locateCourier: () async {
            asked++;
            return null;
          },
        ),
      ),
    );
    await tester.pump();
    expect(asked, 1);
    expect(
      find.byKey(const ValueKey('cashier-courier-no-position')),
      findsOneWidget,
    );
    await tester.pumpWidget(const SizedBox());
  });

  test('a courier request rings only when it carries its words', () {
    expect(
      CourierRingNotification.isRing({
        'ring': '1',
        'title': 'طلب قريب',
        'body': 'افتح التطبيق',
      }),
      isTrue,
    );
    expect(CourierRingNotification.isRing({'ring': '1'}), isFalse);
    expect(
      CourierRingNotification.isRing({'title': 'x', 'body': 'y'}),
      isFalse,
    );
    expect(CourierRingNotification.timeoutMillis({'ringSeconds': '60'}), 60000);
    expect(CourierRingNotification.timeoutMillis({}), 60000);
    expect(
      CourierRingNotification.timeoutMillis({'ringSeconds': '9999'}),
      300000,
    );
    final android = CourierRingNotification.details({
      'ringSeconds': '60',
    }).android!;
    expect(android.additionalFlags, [4]);
    expect(android.timeoutAfter, 60000);
  });
}
