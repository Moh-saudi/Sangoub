import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/services/customer_account_service.dart';
import 'package:sangoub_customer_app/core/services/customer_profile_service.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/account_resources.dart';
import 'package:sangoub_customer_app/models/customer_profile_draft.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';
import 'package:sangoub_customer_app/providers/notification_inbox_provider.dart';
import 'package:sangoub_customer_app/providers/orders_provider.dart';
import 'package:sangoub_customer_app/screens/client/client_home_screen.dart';
import 'package:sangoub_customer_app/screens/profile/account_info_screen.dart';
import 'package:sangoub_customer_app/screens/profile/account_resources_screen.dart';
import 'package:sangoub_customer_app/screens/profile/saved_addresses_screen.dart';
import 'package:sangoub_customer_app/screens/profile/settings_screen.dart';
import 'package:sangoub_customer_app/widgets/customer_account_view.dart';
import 'package:sangoub_customer_app/widgets/storefront_app_bar.dart';
import 'package:sangoub_customer_app/widgets/storefront_bottom_dock.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'bundled_fonts.dart';

class _MockedLocation extends GeolocatorPlatform {
  _MockedLocation(this.positions);

  final Stream<Position> positions;

  @override
  Future<bool> isLocationServiceEnabled() async => true;

  @override
  Future<LocationPermission> checkPermission() async =>
      LocationPermission.whileInUse;

  @override
  Future<LocationAccuracyStatus> getLocationAccuracy() async =>
      LocationAccuracyStatus.precise;

  @override
  Stream<Position> getPositionStream({LocationSettings? locationSettings}) =>
      positions;
}

class _SignedInCustomer extends Fake
    with ChangeNotifier
    implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  @override
  UserModel currentUser = UserModel(
    id: 'local-account',
    name: 'عميل الاختبار',
    email: 'account@example.test',
    phone: '',
    ministryName: 'شارع الاختبار',
  );

  @override
  bool get isAuthenticated => true;
  @override
  bool get isLoading => false;
  @override
  String get authenticatedUserId => currentUser.id;

  @override
  Future<void> reloadUserSession() async {}

  var addressWrites = 0;

  @override
  Future<void> saveDeliveryLocation(String address) async {
    if (++addressWrites == 1) throw StateError('The first save failed');
    currentUser = currentUser.copyWith(ministryName: address);
    notifyListeners();
  }
}

class _CardService extends CustomerAccountService {
  final savedCards = <CustomerSavedCard>[];

  @override
  Future<List<CustomerSavedCard>> cards() async => savedCards;

  @override
  Future<bool> addCard({
    required String last4,
    required String brand,
    required String holder,
    required String month,
    required String year,
    bool setAsDefault = false,
  }) async {
    savedCards.add(
      CustomerSavedCard(
        id: 'card',
        holder: holder,
        brand: brand,
        last4: last4,
        month: month,
        year: year,
        isDefault: false,
      ),
    );
    return !setAsDefault;
  }
}

class _PartnerService extends CustomerAccountService {
  final attempts = <({String? id, Map<String, String> values})>[];

  @override
  Future<void> submitPartner(
    Map<String, String> values, {
    String? requestId,
  }) async {
    attempts.add((id: requestId, values: values));
    if (attempts.length == 1) throw StateError('Connection interrupted');
  }
}

Widget _accountPage({
  required _SignedInCustomer auth,
  required CartProvider cart,
  required Widget page,
  double scale = 1,
}) => MultiProvider(
  providers: [
    Provider(create: (_) => CustomerShellController()),
    ChangeNotifierProvider<AuthProvider>.value(value: auth),
    ChangeNotifierProvider<CartProvider>.value(value: cart),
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
    home: page,
  ),
);

class _EmptyCatalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}
  @override
  bool get isLoading => false;
}

class _EmptyConfig extends AppConfigProvider {
  @override
  Future<void> refresh() async {}
  @override
  List<String> get orderedHomeSectionTypes => const [];
}

int selectedTab(WidgetTester tester) => tester
    .widget<StorefrontBottomDock>(find.byType(StorefrontBottomDock))
    .currentIndex;

void main() {
  var savedAddressRows = <Map<String, Object?>>[];
  Map<String, dynamic>? addressOperation;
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
      httpClient: MockClient((request) async {
        if (request.url.path == '/rest/v1/rpc/manage_customer_address') {
          addressOperation = jsonDecode(request.body) as Map<String, dynamic>;
          final id = addressOperation!['p_address_id'];
          savedAddressRows = savedAddressRows
              .map((row) => {...row, 'is_default': row['id'] == id})
              .toList();
          return http.Response(
            jsonEncode(savedAddressRows.singleWhere((row) => row['id'] == id)),
            200,
            request: request,
            headers: {'content-type': 'application/json'},
          );
        }
        final payload = switch (request.url.path) {
          '/rest/v1/delivery_service_coverage' =>
            '{"config":{"strictMode":true,"outsideMessage":"خارج النطاق","zones":['
                '{"active":true,"name":"العاصمة","type":"circle","center":[30.025,31.725],"radiusMeters":3000}]}}',
          '/rest/v1/customer_addresses' => jsonEncode(savedAddressRows),
          _ => throw StateError('Unexpected account test request'),
        };
        return http.Response(
          payload,
          200,
          request: request,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
  });
  tearDownAll(() => Supabase.instance.dispose());

  testWidgets('partner keeps its draft and request reference when retried', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 650);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final auth = _SignedInCustomer();
    final cart = CartProvider();
    final service = _PartnerService();
    addTearDown(auth.dispose);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      _accountPage(
        auth: auth,
        cart: cart,
        page: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () => showCustomerPartner(context, service: service),
              child: const Text('كن شريكًا'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('كن شريكًا'));
    await tester.pumpAndSettle();
    final send = find.text('إرسال طلب الشراكة');
    Future<void> sendRequest() async {
      await tester.ensureVisible(send);
      await tester.tap(send);
      await tester.pumpAndSettle();
    }

    await sendRequest();
    expect(service.attempts, isEmpty);
    for (final (label, value) in [
      ('اسم النشاط التجاري', 'متجر اختبار'),
      ('اسم المسؤول', 'مسؤول اختبار'),
      ('رقم الهاتف (واتساب)', '٠١٠١٢٣٤٥٦٧٨'),
    ]) {
      final field = find.widgetWithText(TextFormField, label);
      await tester.ensureVisible(field);
      await tester.enterText(field, value);
    }
    await sendRequest();
    expect(find.text('تعذّر إرسال الطلب. حاول مرة أخرى.'), findsOneWidget);
    expect(find.text('متجر اختبار'), findsOneWidget);
    await sendRequest();
    expect(find.text('تم استلام طلب الشراكة'), findsOneWidget);
    expect(find.text('المتابعة عبر واتساب'), findsOneWidget);
    expect(service.attempts, hasLength(2));
    expect(service.attempts.first.id, isNotNull);
    expect(service.attempts.last.id, service.attempts.first.id);
    expect(service.attempts.last.values['phone'], '01012345678');
    expect(service.attempts.last.values['branchesCount'], '1');
    expect(tester.takeException(), isNull);
  });

  testWidgets('coupons distinguish a failed request from an empty response', (
    tester,
  ) async {
    var calls = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () => showCustomerCoupons(context, () async {
                if (++calls == 1) throw StateError('offline');
                return [];
              }),
              child: const Text('فتح الكوبونات'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('فتح الكوبونات'));
    await tester.pumpAndSettle();
    expect(find.text('تعذّر تحميل الكوبونات'), findsOneWidget);
    await tester.tap(find.text('إعادة المحاولة'));
    await tester.pumpAndSettle();
    expect(find.text('لا توجد كوبونات متاحة'), findsOneWidget);
    expect(calls, 2);
    expect(tester.takeException(), isNull);
  });

  testWidgets('profile validates fields inline and can discard a failed edit', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final auth = _SignedInCustomer();
    auth.currentUser = auth.currentUser.copyWith(phone: '01000000000');
    final cart = CartProvider();
    addTearDown(auth.dispose);
    addTearDown(cart.dispose);
    final writes = <Map<String, dynamic>>[];
    final identity = ProfileIdentity(
      id: auth.currentUser.id,
      email: auth.currentUser.email,
      metadata: const {'birth_date': '2000-02-17'},
    );
    final service = CustomerProfileService(
      readIdentity: () => identity,
      writeProfile: (_, values) async {
        writes.add(values);
        throw StateError('Network unavailable');
      },
    );
    await tester.pumpWidget(
      _accountPage(
        auth: auth,
        cart: cart,
        page: AccountInfoScreen(service: service),
      ),
    );
    final email = find.byKey(const ValueKey('profile-field-email'));
    final phone = find.byKey(const ValueKey('profile-field-phone'));
    final date = find.byKey(const ValueKey('profile-field-birthDate'));
    expect(tester.widget<TextField>(date).controller!.text, '17/02/2000');
    expect(tester.widget<TextField>(phone).enabled, false);
    await tester.tap(find.text('تعديل'));
    await tester.pumpAndSettle();
    await tester.enterText(email, 'invalid');
    await tester.tap(find.text('حفظ'));
    await tester.pumpAndSettle();
    expect(find.text('أدخل بريدًا إلكترونيًا صحيحًا.'), findsOneWidget);
    expect(writes, isEmpty);

    await tester.enterText(email, identity.email);
    expect(find.byTooltip('إلغاء التعديل'), findsOneWidget);
    await tester.ensureVisible(phone);
    await tester.enterText(phone, '٠١٠١٢٣٤٥٦٧٨');
    await tester.tap(find.text('حفظ'));
    await tester.pumpAndSettle();
    expect(find.text('تعذّر إكمال الحفظ. حاول مرة أخرى.'), findsOneWidget);
    expect(writes.single['phone'], '01012345678');
    expect(tester.widget<TextField>(phone).enabled, true);

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('بيانات الحساب'), findsOneWidget);
    expect(find.text('تعديل'), findsOneWidget);
    expect(tester.widget<TextField>(phone).controller!.text, '01000000000');
    expect(writes, hasLength(1));
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'map license stays in app and address confirmation only saves the address',
    (tester) async {
      final auth = _SignedInCustomer();
      final cart = CartProvider()
        ..setDeliveryLocation(
          address: 'عنوان آخر مستخدم في السلة',
          details: 'معلم آخر',
        );
      addTearDown(auth.dispose);
      addTearDown(cart.dispose);
      await tester.pumpWidget(
        _accountPage(
          auth: auth,
          cart: cart,
          page: const SavedAddressesScreen(),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('تعديل العنوان'));
      await tester.pumpAndSettle();
      final field = find.byType(TextField).first;
      expect(tester.widget<TextField>(field).controller!.text, 'شارع الاختبار');

      final attribution = find.text('© OpenStreetMap contributors');
      await tester.ensureVisible(attribution);
      await tester.tap(attribution);
      await tester.pumpAndSettle();
      expect(find.text('ترخيص الخريطة'), findsOneWidget);
      expect(find.text('فتح في المتصفح'), findsOneWidget);
      expect(auth.addressWrites, 0);
      await tester.tap(find.widgetWithText(TextButton, 'إغلاق'));
      await tester.pumpAndSettle();
      expect(find.text('ترخيص الخريطة'), findsNothing);
      expect(tester.widget<TextField>(field).controller!.text, 'شارع الاختبار');

      final save = find.text('تأكيد وحفظ عنوان التوصيل');
      await tester.ensureVisible(save);
      await tester.tap(save);
      await tester.pumpAndSettle();
      expect(auth.addressWrites, 0);
      await tester.tap(find.text('أيوه، ده مكاني'));
      await tester.pumpAndSettle();
      expect(auth.addressWrites, 1);
      expect(find.text('تعذّر حفظ العنوان. حاول مرة أخرى.'), findsOneWidget);
      expect(cart.selectedAddressLine, 'عنوان آخر مستخدم في السلة');
      await tester.ensureVisible(save);
      await tester.tap(save);
      await tester.pumpAndSettle();
      expect(auth.addressWrites, 2);
      expect(save, findsNothing);
      expect(find.text('ترخيص الخريطة'), findsNothing);
      expect(cart.selectedAddressLine, 'شارع الاختبار');
      expect(find.text('تم حفظ عنوان التوصيل'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('the address book selects the requested saved address', (
    tester,
  ) async {
    final auth = _SignedInCustomer();
    final cart = CartProvider();
    savedAddressRows = [
      {'id': 'home', 'full_address': 'عنوان المنزل', 'is_default': true},
      {'id': 'work', 'full_address': 'عنوان العمل', 'is_default': false},
    ];
    addTearDown(() {
      savedAddressRows = [];
      addressOperation = null;
      auth.dispose();
      cart.dispose();
    });
    await tester.pumpWidget(
      _accountPage(auth: auth, cart: cart, page: const SavedAddressesScreen()),
    );
    await tester.pumpAndSettle();
    expect(find.text('عنوان المنزل'), findsOneWidget);
    await tester.tap(find.text('عنوان العمل'));
    await tester.pumpAndSettle();
    expect(addressOperation?['p_action'], 'select');
    expect(addressOperation?['p_address_id'], 'work');
    expect(cart.selectedAddressLine, 'عنوان العمل');
    expect(find.text('العنوان المعتمد'), findsOneWidget);
  });

  testWidgets(
    'current location keeps the address when Android reports a test fix',
    (tester) async {
      final previousLocation = GeolocatorPlatform.instance;
      final positions = StreamController<Position>(
        onCancel: () => Future<void>.value(),
      );
      addTearDown(() => unawaited(positions.close()));
      GeolocatorPlatform.instance = _MockedLocation(positions.stream);
      addTearDown(() => GeolocatorPlatform.instance = previousLocation);
      final auth = _SignedInCustomer();
      final cart = CartProvider();
      addTearDown(auth.dispose);
      addTearDown(cart.dispose);
      await tester.pumpWidget(
        _accountPage(
          auth: auth,
          cart: cart,
          page: const SavedAddressesScreen(),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('تعديل العنوان'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('الانتقال إلى موقعي الحالي'));
      await tester.pump();
      expect(positions.hasListener, isTrue);
      positions.add(
        Position(
          latitude: 30.1491507,
          longitude: 31.6291954,
          timestamp: DateTime.now(),
          accuracy: 1,
          altitude: 0,
          altitudeAccuracy: 0,
          heading: 0,
          headingAccuracy: 0,
          speed: 0,
          speedAccuracy: 0,
          isMocked: true,
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(
        find.textContaining('الموقع المتاح من الجهاز افتراضي'),
        findsOneWidget,
      );
      expect(
        tester.widget<TextField>(find.byType(TextField).first).controller!.text,
        'شارع الاختبار',
      );
      expect(auth.addressWrites, 0);
    },
  );

  testWidgets('card form collects identifiers and reports partial success', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 650);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final auth = _SignedInCustomer();
    final cart = CartProvider();
    final service = _CardService();
    addTearDown(auth.dispose);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      _accountPage(
        auth: auth,
        cart: cart,
        scale: 2,
        page: CustomerCardsScreen(
          ownerId: auth.currentUser.id,
          service: service,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('إضافة بطاقة'), findsOneWidget);
    await tester.tap(find.text('إضافة بطاقة'));
    await tester.pumpAndSettle();
    expect(find.textContaining('CVV'), findsNothing);
    expect(find.byType(TextFormField), findsNWidgets(4));
    final holder = find.widgetWithText(TextFormField, 'اسم حامل البطاقة');
    await tester.enterText(holder, 'عميل الاختبار');
    await tester.tap(find.text('نوع البطاقة'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('فيزا').last);
    await tester.pumpAndSettle();
    for (final (label, value) in [
      ('آخر 4 أرقام', '1234'),
      ('شهر الانتهاء', '12'),
      ('سنة الانتهاء', '${DateTime.now().year + 3}'.substring(2)),
    ]) {
      final field = find.widgetWithText(TextFormField, label);
      await tester.ensureVisible(field);
      await tester.enterText(field, value);
    }
    final save = find.text('حفظ البطاقة');
    await tester.ensureVisible(save);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(find.text('VISA  •••• 1234'), findsOneWidget);
    expect(
      find.text('تم حفظ البطاقة، وتعذّر تعيينها كافتراضية.'),
      findsOneWidget,
    );
    expect(service.savedCards.single.last4, '1234');
    expect(tester.takeException(), isNull);
  });

  testWidgets('account screens and orders return to their opening page', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 460);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider(create: (_) => CustomerShellController()),
          ChangeNotifierProvider<AuthProvider>(
            create: (_) => _SignedInCustomer(),
          ),
          ChangeNotifierProvider<AppConfigProvider>(
            create: (_) => _EmptyConfig(),
          ),
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _EmptyCatalog(),
          ),
          ChangeNotifierProvider(
            create: (_) => CartProvider()
              ..addItem(id: 'water', name: 'مياه', price: 5, storeId: 'store'),
          ),
          ChangeNotifierProvider(create: (_) => NotificationInboxProvider()),
          ChangeNotifierProvider(
            create: (_) => OrdersProvider(
              ownerId: () => 'local-account',
              loadOrders: () async => [],
            ),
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
    await tester.pumpAndSettle();
    final cartBar = tester.getRect(
      find.byKey(const ValueKey('storefront-cart-bar')),
    );
    final checkoutLabel = tester.getRect(find.text('إتمام الطلب'));
    expect(checkoutLabel.left - cartBar.left, closeTo(41, 1));
    await tester.tap(find.byKey(const ValueKey('storefront-tab-3')));
    await tester.pumpAndSettle();
    expect(selectedTab(tester), 3);

    await tester.tap(find.byTooltip('الإعدادات'));
    await tester.pumpAndSettle();
    expect(find.byType(SettingsScreen), findsOneWidget);
    expect(find.text('أدوات الاختبار المحلي'), findsNothing);
    final header = find.byType(StorefrontAppBar);
    final address = find.descendant(
      of: header,
      matching: find.text('شارع الاختبار'),
    );
    expect(find.text('سنجوب'), findsOneWidget);
    final addressPosition = tester.getTopLeft(address);
    final titlePosition = tester.getTopLeft(find.text('الإعدادات'));
    final body = find.byType(ListView);
    await tester.drag(body, const Offset(0, -176));
    await tester.pumpAndSettle();
    expect(
      tester.state<ScrollableState>(find.byType(Scrollable)).position.pixels,
      greaterThan(0),
    );
    expect(tester.getTopLeft(address), addressPosition);
    expect(tester.getTopLeft(find.text('الإعدادات')), titlePosition);
    expect(find.byTooltip('بحث في المنتجات'), findsNothing);
    await tester.drag(body, const Offset(0, 400));
    await tester.pumpAndSettle();
    await tester.tap(find.text('عناوين التوصيل'));
    await tester.pumpAndSettle();
    expect(find.text('العنوان المعتمد'), findsOneWidget);
    expect(address, findsOneWidget);
    await tester.tap(find.byTooltip('رجوع'));
    await tester.pumpAndSettle();
    expect(find.byType(SettingsScreen), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(selectedTab(tester), 3);

    final accountOrders = find.descendant(
      of: find.byType(CustomerAccountView),
      matching: find.text('طلباتك'),
    );
    for (final systemBack in [false, true]) {
      await tester.tap(accountOrders);
      await tester.pumpAndSettle();
      expect(selectedTab(tester), 2);
      if (systemBack) {
        await tester.binding.handlePopRoute();
      } else {
        await tester.tap(find.byTooltip('رجوع'));
      }
      await tester.pumpAndSettle();
      expect(selectedTab(tester), 3);
    }

    await tester.tap(find.byKey(const ValueKey('storefront-tab-2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('رجوع'));
    await tester.pumpAndSettle();
    expect(selectedTab(tester), 0);
    expect(tester.takeException(), isNull);
  });
}
