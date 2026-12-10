import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/screens/volt/volt_hub_screen.dart';
import 'package:sangoub_customer_app/screens/volt/volt_shopping_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

/// Set with --dart-define=VOLT_SHOTS=true to write review screenshots.
const _shots = bool.fromEnvironment('VOLT_SHOTS');

class _Guest extends Fake with ChangeNotifier implements AuthProvider {
  @override
  String? get authenticatedUserId => null;
}

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  bool get isLoading => false;

  static const _stores = [
    StoreModel(
      id: 'market',
      name: 'ماركت الحي',
      status: 'open',
      deliveryTime: '30 دقيقة',
    ),
    StoreModel(id: 'closed', name: 'بقالة مغلقة', status: 'closed'),
  ];

  @override
  List<StoreModel> get stores => _stores;

  @override
  StoreModel? getStoreById(String storeId) =>
      _stores.where((store) => store.id == storeId).firstOrNull;

  @override
  List<ProductModel> get products => const [
    ProductModel(
      id: 'pasta',
      storeId: 'market',
      storeName: 'ماركت الحي',
      name: 'مكرونة ريجينا قلم 400 جم',
      description: '',
      price: 18.5,
      category: 'supermarket',
    ),
    ProductModel(
      id: 'pasta-closed',
      storeId: 'closed',
      storeName: 'بقالة مغلقة',
      name: 'مكرونة الملكة',
      description: '',
      price: 16,
      category: 'supermarket',
    ),
    ProductModel(
      id: 'sugar',
      storeId: 'market',
      storeName: 'ماركت الحي',
      name: 'سكر الأسرة 1 كيلو',
      description: '',
      price: 32,
      category: 'supermarket',
    ),
  ];
}

Widget _app(Widget home, CartProvider cart) => MultiProvider(
  providers: [
    ChangeNotifierProvider<AuthProvider>(create: (_) => _Guest()),
    ChangeNotifierProvider<CatalogProvider>(create: (_) => _Catalog()),
    ChangeNotifierProvider<CartProvider>.value(value: cart),
  ],
  child: MaterialApp(
    theme: AppTheme.lightTheme,
    locale: const Locale('ar'),
    builder: (context, child) =>
        Directionality(textDirection: TextDirection.rtl, child: child!),
    home: home,
  ),
);

Future<void> _shot(WidgetTester tester, String name) async {
  if (!_shots) return;
  await expectLater(
    find.byType(MaterialApp),
    matchesGoldenFile('volt_shots/$name.png'),
  );
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('hub offers the grouped order and the courier trip', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(_app(const VoltHubScreen(), CartProvider()));
    await tester.pumpAndSettle();

    expect(find.text('طلب مجمّع'), findsOneWidget);
    expect(find.text('اطلب مندوب سنجوب'), findsOneWidget);
    await _shot(tester, 'hub');

    await tester.tap(find.byKey(const ValueKey('volt-hub-shopping')));
    await tester.pumpAndSettle();
    expect(find.byType(VoltShoppingScreen), findsOneWidget);
  });

  testWidgets('a typed list matches products and selects one per line', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final cart = CartProvider();
    await tester.pumpWidget(_app(const VoltShoppingScreen(), cart));
    await tester.pumpAndSettle();
    await _shot(tester, 'shopping_empty');

    expect(find.byKey(const ValueKey('volt-shopping-mic')), findsOneWidget);
    await tester.enterText(
      find.byKey(const ValueKey('volt-shopping-input')),
      '2 × معكرونة\nسكر\nفول سوداني',
    );
    await tester.pump();
    expect(find.byKey(const ValueKey('volt-shopping-send')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('volt-shopping-send')));
    await tester.pumpAndSettle();

    expect(find.text('معكرونة'), findsOneWidget);
    expect(find.text('مكرونة ريجينا قلم 400 جم'), findsOneWidget);
    expect(find.textContaining('مالقيناش منتج مطابق'), findsOneWidget);

    final add = find.byKey(const ValueKey('volt-shopping-add'));
    expect(tester.widget<FilledButton>(add).onPressed, isNull);

    // A product from a closed store cannot be chosen.
    await tester.tap(find.text('مكرونة الملكة'));
    await tester.pump();
    expect(tester.widget<FilledButton>(add).onPressed, isNull);

    await tester.tap(find.text('مكرونة ريجينا قلم 400 جم'));
    await tester.tap(find.text('سكر الأسرة 1 كيلو'));
    await tester.pumpAndSettle();
    expect(tester.widget<FilledButton>(add).onPressed, isNotNull);
    expect(find.textContaining('أضف 2 أصناف إلى السلة'), findsOneWidget);
    await _shot(tester, 'shopping_review');

    // Tapping a line returns the whole list to editing.
    await tester.tap(find.text('سكر'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('volt-shopping-add')), findsNothing);
    final field = tester.widget<TextField>(
      find.byKey(const ValueKey('volt-shopping-input')),
    );
    expect(field.controller!.text, contains('فول سوداني'));
    expect(cart.itemCount, 0);
  });

  testWidgets('quantities outside 1 to 99 are refused', (tester) async {
    await tester.pumpWidget(_app(const VoltShoppingScreen(), CartProvider()));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('volt-shopping-input')),
      '120 × سكر',
    );
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('volt-shopping-send')));
    await tester.pump();
    expect(find.text('عدد العبوات لكل صنف من 1 إلى 99.'), findsOneWidget);
  });
}
