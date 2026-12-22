import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/category_products_screen.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

class _Guest extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;
  @override
  UserModel? get currentUser => null;
}

class _Config extends AppConfigProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<String> get orderedHomeSectionTypes => ['products'];
}

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get stores => [
    StoreModel(id: 'store', name: 'متجر', status: 'open'),
  ];

  @override
  List<ProductModel> get products => const [
    ProductModel(
      id: 'apple',
      storeId: 'store',
      storeName: 'متجر',
      name: 'تفاح أحمر',
      description: '',
      price: 10,
      category: 'الخضروات والفواكه',
    ),
    ProductModel(
      id: 'milk',
      storeId: 'store',
      storeName: 'متجر',
      name: 'حليب كامل الدسم',
      description: '',
      price: 20,
      category: 'الألبان والبيض',
    ),
  ];
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('a home category opens on its own page with only its items', (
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
          ChangeNotifierProvider<AuthProvider>(create: (_) => _Guest()),
          Provider(create: (_) => CustomerShellController()),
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
    expect(find.text('حليب كامل الدسم'), findsOneWidget);

    await tester.tap(find.text('الخضروات والفواكه').first);
    await tester.pumpAndSettle();

    expect(find.byType(CategoryProductsScreen), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(CategoryProductsScreen),
        matching: find.text('تفاح أحمر'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: find.byType(CategoryProductsScreen),
        matching: find.text('حليب كامل الدسم'),
      ),
      findsNothing,
    );
    expect(tester.takeException(), isNull);
  });
}
