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

/// "ساندوتش فول" as the web variants editor saves it in products.options.
final _fulSandwich = ProductModel.fromMap({
  'id': 'ful-1',
  'store_id': 'store-1',
  'name': 'ساندوتش فول',
  'price': 12,
  'category': 'فطور',
  'primary_option_type': 'bread',
  'addon_group_codes': ['إضافات الفول والفلافل'],
  'options': [
    {
      'id': 'grp-addons',
      'title': 'إضافات الفول والفلافل',
      'groupType': 'custom',
      'selectionType': 'multiple',
      'type': 'checkbox',
      'required': false,
      'sortOrder': 2,
      'isAddonGroup': true,
      'addonGroupCode': 'إضافات الفول والفلافل',
      'allowedCategories': ['فطور'],
      'options': [
        {
          'id': 'ai-egg',
          'name': 'بيضة مسلوقة',
          'price': 10,
          'priceValue': 10,
          'pricingMode': 'delta',
          'sortOrder': 1,
        },
        {
          'id': 'ai-tahini',
          'name': 'طحينة إضافية',
          'price': 5,
          'priceValue': 5,
          'pricingMode': 'delta',
          'sortOrder': 2,
        },
        {
          'id': 'ai-cheese',
          'name': 'جبنة رومي',
          'price': 10,
          'priceValue': 10,
          'pricingMode': 'delta',
          'isAvailable': false,
          'sortOrder': 3,
        },
      ],
    },
    {
      'id': 'grp-bread',
      'title': 'نوع الخبز',
      'groupType': 'bread',
      'selectionType': 'single',
      'type': 'radio',
      'required': true,
      'sortOrder': 1,
      'options': [
        {
          'id': 'opt-bld',
          'name': 'بلدي',
          'price': 0,
          'priceValue': 12,
          'pricingMode': 'override',
          'skuSuffix': 'BLD',
          'sortOrder': 0,
        },
        {
          'id': 'opt-shm',
          'name': 'شامي',
          'price': 2,
          'priceValue': 14,
          'pricingMode': 'override',
          'skuSuffix': 'SHM',
          'isDefault': true,
          'sortOrder': 1,
        },
      ],
    },
  ],
});

ProductOptionGroup _group(String title) =>
    _fulSandwich.optionGroups.firstWhere((group) => group.title == title);

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  StoreModel? getStoreById(String storeId) => storeId == 'store-1'
      ? const StoreModel(id: 'store-1', name: 'فول الحلمية', status: 'open')
      : null;

  @override
  List<ProductModel> get products => [_fulSandwich];
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => SharedPreferences.setMockInitialValues({}));

  group('variant model', () {
    test('reads every new field and orders groups and options', () {
      expect(_fulSandwich.primaryOptionType, 'bread');
      expect(_fulSandwich.addonGroupCodes, ['إضافات الفول والفلافل']);
      expect(_fulSandwich.optionGroups.map((g) => g.title), [
        'نوع الخبز',
        'إضافات الفول والفلافل',
      ]);
      final bread = _group('نوع الخبز');
      expect(bread.groupType, 'bread');
      expect(bread.selectionType, 'single');
      expect(isPrimaryOptionGroup(bread), isTrue);
      expect(isMultiSelectGroup(bread), isFalse);
      final shami = bread.options[1];
      expect(shami.priceValue, 14);
      expect(shami.pricingMode, 'override');
      expect(shami.skuSuffix, 'SHM');
      expect(shami.isDefault, isTrue);
      expect(getOptionPriceValue(shami), 14);
      expect(getOptionPricingMode(shami, bread), 'override');

      final addons = _group('إضافات الفول والفلافل');
      expect(addons.isAddonGroup, isTrue);
      expect(addons.addonGroupCode, 'إضافات الفول والفلافل');
      expect(addons.allowedCategories, ['فطور']);
      expect(isMultiSelectGroup(addons), isTrue);
      expect(isPrimaryOptionGroup(addons), isFalse);
      expect(
        addons.availableOptions.map((o) => o.name),
        ['بيضة مسلوقة', 'طحينة إضافية'],
        reason: 'unavailable options are hidden',
      );
    });

    test('ful + shami (override 14) + boiled egg (+10) = 24, delta 12', () {
      final price = calculateVariantPrice(12, _fulSandwich.optionGroups, {
        'نوع الخبز': 'شامي',
        'إضافات الفول والفلافل': 'بيضة مسلوقة',
      });
      expect(price.effectiveBase, 14);
      expect(price.addonsTotal, 10);
      expect(price.unitPrice, 24);
      expect(price.extraPriceDelta, 12);
    });

    test('several add-ons add up; unavailable ones are ignored', () {
      final price = calculateVariantPrice(12, _fulSandwich.optionGroups, {
        'نوع الخبز': 'بلدي',
        'إضافات الفول والفلافل': 'بيضة مسلوقة + طحينة إضافية + جبنة رومي',
      });
      expect(price.unitPrice, 12 + 10 + 5);
      expect(price.extraPriceDelta, 15);
    });

    test('a delta primary option adds to the base price', () {
      final group = ProductOptionGroup.fromMap({
        'title': 'الحجم',
        'groupType': 'size',
        'options': [
          {
            'name': 'كبير',
            'price': 15,
            'priceValue': 15,
            'pricingMode': 'delta',
          },
        ],
      });
      final price = calculateVariantPrice(40, [group], {'الحجم': 'كبير'});
      expect(price.unitPrice, 55);
      expect(price.extraPriceDelta, 15);
    });

    test('legacy {name, price} products keep working', () {
      final legacy = ProductModel.fromMap({
        'id': 'koshary',
        'store_id': 'store-1',
        'name': 'كشري وسط',
        'price': 40,
        'options': [
          {
            'id': 'grp-1',
            'title': 'إضافات',
            'multiple': true,
            'required': false,
            'options': [
              {'name': 'حمص', 'price': 10},
              {'name': 'شطة زيت', 'price': 5},
            ],
          },
        ],
      });
      expect(legacy.primaryOptionType, isNull);
      expect(legacy.addonGroupCodes, isEmpty);
      final group = legacy.optionGroups.single;
      expect(group.multiple, isTrue);
      expect(group.isPrimary, isFalse);
      final option = group.options.first;
      expect(option.pricingMode, isNull);
      expect(option.isAvailable, isTrue);
      expect(getOptionPricingMode(option, group), 'delta');
      expect(initialVariantSelection(legacy.optionGroups), isEmpty);
      expect(validateVariantSelection(legacy.optionGroups, {}), isNull);
      final price = calculateVariantPrice(40, legacy.optionGroups, {
        'إضافات': 'حمص + شطة زيت',
      });
      expect(price.unitPrice, 55);
      expect(price.extraPriceDelta, group.extraPriceFor('حمص + شطة زيت'));
    });

    test('the main option is mandatory and add-ons are multi-select', () {
      expect(initialVariantSelection(_fulSandwich.optionGroups), {
        'نوع الخبز': 'شامي',
      });
      expect(
        validateVariantSelection(_fulSandwich.optionGroups, {}),
        'اختر نوع الخبز أولًا.',
      );
      final addons = _group('إضافات الفول والفلافل');
      var value = addons.toggleValue(null, 'بيضة مسلوقة');
      value = addons.toggleValue(value, 'طحينة إضافية');
      expect(addons.parseSelected(value), ['بيضة مسلوقة', 'طحينة إضافية']);
      expect(
        validateVariantSelection(_fulSandwich.optionGroups, {
          'نوع الخبز': 'بلدي',
          'إضافات الفول والفلافل': value!,
        }),
        isNull,
      );
      final bread = _group('نوع الخبز');
      expect(
        bread.toggleValue('شامي', 'شامي'),
        'شامي',
        reason: 'tapping the chosen bread keeps it selected',
      );
      expect(bread.toggleValue('شامي', 'بلدي'), 'بلدي');
    });

    test('option labels show a full price or an addition', () {
      String money(double v) => '${v.toStringAsFixed(0)} ج.م';
      final bread = _group('نوع الخبز');
      final addons = _group('إضافات الفول والفلافل');
      expect(optionPriceLabel(bread.options[1], bread, money), '(14 ج.م)');
      expect(
        optionPriceLabel(addons.options.first, addons, money),
        '(+10 ج.م)',
      );
      expect(
        describeSelectedOptions({
          'نوع الخبز': 'شامي',
          'إضافات الفول والفلافل': 'بيضة مسلوقة + طحينة إضافية',
        }),
        'نوع الخبز: شامي · إضافات الفول والفلافل: بيضة مسلوقة، طحينة إضافية',
      );
    });
  });

  group('cart', () {
    test(
      'passes the variant delta and keeps combinations on separate lines',
      () {
        final cart = CartProvider();
        addTearDown(cart.dispose);
        cart.addProduct(
          _fulSandwich,
          options: {
            'نوع الخبز': 'شامي',
            'إضافات الفول والفلافل': 'بيضة مسلوقة',
          },
        );
        cart.addProduct(_fulSandwich, options: {'نوع الخبز': 'بلدي'});
        cart.addProduct(
          _fulSandwich,
          options: {
            'نوع الخبز': 'شامي',
            'إضافات الفول والفلافل': 'بيضة مسلوقة',
          },
        );

        expect(cart.items, hasLength(2));
        final shami = cart.items.values.firstWhere(
          (item) => item.selectedOptions['نوع الخبز'] == 'شامي',
        );
        expect(shami.quantity, 2);
        expect(shami.price, 12);
        expect(shami.extraPrice, 12);
        expect(cart.subtotal, 24 * 2 + 12);
      },
    );
  });

  testWidgets('details screen: bread required, add-ons optional, live total', (
    tester,
  ) async {
    final cart = CartProvider();
    final catalog = _Catalog();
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
                onPressed: () => showProductDetailsModal(context, _fulSandwich),
                child: const Text('فتح'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('فتح'));
    await tester.pumpAndSettle();

    expect(find.text('إجباري · تم اختيار: شامي'), findsOneWidget);
    expect(find.text('اختياري · يمكنك اختيار أكثر من إضافة'), findsOneWidget);
    expect(find.widgetWithText(ChoiceChip, 'شامي (14 ج.م)'), findsOneWidget);
    expect(find.text('جبنة رومي (+10 ج.م)'), findsNothing);
    expect(find.text('14 ج.م'), findsOneWidget);

    final egg = find.widgetWithText(FilterChip, 'بيضة مسلوقة (+10 ج.م)');
    await tester.ensureVisible(egg);
    await tester.tap(egg);
    await tester.pumpAndSettle();
    expect(find.text('اختياري · تم اختيار 1'), findsOneWidget);
    expect(find.text('24 ج.م'), findsOneWidget);
  });
}
