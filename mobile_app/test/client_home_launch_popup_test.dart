import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';
import 'package:sangoub_customer_app/providers/notification_inbox_provider.dart';
import 'package:sangoub_customer_app/providers/orders_provider.dart';
import 'package:sangoub_customer_app/screens/client/client_home_screen.dart';
import 'package:sangoub_customer_app/screens/client/storefront_home_tab.dart';
import 'package:sangoub_customer_app/widgets/launch_popup.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'bundled_fonts.dart';

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}
  @override
  bool get isLoading => false;
  @override
  List<StoreModel> get stores => [
    StoreModel(id: 'test-store', name: 'متجر الاختبار', status: 'open'),
  ];
}

// app_content as the dashboard saved it, loaded the way the app loads it.
Map<String, dynamic> _content() => {
  'config': {
    'sections': [
      {'type': 'slider', 'enabled': true},
      {'type': 'stores', 'enabled': true},
      {'type': 'offers', 'enabled': true},
      {'type': 'products', 'enabled': true},
    ],
    'maxSlides': 6,
    'sliderMode': 'automatic',
  },
  'campaigns': [],
  'disabledCategories': [],
  'disabledStoreTypes': [],
  'launchPopup': {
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
  },
};

var popupRequests = 0;
final popupEvents = <String>[];

void main() {
  setUpAll(() async {
    await loadBundledTestFonts();
    SharedPreferences.setMockInitialValues({});
    await Supabase.initialize(
      url: 'https://supabase.example.test',
      publishableKey: 'local-test',
      authOptions: const FlutterAuthClientOptions(
        autoRefreshToken: false,
        detectSessionInUri: false,
        persistSession: false,
      ),
      // The database function answers with the popups for this customer.
      httpClient: MockClient((request) async {
        final popups = request.url.path.endsWith('/rpc/launch_popups_for_me');
        if (popups) popupRequests++;
        if (request.url.path.endsWith('/rpc/record_launch_popup_event')) {
          popupEvents.add(request.body);
        }
        return http.Response(
          popups ? jsonEncode([_content()['launchPopup']]) : '[]',
          200,
          request: request,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
  });
  tearDownAll(() => Supabase.instance.dispose());
  setUp(() {
    LaunchPopupMemory.resetRun();
    launchPopupLocation = () async => null;
    launchPopupPrecache = (_, _) async => true;
  });

  testWidgets('the app home shows the dashboard popup after loading it', (
    tester,
  ) async {
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider(create: (_) => CustomerShellController()),
          ChangeNotifierProvider(create: (_) => AuthProvider()),
          ChangeNotifierProvider<AppConfigProvider>(
            create: (_) => AppConfigProvider(
              loadContent: () =>
                  Future.delayed(const Duration(milliseconds: 300), _content),
            ),
          ),
          ChangeNotifierProvider<CatalogProvider>(create: (_) => _Catalog()),
          ChangeNotifierProvider(create: (_) => CartProvider()),
          ChangeNotifierProvider(create: (_) => NotificationInboxProvider()),
          ChangeNotifierProvider(
            create: (_) =>
                OrdersProvider(ownerId: () => null, loadOrders: () async => []),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (_, page) =>
              Directionality(textDirection: TextDirection.rtl, child: page!),
          home: const ClientHomeScreen(),
        ),
      ),
    );
    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.byKey(const ValueKey('launch-popup-image')), findsOneWidget);
    expect(popupRequests, greaterThan(0));
    expect(popupEvents.single, contains('"p_event":"view"'));
  });
}
