import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/favorites_provider.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:sangoub_customer_app/widgets/launch_popup.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'bundled_fonts.dart';

// The popup as the dashboard saves it, with a relative image path.
final _popup = <String, dynamic>{
  'id': 'popup-1797098356899',
  'enabled': true,
  'imageUrl':
      '/api/catalog-images?key=catalog%2Fbanners%2Flaunch-popup%2Ftest.webp',
  'targetType': 'offers',
  'targetId': '',
  'frequency': 'every_open',
  'startsAt': DateTime.now()
      .toUtc()
      .subtract(const Duration(hours: 1))
      .toIso8601String(),
  'endsAt': DateTime.now()
      .toUtc()
      .add(const Duration(days: 7))
      .toIso8601String(),
};

class _Config extends AppConfigProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<String> get orderedHomeSectionTypes => ['offers'];

  @override
  bool get isLoading => false;

  @override
  Future<List<Map<String, dynamic>>> launchPopupsForMe({
    double? latitude,
    double? longitude,
    String? location,
  }) async => [_popup];
}

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get stores => [
    StoreModel(id: 'test-store', name: 'متجر الاختبار', status: 'open'),
  ];
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() {
    LaunchPopupMemory.resetRun();
    launchPopupLocation = () async => null;
    launchPopupPrecache = (_, _) async => true;
  });

  testWidgets('the home screen shows the saved dashboard popup', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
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
          home: Scaffold(
            body: StorefrontHomeTab(
              isVisible: true,
              onOpenStore: (_) {},
              onSeeStores: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byKey(const ValueKey('launch-popup-image')), findsOneWidget);
    expect(find.byKey(const ValueKey('launch-popup-close')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('launch-popup-close')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('launch-popup-image')), findsNothing);
  });

  testWidgets('a popup whose image cannot load is not shown', (tester) async {
    SharedPreferences.setMockInitialValues({});
    launchPopupPrecache = (_, _) async => false;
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
          home: Scaffold(
            body: StorefrontHomeTab(
              isVisible: true,
              onOpenStore: (_) {},
              onSeeStores: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byKey(const ValueKey('launch-popup-image')), findsNothing);
    expect(LaunchPopupMemory.shownThisRun, isFalse);
  });
}
