import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/services/delivery_service_coverage.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/store_details_screen.dart';
import 'package:sangoub_customer_app/widgets/merchant_logo_card.dart';
import 'package:sangoub_customer_app/widgets/volt_fare_guide.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

/// Set with --dart-define=VOLT_SHOTS=true to write review screenshots.
const _shots = bool.fromEnvironment('VOLT_SHOTS');

const _fare = DeliveryFareQuote(
  zoneName: 'زهرة العاصمة - المرحلة الأولى',
  min: 15,
  max: 20,
  fee: 18,
  routeMeters: 5200,
);

final _coverage = DeliveryServiceCoverage.fromConfig({
  'strictMode': true,
  'outsideMessage': 'خارج النطاق',
  'zones': [
    {
      'id': 'zahra-1',
      'name': 'زهرة العاصمة - المرحلة الأولى',
      'city': 'زهرة العاصمة',
      'type': 'circle',
      'center': [30.1235, 31.732],
      'radiusMeters': 2200,
      'active': true,
      'deliveryFee': {'min': 15, 'max': 20},
    },
  ],
});

const _store = StoreModel(
  id: 'store-zone',
  name: 'ماركت الزهرة',
  type: 'سوبرماركت',
  status: 'open',
  deliveryTime: '15 - 25 دقيقة',
  deliveryFee: 10,
  minOrder: 20,
  rating: 4.7,
  ratingCount: 31,
  locationInDistrict: 'المرحلة الأولى',
  latitude: 30.1242,
  longitude: 31.732,
);

class _ZoneCatalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  bool get isLoading => false;

  @override
  DeliveryServiceCoverage? get deliveryCoverage => _coverage;

  @override
  StoreModel? getStoreById(String id) => id == _store.id ? _store : null;

  @override
  List<ProductModel> getProductsForStore(String id) => const [];
}

Widget _frame(Widget child) => MaterialApp(
  theme: AppTheme.lightTheme,
  debugShowCheckedModeBanner: false,
  builder: (context, page) =>
      Directionality(textDirection: TextDirection.rtl, child: page!),
  home: Scaffold(
    backgroundColor: Colors.white,
    body: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Align(alignment: Alignment.topCenter, child: child),
      ),
    ),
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

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  void phone(WidgetTester tester, [Size size = const Size(390, 240)]) {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
  }

  testWidgets('before the request it shows the expected price and range', (
    tester,
  ) async {
    phone(tester);
    await tester.pumpWidget(_frame(const VoltFareGuide(fare: _fare)));
    expect(find.text('السعر المتوقع للمشوار'), findsOneWidget);
    expect(find.text('18 ج.م'), findsOneWidget);
    expect(find.text('15 ج.م'), findsOneWidget);
    expect(find.text('20 ج.م'), findsOneWidget);
    await _shot(tester, 'fare_expected');
  });

  testWidgets('a fair offer reads as within the usual price', (tester) async {
    phone(tester);
    await tester.pumpWidget(
      _frame(const VoltFareGuide(fare: _fare, offer: 17)),
    );
    expect(find.text('عرض المندوب'), findsOneWidget);
    expect(find.textContaining('ضمن السعر المعتاد'), findsOneWidget);
    await _shot(tester, 'fare_offer_fair');
  });

  testWidgets('a high offer says by how much and suggests another offer', (
    tester,
  ) async {
    phone(tester);
    await tester.pumpWidget(
      _frame(const VoltFareGuide(fare: _fare, offer: 35)),
    );
    expect(find.text('35 ج.م'), findsOneWidget);
    expect(find.textContaining('أعلى من المعتاد'), findsOneWidget);
    expect(find.textContaining('بـ 15 ج.م'), findsOneWidget);
    await _shot(tester, 'fare_offer_high');
  });

  testWidgets('the store page shows the zone price for the saved address', (
    tester,
  ) async {
    phone(tester, const Size(390, 760));
    final cart = CartProvider()..setCoordinates(30.1235, 31.732);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _ZoneCatalog(),
          ),
          ChangeNotifierProvider.value(value: cart),
          ChangeNotifierProvider(create: (_) => FavoritesProvider()),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          debugShowCheckedModeBanner: false,
          builder: (context, page) =>
              Directionality(textDirection: TextDirection.rtl, child: page!),
          home: const StoreDetailsScreen(storeId: 'store-zone', embedded: true),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('15 ج.م توصيل'), findsOneWidget);
    await _shot(tester, 'store_zone_price');

    cart.setDeliveryLocation(address: '');
    await tester.pumpAndSettle();
    expect(find.text('التوصيل حسب منطقتك'), findsOneWidget);
  });

  testWidgets('the home store card shows status, time and the zone price', (
    tester,
  ) async {
    phone(tester, const Size(390, 200));
    var opened = false;
    final cart = CartProvider()..setCoordinates(30.1235, 31.732);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _ZoneCatalog(),
          ),
          ChangeNotifierProvider.value(value: cart),
        ],
        child: _frame(
          Builder(
            builder: (context) => SizedBox(
              width: StoreRailCard.width,
              height: StoreRailCard.height(MediaQuery.textScalerOf(context)),
              child: StoreRailCard(store: _store, onTap: () => opened = true),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('15 ج.م توصيل'), findsOneWidget);
    expect(find.text('مفتوح الآن'), findsOneWidget);
    expect(find.text('15 - 25 دقيقة'), findsOneWidget);
    expect(find.text('سوبرماركت'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await _shot(tester, 'home_store_card');
    await tester.tap(find.byType(StoreRailCard));
    expect(opened, isTrue);
  });
}
