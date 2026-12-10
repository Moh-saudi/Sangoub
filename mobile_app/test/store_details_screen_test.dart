import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/store_details_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

const _store = StoreModel(
  id: 'store-test',
  name: 'متجر المواد الغذائية والمستلزمات اليومية',
  type: 'سوبرماركت ومستلزمات البيت',
  status: 'busy',
  deliveryTime: 'من 15 دقيقة إلى 25 دقيقة للأدوار العليا',
  deliveryFee: 8.75,
  minOrder: 20.5,
  rating: 4.5,
  ratingCount: 27,
  locationInDistrict: 'شارع طويل في منطقة التوصيل داخل الحي',
);

class _StoreCatalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  bool get isLoading => false;

  @override
  StoreModel? getStoreById(String id) => id == _store.id ? _store : null;

  @override
  List<ProductModel> getProductsForStore(String id) => const [
    ProductModel(
      id: 'drink',
      name: 'عصير برتقال',
      description: 'مشروب برتقال طبيعي',
      price: 18.75,
      storeId: 'store-test',
      storeName: 'متجر المواد الغذائية والمستلزمات اليومية',
      category: ' مشروبات ',
    ),
    ProductModel(
      id: 'groceries',
      name: 'أرز أبيض',
      description: '',
      price: 24.5,
      storeId: 'store-test',
      storeName: 'متجر المواد الغذائية والمستلزمات اليومية',
      category: 'عام',
    ),
  ];
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('store profile, filtering and reset fit on a narrow display', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(320, 980);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    var returned = 0;
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _StoreCatalog(),
          ),
          ChangeNotifierProvider(create: (_) => CartProvider()),
          ChangeNotifierProvider(create: (_) => FavoritesProvider()),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (context, page) => Directionality(
            textDirection: TextDirection.rtl,
            child: MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(2)),
              child: page!,
            ),
          ),
          home: StoreDetailsScreen(
            storeId: 'store-test',
            embedded: true,
            onBack: () => returned++,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('متوقف مؤقتاً'), findsWidgets);
    expect(find.textContaining('هذا المتجر متوقف مؤقتاً'), findsOneWidget);
    expect(find.text('8.75 ج.م توصيل'), findsOneWidget);
    expect(find.text('الحد الأدنى: 20.5 ج.م'), findsOneWidget);
    expect(find.text('4.5 (27)'), findsOneWidget);
    await tester.tap(find.text('جميع المتاجر'));
    expect(returned, 1);

    final category = find.text('مشروبات');
    await tester.ensureVisible(category);
    await tester.tap(category);
    await tester.pumpAndSettle();
    expect(find.text('عصير برتقال'), findsOneWidget);
    expect(find.text('أرز أبيض'), findsNothing);

    await tester.enterText(find.byType(TextField), 'طبيعي');
    await tester.pumpAndSettle();
    expect(find.text('عصير برتقال'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'غير موجود');
    await tester.pumpAndSettle();
    final reset = find.text('عرض كل منتجات المتجر');
    await tester.ensureVisible(reset);
    await tester.tap(reset);
    await tester.pumpAndSettle();
    final search = tester.widget<TextField>(find.byType(TextField));
    expect(search.controller!.text, isEmpty);
    expect(find.text('الكل (2)'), findsOneWidget);
    expect(find.text('أرز أبيض'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
