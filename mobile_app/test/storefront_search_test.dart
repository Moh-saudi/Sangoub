import 'dart:async';
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/material.dart';
import 'package:sangoub_customer_app/widgets/customer_skeleton.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:sangoub_customer_app/widgets/compact_search_field.dart';
import 'package:sangoub_customer_app/widgets/merchant_logo_card.dart';
import 'package:sangoub_customer_app/widgets/storefront_app_bar.dart';
import 'bundled_fonts.dart';

class _HomeConfig extends AppConfigProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<String> get orderedHomeSectionTypes => ['stores', 'products'];
}

class _HomeCatalog extends CatalogProvider {
  @override
  bool isLoading = true;
  @override
  String? errorMessage;
  @override
  List<StoreModel> stores = [];
  Completer<void>? retry;

  @override
  Future<void> refresh() async {
    if (errorMessage == null) return;
    setStateForTest(loading: true);
    retry = Completer<void>();
    await retry!.future;
    setStateForTest(loading: false);
  }

  void setStateForTest({required bool loading, String? error}) {
    isLoading = loading;
    errorMessage = error;
    notifyListeners();
  }
}

Widget _homeTab(_HomeCatalog catalog, ValueChanged<String> onOpenStore) =>
    MultiProvider(
      providers: [
        ChangeNotifierProvider<AppConfigProvider>(create: (_) => _HomeConfig()),
        ChangeNotifierProvider<CatalogProvider>.value(value: catalog),
        ChangeNotifierProvider(create: (_) => CartProvider()),
      ],
      child: searchApp(
        Scaffold(
          body: StorefrontHomeTab(
            isVisible: true,
            onOpenStore: onOpenStore,
            onSeeStores: () {},
          ),
        ),
        scale: 2,
      ),
    );

Widget searchApp(Widget child, {double scale = 1}) => MaterialApp(
  theme: AppTheme.lightTheme,
  builder: (context, page) => Directionality(
    textDirection: TextDirection.rtl,
    child: MediaQuery(
      data: MediaQuery.of(
        context,
      ).copyWith(textScaler: TextScaler.linear(scale)),
      child: page!,
    ),
  ),
  home: child,
);

void phoneSize(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

class SearchHeaderHarness extends StatefulWidget {
  const SearchHeaderHarness({super.key});

  @override
  State<SearchHeaderHarness> createState() => _SearchHeaderHarnessState();
}

class _SearchHeaderHarnessState extends State<SearchHeaderHarness> {
  final controller = TextEditingController();
  final focus = FocusNode();
  int tab = 0;
  bool open = false;

  @override
  void dispose() {
    controller.dispose();
    focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: StorefrontAppBar(
      brand: const Icon(Icons.storefront_outlined),
      deliveryLabel: 'عنوان توصيل طويل لاختبار عرض اسم الشارع والمنطقة',
      onBrandTap: () {},
      onDeliveryTap: () {},
      showSearch: tab == 0,
      searchOpen: open,
      onSearchToggle: () {
        setState(() => open = !open);
        if (open) {
          WidgetsBinding.instance.addPostFrameCallback(
            (_) => focus.requestFocus(),
          );
        } else {
          focus.unfocus();
          controller.clear();
        }
      },
      searchController: controller,
      searchFocus: focus,
      onSearchChanged: (_) {},
      searchFieldHeight: CompactSearchField.heightFor(
        MediaQuery.textScalerOf(context),
      ),
    ),
    body: const SizedBox.expand(key: ValueKey('page-body')),
    bottomNavigationBar: BottomNavigationBar(
      currentIndex: tab,
      type: BottomNavigationBarType.fixed,
      onTap: (index) => setState(() => tab = index),
      items: const [
        BottomNavigationBarItem(
          icon: Icon(Icons.home_outlined),
          label: 'الرئيسية',
        ),
        BottomNavigationBarItem(
          icon: Icon(Icons.store_outlined),
          label: 'المتاجر',
        ),
        BottomNavigationBarItem(
          icon: Icon(Icons.receipt_outlined),
          label: 'طلباتي',
        ),
        BottomNavigationBarItem(
          icon: Icon(Icons.person_outline),
          label: 'حسابي',
        ),
      ],
    ),
  );
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('home distinguishes loading, connection failure and a retry', (
    tester,
  ) async {
    phoneSize(tester, const Size(320, 640));
    final catalog = _HomeCatalog();
    addTearDown(catalog.dispose);
    await tester.pumpWidget(_homeTab(catalog, (_) {}));
    expect(find.byType(CustomerSkeleton), findsOneWidget);
    expect(find.text('0 صنف متاح'), findsNothing);
    catalog.setStateForTest(loading: false, error: 'Disconnected');
    await tester.pumpAndSettle();
    expect(find.text('تعذّر تحميل المتجر'), findsOneWidget);
    expect(find.text('لا توجد متاجر متاحة حاليًا'), findsNothing);
    await tester.tap(find.text('إعادة المحاولة'));
    await tester.pump();
    expect(find.byType(CustomerSkeleton), findsOneWidget);
    catalog.retry!.complete();
    await tester.pumpAndSettle();
    expect(find.text('قائمة الأصناف المتاحة'), findsOneWidget);
    expect(find.text('لا توجد أصناف متاحة حاليًا'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('search counts store-only results and keeps recovery separate', (
    tester,
  ) async {
    phoneSize(tester, const Size(320, 640));
    final catalog = _HomeCatalog()
      ..stores = [const StoreModel(id: 'market', name: 'متجر السنابل')]
      ..setStateForTest(loading: false);
    addTearDown(catalog.dispose);
    String? opened;
    catalog.setSearchQuery('السنابل');
    await tester.pumpWidget(_homeTab(catalog, (id) => opened = id));
    await tester.pumpAndSettle();
    expect(find.text('نتائج البحث (1)'), findsOneWidget);
    expect(find.text('لا توجد نتائج مطابقة'), findsNothing);
    await tester.tap(find.textContaining('متجر السنابل'));
    expect(opened, 'market');
    catalog.setSearchQuery('غير موجود');
    await tester.pumpAndSettle();
    expect(find.text('لا توجد نتائج مطابقة'), findsOneWidget);
    catalog.setStateForTest(loading: false, error: 'Disconnected');
    await tester.pumpAndSettle();
    expect(find.text('تعذّر تحديث النتائج'), findsOneWidget);
    expect(find.text('إعادة المحاولة'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('home stores rail swipes both ways and opens the selected logo', (
    tester,
  ) async {
    phoneSize(tester, const Size(320, 640));
    final catalog = _HomeCatalog()
      ..stores = [
        for (var index = 0; index < 7; index++)
          StoreModel(id: 'store-$index', name: 'متجر $index'),
      ]
      ..setStateForTest(loading: false);
    addTearDown(catalog.dispose);
    String? opened;
    await tester.pumpWidget(_homeTab(catalog, (id) => opened = id));
    await tester.pumpAndSettle();
    expect(find.text('(7)'), findsNothing);
    final rail = find.ancestor(
      of: find.byType(MerchantLogoCard).first,
      matching: find.byWidgetPredicate(
        (widget) =>
            widget is Scrollable && widget.axisDirection == AxisDirection.left,
      ),
    );
    final position = tester.state<ScrollableState>(rail).position;
    expect(position.pixels, 0);
    await tester.drag(
      rail,
      const Offset(165, 0),
      kind: PointerDeviceKind.mouse,
    );
    await tester.pumpAndSettle();
    expect(position.pixels, greaterThan(0));
    await tester.drag(rail, const Offset(-260, 0));
    await tester.pumpAndSettle();
    expect(position.pixels, 0);
    await tester.tap(find.byTooltip('تمرير المتاجر يسارًا'));
    await tester.pumpAndSettle();
    expect(position.pixels, greaterThan(0));
    await tester.tap(find.byTooltip('تمرير المتاجر يمينًا'));
    await tester.pumpAndSettle();
    expect(position.pixels, 0);
    await tester.tap(find.text('متجر 0'));
    expect(opened, 'store-0');
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'search has one frame under the app theme and keeps its height when typing',
    (tester) async {
      phoneSize(tester, const Size(360, 780));
      final controller = TextEditingController();
      final focus = FocusNode();
      addTearDown(controller.dispose);
      addTearDown(focus.dispose);
      String? changed;
      await tester.pumpWidget(
        searchApp(
          Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(12),
              child: Align(
                alignment: Alignment.topCenter,
                child: CompactSearchField(
                  controller: controller,
                  focusNode: focus,
                  hintText: 'ابحث عن منتج…',
                  onChanged: (value) => changed = value,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final search = find.byType(CompactSearchField);
      final height = tester.getSize(search).height;
      expect(height, 44);
      await tester.enterText(find.byType(TextField), 'قهوة');
      await tester.pumpAndSettle();
      expect(changed, 'قهوة');
      expect(focus.hasFocus, isTrue);
      expect(tester.getSize(search).height, height);
      final decoration = tester
          .widget<InputDecorator>(find.byType(InputDecorator))
          .decoration;
      expect(decoration.enabledBorder, InputBorder.none);
      expect(decoration.focusedBorder, InputBorder.none);
      expect(decoration.filled, isFalse);
      await tester.tap(find.byTooltip('مسح البحث'));
      await tester.pumpAndSettle();
      expect(controller.text, isEmpty);
      expect(changed, isEmpty);
      expect(tester.getSize(search).height, height);
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      expect(focus.hasFocus, isFalse);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'home starts with a magnifier, expands on demand and closes cleanly',
    (tester) async {
      phoneSize(tester, const Size(360, 780));
      await tester.pumpWidget(searchApp(const SearchHeaderHarness()));
      await tester.pumpAndSettle();
      final body = find.byKey(const ValueKey('page-body'));
      final top = tester.getTopLeft(body).dy;
      expect(top, kToolbarHeight);
      expect(find.byType(TextField), findsNothing);
      await tester.tap(find.byTooltip('بحث في المنتجات'));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsOneWidget);
      expect(tester.getTopLeft(body).dy, top + 52);
      expect(
        tester.widget<TextField>(find.byType(TextField)).focusNode!.hasFocus,
        isTrue,
      );
      await tester.enterText(find.byType(TextField), 'قهوة');
      await tester.tap(find.byTooltip('إغلاق البحث'));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsNothing);
      expect(tester.getTopLeft(body).dy, top);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'other tabs never reserve a product search row, even with an open search state',
    (tester) async {
      phoneSize(tester, const Size(360, 780));
      await tester.pumpWidget(searchApp(const SearchHeaderHarness()));
      await tester.tap(find.byTooltip('بحث في المنتجات'));
      await tester.pumpAndSettle();
      for (final name in ['المتاجر', 'طلباتي', 'حسابي']) {
        await tester.tap(find.text(name));
        await tester.pumpAndSettle();
        expect(find.byType(TextField), findsNothing);
        expect(find.byTooltip('بحث في المنتجات'), findsNothing);
        expect(find.byTooltip('إغلاق البحث'), findsNothing);
        expect(
          tester.getTopLeft(find.byKey(const ValueKey('page-body'))).dy,
          kToolbarHeight,
        );
        expect(tester.takeException(), isNull);
      }
    },
  );

  testWidgets(
    'search and header fit narrow phones, large Arabic text and landscape',
    (tester) async {
      phoneSize(tester, const Size(320, 720));
      for (final size in [const Size(320, 720), const Size(720, 320)]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(
          searchApp(const SearchHeaderHarness(), scale: 2),
        );
        await tester.pumpAndSettle();
        if (find.byTooltip('بحث في المنتجات').evaluate().isNotEmpty) {
          await tester.tap(find.byTooltip('بحث في المنتجات'));
        }
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byType(TextField),
          'البحث عن منتجات ومتاجر',
        );
        await tester.pumpAndSettle();
        expect(
          tester.getSize(find.byType(CompactSearchField)).height,
          closeTo(CompactSearchField.heightFor(const TextScaler.linear(2)), .1),
        );
        expect(tester.takeException(), isNull);
      }
    },
  );

  testWidgets(
    'header keeps only contextual search and never reserves a notification action',
    (tester) async {
      phoneSize(tester, const Size(320, 720));
      await tester.pumpWidget(searchApp(const SearchHeaderHarness(), scale: 2));
      await tester.pumpAndSettle();
      for (final name in ['الرئيسية', 'المتاجر', 'طلباتي', 'حسابي']) {
        await tester.tap(find.text(name));
        await tester.pumpAndSettle();
        expect(find.byTooltip('الإشعارات'), findsNothing);
        expect(
          find.byTooltip('بحث في المنتجات'),
          name == 'الرئيسية' ? findsOneWidget : findsNothing,
        );
        expect(
          tester.getTopLeft(find.byKey(const ValueKey('page-body'))).dy,
          kToolbarHeight,
        );
        expect(tester.takeException(), isNull);
      }
    },
  );
}
