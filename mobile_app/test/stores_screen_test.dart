import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/screens/client/stores_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

final _stores = [
  StoreModel(
    id: 'pharmacy',
    name: 'صيدلية العاصمة',
    type: 'صيدلية وعناية طبية',
    category: 'pharmacy',
    status: 'closed',
    rating: 4.95,
    ratingCount: 250,
    deliveryTime: '15-25 دقيقة',
    minOrder: 30,
    logoUrl: 'assets/images/app_icon.png',
  ),
  StoreModel(
    id: 'express',
    name: 'متجر سنجوب إكسبريس',
    type: 'مخزن وسوبرماركت مركزي',
    category: 'supermarket',
    status: 'busy',
    rating: 5,
    ratingCount: 1250,
    deliveryTime: '10-15 دقيقة',
    deliveryFee: 8,
    minOrder: 20,
    logoUrl: 'assets/images/app_icon.png',
  ),
  StoreModel(
    id: 'hyper',
    name: 'هايبروان',
    type: 'سوبرماركت ومستلزمات البيت اليومية',
    category: 'supermarket',
    status: 'open',
    rating: 5,
    deliveryTime: '15-25 دقيقة',
    deliveryFee: 10,
    minOrder: 20,
    logoUrl: 'assets/images/app_icon.png',
  ),
];

class _Config extends AppConfigProvider {
  @override
  Future<void> refresh() async {}
}

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get allStores => _stores;

  @override
  List<StoreModel> get stores => _stores;
}

Future<void> _pump(WidgetTester tester) async {
  SharedPreferences.setMockInitialValues({});
  await tester.binding.setSurfaceSize(const Size(390, 844));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        ChangeNotifierProvider<AppConfigProvider>(create: (_) => _Config()),
        ChangeNotifierProvider<CatalogProvider>(create: (_) => _Catalog()),
        ChangeNotifierProvider(create: (_) => CartProvider()),
      ],
      child: const MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(body: StoresScreen()),
        ),
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 300));
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('open stores come first and states read plainly', (tester) async {
    await _pump(tester);
    final names = ['هايبروان', 'متجر سنجوب إكسبريس', 'صيدلية العاصمة'];
    final tops = [for (final n in names) tester.getTopLeft(find.text(n)).dy];
    expect(tops[0], lessThan(tops[1]));
    expect(tops[1], lessThan(tops[2]));
    expect(find.text('مشغول الآن'), findsOneWidget);
    expect(find.text('مغلق الآن'), findsOneWidget);
    expect(find.textContaining('الرئيسية /'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('ratings show their count and unrated stores read as new', (
    tester,
  ) async {
    await _pump(tester);
    expect(find.text('5.0 (1250)'), findsOneWidget);
    expect(find.byKey(const Key('store-new-badge')), findsOneWidget);
    expect(find.text('10-15 د'), findsOneWidget);
    expect(find.text('الحد الأدنى للطلب 20 ج.م'), findsNWidgets(2));
  });
}
