import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/widgets/confirm_delivery_address_sheet.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);

  test('a detected location shows its place name until it is confirmed', () {
    SharedPreferences.setMockInitialValues({});
    final cart = CartProvider();
    addTearDown(cart.dispose);
    expect(cart.deliveryHeaderLabel, isEmpty);

    cart.setDetectedLocation(
      placeName: 'الحي الحكومي',
      address: 'شارع الوزارات، الحي الحكومي',
      latitude: 30.0175,
      longitude: 31.7375,
    );
    expect(cart.deliveryHeaderLabel, 'شارع الوزارات، الحي الحكومي');
    expect(cart.deliveryLocationConfirmed, isFalse);
    expect(cart.selectedLatitude, 30.0175);

    cart.setDeliveryLocation(
      address: 'شارع الوزارات، الحي الحكومي',
      details: 'الدور 3',
      latitude: 30.0175,
      longitude: 31.7375,
      placeName: 'العمل - الحي الحكومي',
    );
    expect(cart.deliveryLocationConfirmed, isTrue);
    expect(
      cart.deliveryHeaderLabel,
      'العمل - الحي الحكومي - شارع الوزارات، الحي الحكومي',
    );
  });

  testWidgets('the confirm sheet returns the type and the details', (
    tester,
  ) async {
    ConfirmDeliveryAddressResult? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () async =>
                  result = await showConfirmDeliveryAddressSheet(
                    context,
                    placeName: 'الحي الحكومي',
                    address: 'شارع الوزارات',
                  ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('الحي الحكومي'), findsOneWidget);

    await tester.tap(find.text('العمل'));
    await tester.enterText(find.byType(TextField).at(0), 'مبنى 5 الدور 2');
    await tester.enterText(find.byType(TextField).at(1), 'أمام البنك');
    await tester.enterText(find.byType(TextField).at(2), 'اتصل عند الوصول');
    await tester.tap(find.byKey(const ValueKey('confirm-address-save')));
    await tester.pumpAndSettle();

    expect(result?.changeOnMap, isFalse);
    expect(result?.address?.title, 'العمل');
    expect(result?.address?.building, 'مبنى 5 الدور 2');
    expect(result?.address?.landmark, 'أمام البنك');
    expect(result?.address?.notes, 'اتصل عند الوصول');
  });
}
