import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:sangoub_customer_app/widgets/catalog_product_card.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

class _Config extends AppConfigProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<String> get orderedHomeSectionTypes => ['products'];
}

final _items = [
  for (var i = 0; i < 60; i++)
    ProductModel(
      id: 'item-$i',
      storeId: 'store',
      storeName: 'متجر',
      name: 'صنف $i',
      description: '',
      price: 10,
      category: 'test',
    ),
];

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get stores => [
    StoreModel(id: 'store', name: 'متجر', status: 'open'),
  ];

  @override
  List<ProductModel> get products => _items;

  @override
  List<ProductModel> get filteredProducts => _items;
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('the home grid starts with one page and grows on scroll', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AppConfigProvider>(create: (_) => _Config()),
          ChangeNotifierProvider<CatalogProvider>(create: (_) => _Catalog()),
          ChangeNotifierProvider(create: (_) => CartProvider()),
          ChangeNotifierProvider(create: (_) => FavoritesProvider()),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (_, child) =>
              Directionality(textDirection: TextDirection.rtl, child: child!),
          home: Scaffold(
            body: StorefrontHomeTab(
              isVisible: false,
              onOpenStore: (_) {},
              onSeeStores: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 300));
    int shown() {
      final grid = tester.widget<SliverGrid>(
        find
            .ancestor(
              of: find.byType(CatalogProductCard).first,
              matching: find.byType(SliverGrid),
            )
            .first,
      );
      return (grid.delegate as SliverChildBuilderDelegate).childCount!;
    }

    expect(shown(), 24);

    await tester.scrollUntilVisible(
      find.text('صنف 23'),
      400,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pump(const Duration(milliseconds: 300));
    expect(shown(), greaterThan(24));
    expect(find.byType(CatalogProductCard), findsWidgets);
    expect(tester.takeException(), isNull);
  });

  testWidgets('an empty filter result is centred on the screen', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AppConfigProvider>(create: (_) => _Config()),
          ChangeNotifierProvider<CatalogProvider>(create: (_) => _Catalog()),
          ChangeNotifierProvider(create: (_) => CartProvider()),
          ChangeNotifierProvider(create: (_) => FavoritesProvider()),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (_, child) =>
              Directionality(textDirection: TextDirection.rtl, child: child!),
          home: Scaffold(
            body: StorefrontHomeTab(
              isVisible: false,
              onOpenStore: (_) {},
              onSeeStores: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('الأكثر طلباً'));
    await tester.pump(const Duration(milliseconds: 300));

    const centre = 180.0;
    final message = find.text('لا توجد أصناف مطابقة للتصفية');
    expect(message, findsOneWidget);
    expect(tester.getCenter(message).dx, closeTo(centre, 1));
    expect(tester.getCenter(find.text('مسح التصفية')).dx, closeTo(centre, 1));
    expect(tester.takeException(), isNull);
  });
}
