import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/offers_screen.dart';
import 'package:sangoub_customer_app/screens/client/store_details_screen.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:sangoub_customer_app/widgets/catalog_product_card.dart';
import 'package:sangoub_customer_app/widgets/customer_offers_entry.dart';
import 'package:sangoub_customer_app/widgets/storefront_app_bar.dart';
import 'bundled_fonts.dart';

class _Guest extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  @override
  UserModel? get currentUser => null;
}

class _Catalog extends CatalogProvider {
  _Catalog(
    this.status, {
    this.failed = false,
    this.includeOtherStore = false,
    this.empty = false,
  });
  final String status;
  final bool failed;
  final bool empty;
  final bool includeOtherStore;
  int refreshes = 0;

  @override
  Future<void> refresh() async {
    refreshes++;
  }

  @override
  String? get errorMessage => failed ? 'تعذر تحميل الكتالوج' : null;

  @override
  bool get isLoading => false;
  @override
  List<StoreModel> get stores => [
    StoreModel(
      id: 'unit-store',
      name: 'متجر اختبار معزول',
      status: status,
      logoUrl: 'assets/images/google_logo.png',
    ),
    if (includeOtherStore)
      const StoreModel(id: 'other-store', name: 'متجر ثانٍ', status: 'open'),
  ];
  @override
  List<ProductModel> get products => [
    if (!empty)
      const ProductModel(
        id: 'unit-offer',
        storeId: 'unit-store',
        storeName: 'متجر اختبار معزول',
        name: 'صنف طويل الاسم لاختبار التفاف النص داخل بطاقة العرض',
        description: '',
        price: 65.25,
        originalPrice: 75.5,
        category: 'unit',
      ),
    if (includeOtherStore)
      const ProductModel(
        id: 'other-offer',
        storeId: 'other-store',
        storeName: 'متجر ثانٍ',
        name: 'عرض متجر ثانٍ',
        description: '',
        price: 9,
        originalPrice: 15,
        category: 'unit',
      ),
  ];

  @override
  StoreModel? getStoreById(String id) =>
      stores.where((store) => store.id == id).firstOrNull;

  @override
  List<ProductModel> getProductsForStore(String id) =>
      products.where((product) => product.storeId == id).toList();
}

class _OffersConfig extends AppConfigProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<String> get orderedHomeSectionTypes => ['slider', 'offers'];

  @override
  bool isSectionEnabled(String type) => type != 'offers';

  @override
  List<Map<String, dynamic>> get offersBanners => const [
    {'title': 'حملة التخفيضات', 'targetType': 'offers'},
  ];
}

void main() {
  setUpAll(loadBundledTestFonts);
  Widget page(
    String status, {
    double scale = 1,
    String? initialStoreId,
    _Catalog? catalog,
    Widget? initialPage,
    ValueChanged<int>? onSelectTab,
  }) => MultiProvider(
    providers: [
      if (catalog != null)
        ChangeNotifierProvider<CatalogProvider>.value(value: catalog)
      else
        ChangeNotifierProvider<CatalogProvider>(
          create: (_) => _Catalog(status),
        ),
      ChangeNotifierProvider(create: (_) => CartProvider()),
      ChangeNotifierProvider<AuthProvider>(create: (_) => _Guest()),
      Provider(
        create: (_) => CustomerShellController()
          ..attach(
            Object(),
            select: onSelectTab ?? (_) {},
            delivery: () async {},
          ),
      ),
      ChangeNotifierProvider<AppConfigProvider>(create: (_) => _OffersConfig()),
      ChangeNotifierProvider(create: (_) => FavoritesProvider()),
    ],
    child: MaterialApp(
      theme: AppTheme.lightTheme,
      builder: (context, child) => Directionality(
        textDirection: TextDirection.rtl,
        child: MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(scale)),
          child: child!,
        ),
      ),
      home: initialPage ?? OffersScreen(initialStoreId: initialStoreId),
    ),
  );
  testWidgets(
    'long discount cards fit narrow phones and enlarged text without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(320, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      for (final scale in [1.0, 2.0]) {
        await tester.pumpWidget(page('open', scale: scale));
        await tester.pumpAndSettle();
        expect(find.byType(CatalogProductCard), findsOneWidget);
        expect(find.byTooltip('أضف إلى السلة'), findsOneWidget);
        expect(find.text('خصم 14٪'), findsOneWidget);
        expect(find.text('65.25 ج.م'), findsOneWidget);
        expect(find.text('75.5 ج.م'), findsOneWidget);
        expect(tester.takeException(), isNull);
      }
    },
  );
  testWidgets(
    'offers of a closed store are listed but cannot be added to the cart',
    (tester) async {
      await tester.pumpWidget(page('closed'));
      await tester.pumpAndSettle();
      expect(find.text('لا توجد عروض متاحة حاليًا'), findsNothing);
      expect(
        find.text('صنف طويل الاسم لاختبار التفاف النص داخل بطاقة العرض'),
        findsOneWidget,
      );
      expect(find.byTooltip('أضف إلى السلة'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('a store without active offers remains a valid filter', (
    tester,
  ) async {
    final catalog = _Catalog('open', empty: true);
    addTearDown(catalog.dispose);
    await tester.pumpWidget(
      page('open', initialStoreId: 'unit-store', catalog: catalog),
    );
    await tester.pumpAndSettle();
    expect(find.text('متجر اختبار معزول (0)'), findsOneWidget);
    expect(find.text('لا توجد عروض مطابقة'), findsOneWidget);
    await tester.tap(find.text('مسح التصفية'));
    await tester.pumpAndSettle();
    expect(find.text('لا توجد عروض متاحة حاليًا'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('offers show retry when the catalog fails', (tester) async {
    final catalog = _Catalog('closed', failed: true, empty: true);
    addTearDown(catalog.dispose);
    await tester.pumpWidget(page('closed', catalog: catalog));
    await tester.pumpAndSettle();
    expect(find.text('تعذر تحميل العروض'), findsOneWidget);
    final before = catalog.refreshes;
    await tester.tap(find.text('إعادة المحاولة'));
    expect(catalog.refreshes, before + 1);
  });

  testWidgets('savings preview works even with the popular rail disabled', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final catalog = _Catalog('open', includeOtherStore: true);
    addTearDown(catalog.dispose);
    int? selectedTab;
    await tester.pumpWidget(
      page(
        'open',
        scale: 2,
        catalog: catalog,
        onSelectTab: (index) => selectedTab = index,
        initialPage: Scaffold(
          body: StorefrontHomeTab(
            onOpenStore: (_) {},
            onSeeStores: () {},
            isVisible: true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final preview = find.byType(CustomerOffersEntry);
    final campaign = find.text('حملة التخفيضات');
    expect(
      tester.getBottomLeft(campaign).dy,
      lessThan(tester.getTopLeft(preview).dy),
    );
    final rail = find.descendant(
      of: preview,
      matching: find.byType(Scrollable),
    );
    final position = tester.state<ScrollableState>(rail).position;
    final logo = find.descendant(
      of: preview,
      matching: find.byType(ProductMerchantLogo),
    );
    expect(position.pixels, 0);
    await tester.drag(
      rail,
      Offset(position.maxScrollExtent > 0 ? 190 : 0, 0),
      kind: PointerDeviceKind.mouse,
    );
    await tester.pumpAndSettle();
    if (position.maxScrollExtent > 0) {
      expect(position.pixels, greaterThan(0));
    }
    expect(
      find.descendant(of: logo, matching: find.byType(ClipOval)),
      findsOneWidget,
    );
    expect(
      find.descendant(of: preview, matching: find.textContaining('%')),
      findsWidgets,
    );
    await tester.drag(rail, const Offset(-400, 0));
    await tester.pumpAndSettle();
    expect(position.pixels, 0);
    expect(find.byTooltip('تمرير عروض التوفير يمينًا'), findsNothing);

    final showAll = find.descendant(
      of: preview,
      matching: find.widgetWithText(TextButton, 'عرض الكل'),
    );
    expect(tester.getSize(showAll).height, greaterThanOrEqualTo(48));
    expect(
      tester.getTopLeft(showAll).dx - tester.getTopLeft(preview).dx,
      closeTo(8, .5),
    );
    for (final entry in [showAll, campaign]) {
      await tester.tap(entry);
      await tester.pumpAndSettle();
      expect(find.byType(OffersScreen), findsOneWidget);
      expect(find.byType(StorefrontAppBar), findsOneWidget);
      expect(
        find.byKey(const ValueKey('storefront-bottom-dock')),
        findsOneWidget,
      );
      expect(
        tester.widget<OffersScreen>(find.byType(OffersScreen)).initialStoreId,
        isNull,
      );
      if (entry == showAll) {
        await tester.tap(find.byTooltip('رجوع'));
      } else {
        await tester.tap(find.byKey(const ValueKey('storefront-tab-0')));
      }
      await tester.pumpAndSettle();
      expect(preview, findsOneWidget);
    }
    expect(selectedTab, 0);
    expect(tester.takeException(), isNull);
  });

  testWidgets('store offer entry scopes the shared list to that store', (
    tester,
  ) async {
    final catalog = _Catalog('open', includeOtherStore: true);
    addTearDown(catalog.dispose);
    await tester.pumpWidget(
      page(
        'open',
        catalog: catalog,
        initialPage: const StoreDetailsScreen(storeId: 'unit-store'),
      ),
    );
    await tester.pumpAndSettle();
    final showAll = find.descendant(
      of: find.byType(CustomerOffersEntry),
      matching: find.widgetWithText(TextButton, 'عرض الكل'),
    );
    await tester.ensureVisible(showAll);
    await tester.tap(showAll);
    await tester.pumpAndSettle();
    expect(
      tester.widget<OffersScreen>(find.byType(OffersScreen)).initialStoreId,
      'unit-store',
    );
    expect(find.text('عروض المتجر'), findsOneWidget);
    expect(find.text('عرض متجر ثانٍ'), findsNothing);
    final cartBar = find.byKey(const ValueKey('storefront-cart-bar'));
    expect(cartBar, findsNothing);
    await tester.tap(find.byTooltip('أضف إلى السلة'));
    await tester.pumpAndSettle();
    expect(cartBar, findsOneWidget);
    expect(find.byTooltip('زيادة الكمية'), findsOneWidget);
    final decrease = find.byTooltip('تقليل الكمية');
    await tester.ensureVisible(decrease);
    await tester.pumpAndSettle();
    await tester.tap(decrease);
    await tester.pumpAndSettle();
    expect(cartBar, findsNothing);
    final search = find.byType(TextField);
    await tester.ensureVisible(search);
    await tester.pumpAndSettle();
    await tester.enterText(search, 'اسم غير موجود');
    await tester.pumpAndSettle();
    expect(find.text('لا توجد عروض مطابقة'), findsOneWidget);
    await tester.tap(find.byTooltip('مسح البحث'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('أضف إلى السلة'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
