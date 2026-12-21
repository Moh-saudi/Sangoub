import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/product_details_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

const _kosharyProduct = ProductModel(
  id: 'koshary-1',
  storeId: 'store-1',
  storeName: 'كشري أبو طارق',
  name: 'طبق كشري وسط',
  description: 'كشري مصري أصلي',
  price: 40,
  category: 'كشري',
  optionGroups: [
    ProductOptionGroup(
      id: 'size',
      title: 'الحجم',
      required: true,
      multiple: false,
      options: [
        ProductOptionItem(name: 'وسط', price: 0),
        ProductOptionItem(name: 'كبير', price: 15),
      ],
    ),
    ProductOptionGroup(
      id: 'extras',
      title: 'إضافات الكشري',
      required: false,
      multiple: true,
      options: [
        ProductOptionItem(name: 'عدس إضافي', price: 5),
        ProductOptionItem(name: 'حمص إضافي', price: 7),
        ProductOptionItem(name: 'تقلية إضافي', price: 4),
      ],
    ),
  ],
);

class _KosharyCatalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  StoreModel? getStoreById(String storeId) => storeId == 'store-1'
      ? const StoreModel(id: 'store-1', name: 'كشري أبو طارق', status: 'open')
      : null;

  @override
  List<ProductModel> get products => const [_kosharyProduct];
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test(
    'ProductOptionGroup toggles and sums multi-select extras canonically',
    () {
      final group = ProductOptionGroup.fromMap({
        'id': 'extras',
        'title': 'إضافات الكشري',
        'required': false,
        'multiple': true,
        'options': [
          {'name': 'عدس إضافي', 'price': 5},
          {'name': 'حمص إضافي', 'price': 7},
          {'name': 'تقلية إضافي', 'price': 4},
        ],
      });

      expect(group.multiple, isTrue);
      String? value;
      value = group.toggleValue(value, 'حمص إضافي');
      expect(value, 'حمص إضافي');
      value = group.toggleValue(value, 'عدس إضافي');
      expect(value, 'عدس إضافي + حمص إضافي');
      expect(group.extraPriceFor(value), 12);
      expect(group.isSelected(value, 'عدس إضافي'), isTrue);
      expect(group.isSelected(value, 'حمص إضافي'), isTrue);
      expect(group.isSelected(value, 'تقلية إضافي'), isFalse);

      value = group.toggleValue(value, 'عدس إضافي');
      expect(value, 'حمص إضافي');
      expect(group.extraPriceFor(value), 7);

      final cart = CartProvider();
      cart.addProduct(
        _kosharyProduct,
        options: {'الحجم': 'كبير', 'إضافات الكشري': 'عدس إضافي + حمص إضافي'},
      );
      expect(cart.subtotal, 40 + 15 + 5 + 7);
      cart.dispose();
    },
  );

  testWidgets(
    'ProductDetailsScreen lets customer pick multiple extras and updates total',
    (tester) async {
      final cart = CartProvider();
      final catalog = _KosharyCatalog();
      addTearDown(cart.dispose);
      addTearDown(catalog.dispose);

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider<CartProvider>.value(value: cart),
            ChangeNotifierProvider<CatalogProvider>.value(value: catalog),
            ChangeNotifierProvider(create: (_) => FavoritesProvider()),
          ],
          child: MaterialApp(
            builder: (_, page) =>
                Directionality(textDirection: TextDirection.rtl, child: page!),
            home: Scaffold(
              body: Builder(
                builder: (context) => TextButton(
                  onPressed: () =>
                      showProductDetailsModal(context, _kosharyProduct),
                  child: const Text('فتح'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('فتح'));
      await tester.pumpAndSettle();

      expect(find.text('إجباري · تم اختيار: وسط'), findsOneWidget);
      expect(find.text('اختياري · يمكنك اختيار أكثر من إضافة'), findsOneWidget);

      final lentils = find.widgetWithText(FilterChip, 'عدس إضافي (+5 ج.م)');
      final chickpeas = find.widgetWithText(FilterChip, 'حمص إضافي (+7 ج.م)');
      await tester.ensureVisible(lentils);
      await tester.tap(lentils);
      await tester.pumpAndSettle();
      await tester.ensureVisible(chickpeas);
      await tester.tap(chickpeas);
      await tester.pumpAndSettle();

      expect(find.text('اختياري · تم اختيار 2'), findsOneWidget);
      expect(find.text('52 ج.م'), findsOneWidget);
    },
  );
}
