import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sangoub_customer_app/models/checkout_pricing.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/widgets/checkout_totals.dart';
import 'package:sangoub_customer_app/widgets/order_invoice_card.dart';
import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  testWidgets('tracking invoice preserves the charged total and item options', (
    tester,
  ) async {
    final order = OrderModel.fromMap({
      'subtotal': 70,
      'delivery_fee': 10,
      'total_amount': 84.9,
      'restaurantName': 'متجر',
      'items': [
        {
          'product': {'id': 'test-product', 'name': 'قهوة', 'price': 30},
          'quantity': 2,
          'extraPrice': 5,
          'selectedOptions': {'الحجم': 'كبير'},
        },
      ],
    });
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: SingleChildScrollView(child: OrderInvoiceCard(order: order)),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('قهوة'), findsOneWidget);
    expect(find.text('×2'), findsOneWidget);
    expect(find.text('الحجم: كبير'), findsOneWidget);
    expect(find.text('84.9 ج.م'), findsOneWidget);
    expect(find.text('رسوم الخدمة'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'compact RTL invoice shows actual amounts and expands the service hint',
    (tester) async {
      tester.view.physicalSize = const Size(720, 1600);
      tester.view.devicePixelRatio = 2;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: Padding(
                padding: const EdgeInsets.all(12),
                child: CheckoutTotals(
                  pricing: CheckoutPricing.estimate(
                    subtotal: 5,
                    deliveryFee: 8,
                  ),
                  showHints: true,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('17.9 ج.م'), findsOneWidget);
      expect(tester.getRect(find.text('17.9 ج.م')).left, closeTo(12, .1));
      expect(find.text('4.9 ج.م'), findsOneWidget);
      expect(find.text('8 ج.م'), findsOneWidget);
      final delivery = tester.getCenter(find.text('رسوم التوصيل'));
      final service = tester.getCenter(find.text('رسوم الخدمة'));
      expect(service.dy - delivery.dy, lessThan(34));
      await tester.tap(find.byTooltip('توضيح رسوم الخدمة'));
      await tester.pumpAndSettle();
      expect(find.textContaining('بحد أقصى 16.50'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.tap(find.byTooltip('توضيح رسوم التوصيل'));
      await tester.pumpAndSettle();
      expect(find.textContaining('بحد أقصى 16.50'), findsNothing);
      expect(find.text('يحدد المتجر رسوم التوصيل.'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('checkout separates free delivery from unavailable fees', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    for (final known in [true, false]) {
      await tester.pumpWidget(
        MaterialApp(
          builder: (context, page) => Directionality(
            textDirection: TextDirection.rtl,
            child: MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(2)),
              child: page!,
            ),
          ),
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(12),
              child: CheckoutTotals(
                pricing: CheckoutPricing.estimate(
                  subtotal: 230.5,
                  deliveryFee: 0,
                  discount: 34.25,
                ),
                showHints: true,
                deliveryFeeKnown: known,
                couponCode: 'SANGOUB-OFFER',
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('توصيل مجاني'), known ? findsOneWidget : findsNothing);
      expect(
        find.text('تُحدد عند التأكيد'),
        known ? findsNothing : findsOneWidget,
      );
      expect(find.text('خصم الكوبون (SANGOUB-OFFER)'), findsOneWidget);
      expect(find.text('-34.25 ج.م'), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });
}
