import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/widgets/merchant_logo_card.dart';

import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);

  test('open stores come first, then busy, then closed', () {
    final stores = [
      StoreModel(id: 'closed', name: 'مغلق', status: 'closed'),
      StoreModel(id: 'open-1', name: 'مفتوح 1', status: 'open'),
      StoreModel(id: 'busy', name: 'مشغول', status: 'busy'),
      StoreModel(id: 'open-2', name: 'مفتوح 2', status: 'open'),
    ];
    expect(MerchantLogoCard.byAvailability(stores).map((s) => s.id), [
      'open-1',
      'open-2',
      'busy',
      'closed',
    ]);
  });

  testWidgets('the card shows delivery time when open and status otherwise', (
    tester,
  ) async {
    Future<void> show(StoreModel store) => tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: SizedBox(
              width: 110,
              child: MerchantLogoCard(store: store, onTap: () {}),
            ),
          ),
        ),
      ),
    );

    await show(
      StoreModel(
        id: 'a',
        name: 'كشري',
        status: 'open',
        deliveryTime: '15-25 دقيقة',
      ),
    );
    expect(find.text('15-25 د'), findsOneWidget);
    await show(StoreModel(id: 'b', name: 'صيدلية', status: 'closed'));
    expect(find.text('مغلق الآن'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
