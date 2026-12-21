import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/product_details_screen.dart';
import 'package:sangoub_customer_app/widgets/app_image.dart';
import 'package:sangoub_customer_app/widgets/catalog_product_card.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

const _product = ProductModel(
  id: 'water',
  storeId: 'store',
  storeName: 'متجر سنجوب',
  name: 'مياه معدنية 600 مل',
  nameEn: 'Mineral water',
  description: 'مياه طبيعية',
  price: 5.25,
  originalPrice: 8,
  category: 'المشروبات',
  specifications: {'origin': 'مصر'},
  optionGroups: [
    ProductOptionGroup(
      id: 'temp',
      title: 'درجة الحرارة',
      required: true,
      options: [
        ProductOptionItem(name: 'عادية', price: 0),
        ProductOptionItem(name: 'باردة', price: 1.5),
      ],
    ),
  ],
);

class _Catalog extends CatalogProvider {
  _Catalog(this.status, {this.logoUrl, this.products = const [_product]});
  final String status;
  final String? logoUrl;

  @override
  Future<void> refresh() async {}

  @override
  StoreModel? getStoreById(String storeId) => switch (storeId) {
    'store' => StoreModel(
      id: storeId,
      name: 'متجر سنجوب',
      status: status,
      logoUrl: logoUrl,
    ),
    'no-logo' => StoreModel(id: storeId, name: 'متجر آخر', status: status),
    _ => null,
  };

  @override
  final List<ProductModel> products;
}

Future<CartProvider> _openProduct(
  WidgetTester tester,
  String status, {
  double scale = 1,
  List<ProductModel> products = const [_product],
}) async {
  final cart = CartProvider();
  final catalog = _Catalog(status, products: products);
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
        builder: (context, page) => Directionality(
          textDirection: TextDirection.rtl,
          child: MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: TextScaler.linear(scale)),
            child: page!,
          ),
        ),
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () => showProductDetailsModal(context, _product),
              child: const Text('فتح الصنف'),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('فتح الصنف'));
  await tester.pumpAndSettle();
  return cart;
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets(
    'narrow product cards align long titles and keep independent favorite targets',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 720));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final catalog = _Catalog('open', logoUrl: 'assets/images/app_icon.png');
      final cart = CartProvider();
      final favorites = FavoritesProvider();
      addTearDown(catalog.dispose);
      addTearDown(cart.dispose);
      addTearDown(favorites.dispose);
      const long = ProductModel(
        id: 'long',
        storeId: 'store',
        storeName: 'متجر سنجوب',
        name:
            'زيت زيتون بكر ممتاز معصور على البارد للسلطات والطهي عبوة عائلية كبيرة',
        description: '',
        price: 28,
        originalPrice: 35,
        category: 'الأغذية',
      );
      const short = ProductModel(
        id: 'short',
        storeId: 'no-logo',
        storeName: 'متجر آخر',
        name: 'زيت زيتون',
        description: '',
        price: 30,
        category: 'الأغذية',
      );
      var opened = false;
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider<CatalogProvider>.value(value: catalog),
            ChangeNotifierProvider<CartProvider>.value(value: cart),
            ChangeNotifierProvider<FavoritesProvider>.value(value: favorites),
          ],
          child: MaterialApp(
            builder: (context, child) =>
                AppTheme.compactTypography(context, child!),
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: Scaffold(
                body: Builder(
                  builder: (context) => GridView(
                    gridDelegate: CatalogProductCard.gridDelegate(context),
                    children: [
                      for (final product in [long, short])
                        CatalogProductCard(
                          product: product,
                          onOpen: () => opened = true,
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byTooltip('متجر سنجوب'), findsOneWidget);
      expect(find.byTooltip('متجر آخر'), findsNothing);
      expect(find.text('متجر سنجوب'), findsNothing);
      expect(find.text('متجر آخر'), findsNothing);
      final title = tester.widget<Text>(find.text(long.name));
      expect(title.maxLines, 2);
      expect(title.overflow, TextOverflow.ellipsis);
      expect(
        tester.getTopLeft(find.text('28 ج.م')).dy,
        closeTo(tester.getTopLeft(find.text('30 ج.م')).dy, 1),
      );
      expect(
        tester.getCenter(find.text('28 ج.م')).dy,
        closeTo(tester.getCenter(find.byTooltip('أضف إلى السلة').first).dy, 1),
      );

      final favorite = find.byTooltip('إضافة للمفضلة').first;
      expect(tester.getSize(favorite), const Size(48, 48));
      await tester.tap(favorite);
      await tester.pumpAndSettle();
      expect(favorites.isFavorite(long.id), isTrue);
      expect(opened, isFalse);
      expect(tester.takeException(), isNull);

      final platform = tester.platformDispatcher;
      addTearDown(platform.clearTextScaleFactorTestValue);
      platform.textScaleFactorTestValue = 2;
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      await tester.binding.setSurfaceSize(const Size(720, 320));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    },
  );

  test('catalog copy keeps product names and public specifications', () {
    final product = ProductModel.fromMap({
      'id': 'water',
      'name': 'مياه معدنية',
      'name_en': 'Mineral water',
      'specifications': {'origin': 'مصر', 'sku': 'internal', 'barcode': '123'},
    }).withStoreName('متجر سنجوب');
    expect(product.nameEn, 'Mineral water');
    expect(product.specifications, {'origin': 'مصر'});
  });

  testWidgets(
    'product sheet shows the recorded price and sends selected choices and notes',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 760));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final cart = await _openProduct(tester, 'open');
      expect(find.text('تفاصيل المنتج'), findsOneWidget);
      expect(find.text('بلد المنشأ'), findsOneWidget);
      expect(find.text('الوزن / الحجم الصافي'), findsOneWidget);
      expect(find.text('8 ج.م'), findsOneWidget);
      expect(find.text('متجر سنجوب'), findsOneWidget);
      expect(find.text('العلامة التجارية'), findsNothing);

      final choice = find.widgetWithText(ChoiceChip, 'باردة (+1.5 ج.م)');
      await tester.ensureVisible(choice);
      await tester.tap(choice);
      await tester.pumpAndSettle();
      expect(find.text('إجباري · تم اختيار: باردة'), findsOneWidget);
      expect(find.text('6.75 ج.م'), findsOneWidget);

      expect(find.byType(TextField), findsNothing);
      final addNote = find.text('إضافة ملاحظة');
      await tester.ensureVisible(addNote);
      await tester.tap(addNote);
      await tester.pumpAndSettle();
      expect(find.text('ملاحظة للطلب'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'مع الطلب');
      await tester.tap(find.byTooltip('زيادة الكمية'));
      await tester.pumpAndSettle();
      expect(find.text('13.5 ج.م'), findsOneWidget);
      expect(
        tester.getCenter(find.text('13.5 ج.م')).dx,
        lessThan(tester.getCenter(find.text('أضف للسلة')).dx),
      );
      await tester.tap(find.text('أضف للسلة'));
      await tester.pumpAndSettle();
      final item = cart.items.values.single;
      expect(item.quantity, 2);
      expect(item.selectedOptions, {'درجة الحرارة': 'باردة'});
      expect(item.notes, 'مع الطلب');
      expect(cart.subtotal, 13.5);
      expect(find.byType(SnackBar), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('paused stores show their state and cannot add products', (
    tester,
  ) async {
    final cart = await _openProduct(tester, 'temporarily_closed');
    expect(find.text('المتجر مشغول الآن'), findsOneWidget);
    expect(find.text('أضف للسلة'), findsNothing);
    expect(find.byType(FilledButton), findsNothing);
    final save = find.widgetWithText(OutlinedButton, 'احفظه');
    expect(save, findsOneWidget);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(find.widgetWithText(OutlinedButton, 'محفوظ'), findsOneWidget);
    expect(cart.itemCount, 0);
    expect(find.byType(TextField), findsNothing);
    expect(find.text('إضافة ملاحظة'), findsNothing);
    expect(find.byTooltip('زيادة الكمية'), findsNothing);
  });

  testWidgets('related cards fit enlarged text and keep close in view', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(320, 650));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    const related = ProductModel(
      id: 'related',
      storeId: 'store',
      storeName: 'متجر سنجوب',
      brand: 'ماركة مسجّلة',
      name: 'مشروب قهوة مثلجة بالكراميل مع الحليب عبوة عائلية كبيرة',
      category: 'المشروبات',
      description: '',
      price: 12345.75,
      imageUrl: 'assets/images/app_icon.png',
    );
    await _openProduct(tester, 'open', scale: 2, products: [_product, related]);
    final close = find.byTooltip('إغلاق تفاصيل الصنف');
    final initialClose = tester.getCenter(close);
    final relatedName = find.text(related.name);
    await tester.ensureVisible(relatedName);
    await tester.pumpAndSettle();
    final add = find.byTooltip('إضافة ${related.name} للسلة');
    expect(add, findsOneWidget);
    expect(tester.getSize(add), const Size.square(48));
    expect(tester.getCenter(close), initialClose);
    final cardImage = find.byWidgetPredicate(
      (widget) =>
          widget is AppImage &&
          widget.urlOrPath == related.effectiveImageUrl &&
          widget.fit == BoxFit.cover &&
          widget.borderRadius == BorderRadius.circular(12),
    );
    expect(cardImage, findsOneWidget);
    expect(tester.getSize(cardImage).width, 125);
    expect(tester.takeException(), isNull);

    await tester.tap(relatedName);
    await tester.pumpAndSettle();
    expect(find.text('ماركة مسجّلة'), findsOneWidget);
    final mainImage = find.byWidgetPredicate(
      (widget) =>
          widget is AppImage &&
          widget.urlOrPath == related.effectiveImageUrl &&
          widget.fit == BoxFit.contain &&
          widget.borderRadius == BorderRadius.circular(16),
    );
    expect(mainImage, findsOneWidget);
    expect(tester.getSize(mainImage).width, 270);
    await tester.tap(close);
    await tester.pumpAndSettle();
    expect(find.text('فتح الصنف'), findsOneWidget);
  });

  testWidgets(
    'product purchase controls fit with large text on a narrow phone',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 680));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await _openProduct(tester, 'open', scale: 2);
      await tester.tap(find.byTooltip('زيادة الكمية'));
      await tester.pumpAndSettle();
      expect(find.text('أضف للسلة'), findsOneWidget);
      expect(find.text('10.5 ج.م'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'closed stores explain themselves and open stores show delivery time',
    (tester) async {
      await _openProduct(tester, 'closed');
      expect(find.text('المتجر مغلق الآن'), findsOneWidget);
      expect(find.text('مغلق الآن'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('the sheet suggests more products from the same store', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(360, 760));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    const snack = ProductModel(
      id: 'snack',
      storeId: 'store',
      storeName: 'متجر سنجوب',
      name: 'شيبسي بالملح',
      category: 'التسالي',
      description: '',
      price: 10,
    );
    const elsewhere = ProductModel(
      id: 'elsewhere',
      storeId: 'no-logo',
      storeName: 'متجر آخر',
      name: 'بسكويت',
      category: 'التسالي',
      description: '',
      price: 7,
    );
    await _openProduct(tester, 'open', products: [_product, snack, elsewhere]);
    final rail = find.text('المزيد من متجر سنجوب');
    await tester.ensureVisible(rail);
    await tester.pumpAndSettle();
    expect(rail, findsOneWidget);
    expect(find.text('شيبسي بالملح'), findsOneWidget);
    expect(find.text('بسكويت'), findsNothing);
    expect(find.text('مفتوح الآن'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
