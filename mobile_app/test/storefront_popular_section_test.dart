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
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

const _sectionTitle = 'الأصناف الأكثر طلبًا في منطقتك هذا الأسبوع';
const _productName = 'صنف طويل الاسم لاختبار بطاقة الأصناف الأكثر طلبًا';

class _PopularConfig extends AppConfigProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<String> get orderedHomeSectionTypes => ['offers'];

  @override
  String getDynamicPopularTitle({String? userAddressTitle}) => _sectionTitle;
}

class _PopularCatalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get stores => [
    StoreModel(id: 'test-store', name: 'متجر الاختبار', status: 'open'),
  ];

  @override
  List<ProductModel> get products => const [
    ProductModel(
      id: 'popular-test-item',
      storeId: 'test-store',
      storeName: 'متجر الاختبار',
      name: _productName,
      description: '',
      price: 65.25,
      originalPrice: 75.5,
      category: 'test',
      isPopular: true,
    ),
  ];
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('popular cards and section heading fit with enlarged text', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AppConfigProvider>(
            create: (_) => _PopularConfig(),
          ),
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _PopularCatalog(),
          ),
          ChangeNotifierProvider(create: (_) => CartProvider()),
          ChangeNotifierProvider(create: (_) => FavoritesProvider()),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (context, child) => Directionality(
            textDirection: TextDirection.rtl,
            child: MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(2)),
              child: child!,
            ),
          ),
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
    await tester.pumpAndSettle();
    final heading = find.text(_sectionTitle);
    expect(heading, findsOneWidget);
    final section = find
        .ancestor(of: heading, matching: find.byType(Column))
        .first;
    for (final value in [_productName, '65.25 ج.م', '75.5 ج.م']) {
      expect(
        find.descendant(of: section, matching: find.text(value)),
        findsOneWidget,
      );
    }
    expect(tester.takeException(), isNull);
  });
}
