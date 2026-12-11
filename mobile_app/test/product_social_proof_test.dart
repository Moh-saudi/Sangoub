import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/product_social_proof.dart';
import 'package:sangoub_customer_app/widgets/product_social_proof_bar.dart';

import 'bundled_fonts.dart';

const _jam = ProductModel(
  id: 'jam',
  storeId: 'store',
  storeName: 'متجر',
  name: 'مربى فراولة',
  description: '',
  price: 48,
  category: 'الفطار',
);

Future<void> _pumpBar(
  WidgetTester tester,
  ProductSocialProof proof, {
  int quantity = 1,
}) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          body: ProductSocialProofBar(
            product: _jam,
            quantity: quantity,
            source: (_, _) => proof,
          ),
        ),
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 100));
}

void main() {
  setUpAll(loadBundledTestFonts);

  test('store builds never show invented figures', () {
    expect(ProductSocialProof.demoEnabled, isFalse);
    expect(
      ProductSocialProof.current(_jam, DateTime(2026, 12, 11, 20)).isEmpty,
      isTrue,
    );
  });

  test('demo figures stay plausible and move over time', () {
    final evening = DateTime(2026, 12, 11, 21);
    final a = ProductSocialProof.demo(_jam, evening);
    final again = ProductSocialProof.demo(_jam, evening);
    expect(a.viewers, again.viewers);
    expect(a.viewers, inInclusiveRange(1, 9));
    expect(
      ProductSocialProof.demo(_jam, DateTime(2026, 12, 11, 6)).soldToday,
      0,
    );
    final viewersAcrossDay = {
      for (var minute = 0; minute < 60; minute++)
        ProductSocialProof.demo(
          _jam,
          DateTime(2026, 12, 11, 21, minute),
        ).viewers,
    };
    expect(viewersAcrossDay.length, greaterThan(1));
    final products = [
      for (var i = 0; i < 30; i++)
        ProductModel(
          id: 'p$i',
          storeId: 's',
          storeName: '',
          name: '',
          description: '',
          price: 20,
          category: '',
        ),
    ];
    final sold = {
      for (final p in products) ProductSocialProof.demo(p, evening).soldToday,
    };
    expect(sold.length, greaterThan(5), reason: 'products differ');
  });

  test('pieces read naturally in Arabic', () {
    expect(arabicPieces(1), 'قطعة واحدة');
    expect(arabicPieces(2), 'قطعتين');
    expect(arabicPieces(5), '5 قطع');
    expect(arabicPieces(12), '12 قطعة');
    expect(arabicTimes(6), '6 مرات');
    expect(arabicTimes(12), '12 مرة');
  });

  testWidgets('viewers, orders today and free delivery progress are shown', (
    tester,
  ) async {
    await _pumpBar(
      tester,
      const ProductSocialProof(
        viewers: 4,
        soldToday: 12,
        freeDeliveryQuantity: 5,
      ),
      quantity: 2,
    );
    expect(find.text('يشاهده الآن 4'), findsOneWidget);
    expect(find.text('طُلب 12 مرة اليوم'), findsOneWidget);
    expect(find.text('توصيل مجاني عند طلب 5 قطع'), findsOneWidget);
    expect(find.text('أضف 3 قطع لتحصل عليه'), findsOneWidget);
    expect(
      tester
          .widget<LinearProgressIndicator>(find.byType(LinearProgressIndicator))
          .value,
      .4,
    );

    await _pumpBar(
      tester,
      const ProductSocialProof(freeDeliveryQuantity: 5),
      quantity: 7,
    );
    expect(find.text('كميتك تكفي للتوصيل المجاني'), findsOneWidget);
    expect(find.byKey(const Key('social-viewers')), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('weak figures are hidden instead of shown', (tester) async {
    await _pumpBar(tester, const ProductSocialProof(viewers: 1, soldToday: 2));
    expect(find.byType(DecoratedBox), findsNothing);
    expect(find.textContaining('يشاهده'), findsNothing);
    expect(find.textContaining('طُلب'), findsNothing);
  });
}
