import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';
import 'package:sangoub_customer_app/screens/auth/login_screen.dart';
import 'package:sangoub_customer_app/screens/client/checkout_invoice_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'bundled_fonts.dart';

const _product = ProductModel(
  id: 'cart-layout-item',
  storeId: 'store',
  storeName: 'متجر اختبار السلة',
  name: 'صنف يحمل اسمًا طويلًا لتظهر خياراته بوضوح',
  description: '',
  price: 12.75,
  category: 'عام',
);

class _GuestAuth extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  @override
  UserModel? get currentUser => null;
  @override
  bool get isLoading => false;
  @override
  bool get isAuthenticated => false;
  @override
  String? get errorMessage => null;
}

class _SignedInAuth extends _GuestAuth {
  _SignedInAuth({
    String ministryName = 'عنوان الاختبار',
    String phone = '01000000000',
  }) : currentUser = UserModel(
         id: 'checkout-test-user',
         name: 'عميل الاختبار',
         email: 'checkout@example.test',
         phone: phone,
         ministryName: ministryName,
       );

  @override
  UserModel currentUser;

  String? lastSavedPhone;

  @override
  bool get isAuthenticated => true;

  @override
  Future<void> updateCustomerProfile({
    required String fullName,
    required String phone,
    String? ministry,
    String? floorNumber,
    String? roomNumber,
  }) async {
    lastSavedPhone = phone;
    currentUser = currentUser.copyWith(name: fullName, phone: phone);
    notifyListeners();
  }
}

class _CheckoutCatalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  StoreModel? getStoreById(String id) =>
      const StoreModel(id: 'store', name: 'متجر اختبار السلة', deliveryFee: 8);
}

Widget _signedInCheckout(
  CartProvider cart, {
  String ministryName = 'عنوان الاختبار',
  String phone = '01000000000',
}) => MultiProvider(
  providers: [
    ChangeNotifierProvider<AuthProvider>(
      create: (_) => _SignedInAuth(ministryName: ministryName, phone: phone),
    ),
    ChangeNotifierProvider<CatalogProvider>(create: (_) => _CheckoutCatalog()),
    ChangeNotifierProvider<CartProvider>.value(value: cart),
  ],
  child: MaterialApp(
    builder: (_, page) =>
        Directionality(textDirection: TextDirection.rtl, child: page!),
    home: const CheckoutInvoiceScreen(),
  ),
);

void main() {
  var savedAddresses = <Map<String, dynamic>>[];
  setUpAll(() async {
    await loadBundledTestFonts();
    SharedPreferences.setMockInitialValues({});
    final supabase = await Supabase.initialize(
      url: 'https://supabase.example.test',
      publishableKey: 'local-test',
      authOptions: const FlutterAuthClientOptions(
        autoRefreshToken: false,
        detectSessionInUri: false,
        persistSession: false,
      ),
      httpClient: MockClient(
        (request) async => http.Response(
          jsonEncode(
            request.url.path.endsWith('/customer_addresses')
                ? savedAddresses
                : [],
          ),
          200,
          request: request,
          headers: {'content-type': 'application/json'},
        ),
      ),
    );
    await supabase.client.auth.recoverSession(
      jsonEncode({
        'access_token': 'e30.eyJleHAiOjQxMDI0NDQ4MDB9.dGVzdA',
        'token_type': 'bearer',
        'user': {'id': 'checkout-test-user', 'created_at': ''},
      }),
    );
  });
  tearDownAll(() => Supabase.instance.dispose());

  for (final failure in [
    (status: 405, message: 'خدمة تأكيد الطلب غير متاحة حاليًا. سلتك محفوظة.'),
    (status: 503, message: 'الدفع الإلكتروني غير متاح حاليًا.'),
  ]) {
    testWidgets(
      'checkout displays error ${failure.status} and keeps the cart',
      (tester) async {
        final message = failure.message;
        final cart = CartProvider()
          ..addProduct(_product)
          ..setDeliveryLocation(
            address: 'عنوان الاختبار',
            latitude: 30.025,
            longitude: 31.725,
          );
        addTearDown(cart.dispose);
        final submissions = <Map<String, dynamic>>[];
        final quoteResponse = Completer<http.Response>();
        await http.runWithClient(
          () async {
            await tester.pumpWidget(_signedInCheckout(cart));
            await tester.pumpAndSettle();
            expect(find.byTooltip('تعديل عنوان التوصيل'), findsOneWidget);
            expect(find.text('عميل الاختبار'), findsNothing);
            expect(find.text('إدارة العناوين'), findsNothing);
            expect(
              find.widgetWithText(TextField, 'الشقة / المكتب'),
              findsNothing,
            );

            final card = find.text('بطاقة بنكية (فيزا / ماستر)');
            await tester.scrollUntilVisible(
              card.hitTestable(),
              120,
              scrollable: find.byType(Scrollable).first,
            );
            await tester.tap(card.hitTestable());
            await tester.pumpAndSettle();
            expect(find.text(message), findsNothing);

            final cardAction = find.text('متابعة الدفع');
            await tester.tap(cardAction);
            await tester.pumpAndSettle();
            expect(find.text('جارٍ مراجعة السعر…'), findsOneWidget);
            quoteResponse.complete(
              failure.status == 405
                  ? http.Response('', 405)
                  : http.Response(
                      jsonEncode({'error': message}),
                      failure.status,
                      headers: {'content-type': 'application/json'},
                    ),
            );
            await tester.pumpAndSettle();

            expect(submissions.single['action'], 'quote');
            expect(submissions.single['paymentMethod'], 'geidea');
            expect(find.text(message), findsOneWidget);
            expect(cardAction, findsOneWidget);
            expect(find.byType(SnackBar), findsNothing);
            expect(cart.itemCount, 1);
          },
          () => MockClient((request) async {
            expect(request.url.path, '/api/orders');
            submissions.add(jsonDecode(request.body) as Map<String, dynamic>);
            return quoteResponse.future;
          }),
        );
      },
    );
  }

  for (final priceChanged in [false, true]) {
    testWidgets(
      priceChanged
          ? 'checkout presents a changed total inside the cart before submitting'
          : 'checkout submits the displayed total without a review popup',
      (tester) async {
        final cart = CartProvider()
          ..addProduct(_product)
          ..setDeliveryLocation(
            address: 'عنوان الاختبار',
            latitude: 30.025,
            longitude: 31.725,
          );
        addTearDown(cart.dispose);
        final submissions = <Map<String, dynamic>>[];
        var quotes = 0;
        await http.runWithClient(
          () async {
            await tester.pumpWidget(_signedInCheckout(cart));
            await tester.pumpAndSettle();
            final card = find.text('بطاقة بنكية (فيزا / ماستر)');
            await tester.scrollUntilVisible(
              card.hitTestable(),
              120,
              scrollable: find.byType(Scrollable).first,
            );
            await tester.tap(card.hitTestable());
            await tester.pumpAndSettle();

            final action = find.text('متابعة الدفع');
            await tester.tap(action);
            await tester.pumpAndSettle();
            expect(find.byType(AlertDialog), findsNothing);

            if (priceChanged) {
              expect(submissions, hasLength(1));
              expect(
                find.text('تم تحديث الإجمالي. راجعه قبل المتابعة.'),
                findsOneWidget,
              );
              expect(find.text('27.65 ج.م').hitTestable(), findsWidgets);
              await tester.tap(action);
              await tester.pumpAndSettle();
            }

            expect(quotes, priceChanged ? 2 : 1);
            expect(submissions, hasLength(quotes + 1));
            expect(submissions.last['quoteHash'], 'quote-$quotes');
            expect(submissions.last['paymentMethod'], 'geidea');
            expect(submissions.last['returnToApp'], isTrue);
            expect(find.byType(AlertDialog), findsNothing);
          },
          () => MockClient((request) async {
            final body = jsonDecode(request.body) as Map<String, dynamic>;
            submissions.add(body);
            if (body['action'] != 'quote') {
              return http.Response(
                jsonEncode({'error': 'توقف اختبار إرسال الطلب هنا.'}),
                409,
                headers: {'content-type': 'application/json'},
              );
            }
            return http.Response(
              jsonEncode({
                'quote': {
                  'subtotal': 12.75,
                  'deliveryFee': priceChanged ? 10 : 8,
                  'serviceFee': 4.9,
                  'total': priceChanged ? 27.65 : 25.65,
                },
                'quoteHash': 'quote-${++quotes}',
              }),
              200,
              headers: {'content-type': 'application/json'},
            );
          }),
        );
      },
    );
  }

  testWidgets('coupon stays accessible on a short screen with the keyboard', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetViewInsets);
    final cart = CartProvider()..addProduct(_product);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AuthProvider>(create: (_) => _GuestAuth()),
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _CheckoutCatalog(),
          ),
          ChangeNotifierProvider<CartProvider>.value(value: cart),
        ],
        child: MaterialApp(
          builder: (_, page) =>
              Directionality(textDirection: TextDirection.rtl, child: page!),
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => showCheckoutModal(context),
                child: const Text('فتح السلة'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('فتح السلة'));
    await tester.pumpAndSettle();
    final field = find.widgetWithText(TextField, 'كود الخصم');
    await tester.scrollUntilVisible(field, 150);
    await tester.showKeyboard(field);
    tester.view.viewInsets = const FakeViewPadding(bottom: 265);
    await tester.pumpAndSettle();
    await tester.enterText(field, 'LOCAL');
    await tester.pumpAndSettle();
    expect(find.text('سلة المشتريات').hitTestable(), findsOneWidget);
    expect(find.text('تسجيل الدخول للمتابعة'), findsNothing);
    expect(tester.getRect(field).bottom, lessThanOrEqualTo(335));
    expect(find.text('تطبيق').hitTestable(), findsOneWidget);
    expect(tester.takeException(), isNull);

    tester.view.resetViewInsets();
    await tester.pumpAndSettle();
    expect(find.text('تسجيل الدخول للمتابعة').hitTestable(), findsOneWidget);
    expect(find.text('LOCAL'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('card selection is silent and the coupon controls align', (
    tester,
  ) async {
    final cart = CartProvider()..addProduct(_product);
    addTearDown(cart.dispose);
    var requests = 0;
    await http.runWithClient(
      () async {
        await tester.pumpWidget(
          MultiProvider(
            providers: [
              ChangeNotifierProvider<AuthProvider>(create: (_) => _GuestAuth()),
              ChangeNotifierProvider<CatalogProvider>(
                create: (_) => _CheckoutCatalog(),
              ),
              ChangeNotifierProvider<CartProvider>.value(value: cart),
            ],
            child: MaterialApp(
              builder: (_, page) => Directionality(
                textDirection: TextDirection.rtl,
                child: page!,
              ),
              home: const CheckoutInvoiceScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(requests, 0);
        expect(find.byTooltip('تحديد الموقع على الخريطة'), findsOneWidget);
        final card = find.text('بطاقة بنكية (فيزا / ماستر)');
        await tester.scrollUntilVisible(
          card.hitTestable(),
          120,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(card.hitTestable());
        await tester.pumpAndSettle();
        expect(requests, 0);
        expect(find.text('جارٍ تحميل الدفع…'), findsNothing);
        expect(find.text('تعذّر الاتصال بخدمة الدفع.'), findsNothing);
        expect(find.textContaining('أدخل بيانات بطاقتك'), findsNothing);
        final coupon = find.widgetWithText(TextField, 'كود الخصم');
        await tester.ensureVisible(coupon);
        await tester.pumpAndSettle();
        expect(find.text('ملخص الطلب'), findsOneWidget);
        final boxRect = tester.getRect(
          find.byKey(const ValueKey('checkout-coupon-box')),
        );
        final buttonRect = tester.getRect(
          find.widgetWithText(FilledButton, 'تطبيق'),
        );
        expect(boxRect.height, lessThanOrEqualTo(44));
        expect(buttonRect.top, greaterThanOrEqualTo(boxRect.top));
        expect(buttonRect.bottom, lessThanOrEqualTo(boxRect.bottom));
        final footerTotal = find.text('25.65 ج.م').evaluate().last;
        expect(
          (footerTotal.renderObject! as RenderBox)
              .localToGlobal(Offset.zero)
              .dx,
          lessThan(40),
        );
        await tester.tap(find.text('تسجيل الدخول للمتابعة'));
        await tester.pumpAndSettle();
        expect(
          tester.widget<LoginScreen>(find.byType(LoginScreen)).checkoutRequired,
          isTrue,
        );
        await tester.tap(find.byTooltip('رجوع'));
        await tester.pumpAndSettle();
        expect(find.text('تسجيل الدخول للمتابعة'), findsOneWidget);
        expect(cart.itemCount, 1);
        expect(requests, 0);
      },
      () => MockClient((request) async {
        if (request.url.path == '/api/app-content') {
          return http.Response('{"transfer":{}}', 200);
        }
        requests++;
        return http.Response('', 405);
      }),
    );
  });

  testWidgets('a single checkout address row opens the saved address picker', (
    tester,
  ) async {
    savedAddresses = [
      {
        'id': 'address-one',
        'title': 'المنزل',
        'full_address': 'شارع العنوان الأول',
        'coordinates': {'latitude': 30.025, 'longitude': 31.725},
        'is_default': true,
      },
      {
        'id': 'address-two',
        'title': 'العمل',
        'full_address': 'شارع العنوان الثاني',
        'details': 'الدور الرابع',
        'coordinates': {'latitude': 30.03, 'longitude': 31.73},
      },
    ];
    addTearDown(() => savedAddresses = []);
    final cart = CartProvider()..addProduct(_product);
    addTearDown(cart.dispose);
    await tester.pumpWidget(_signedInCheckout(cart, ministryName: ''));
    await tester.pumpAndSettle();
    expect(find.text('التوصيل إلى'), findsOneWidget);
    expect(find.text('شارع العنوان الأول'), findsOneWidget);
    expect(find.byTooltip('تعديل عنوان التوصيل'), findsOneWidget);
    expect(cart.selectedMinistry, 'شارع العنوان الأول');

    await tester.tap(find.byTooltip('تعديل عنوان التوصيل'));
    await tester.pumpAndSettle();
    expect(find.text('اختر عنوان التوصيل'), findsOneWidget);
    expect(find.text('شارع العنوان الثاني'), findsOneWidget);
    await tester.tap(find.text('شارع العنوان الثاني'));
    await tester.pumpAndSettle();
    expect(cart.selectedMinistry, 'شارع العنوان الثاني (الدور الرابع)');
  });

  testWidgets('missing coordinates shows inline location button next to warning banner', (
    tester,
  ) async {
    savedAddresses = [];
    final cart = CartProvider()..addProduct(_product);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      _signedInCheckout(cart, ministryName: 'العاصمة الجديدة، القاهرة (12)'),
    );
    await tester.pumpAndSettle();
    expect(
      find.text(
        'حدد موقع التوصيل على الخريطة لحساب رسوم التوصيل حسب المنطقة.',
      ),
      findsOneWidget,
    );
    expect(
      find.byKey(const ValueKey('checkout-banner-location-btn')),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('missing phone shows inline add phone button and opens quick sheet', (
    tester,
  ) async {
    savedAddresses = [
      {
        'id': 'address-one',
        'title': 'المنزل',
        'full_address': 'شارع العنوان الأول',
        'coordinates': {'latitude': 30.025, 'longitude': 31.725},
        'is_default': true,
      },
    ];
    addTearDown(() => savedAddresses = []);
    final cart = CartProvider()..addProduct(_product);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      _signedInCheckout(cart, ministryName: '', phone: ''),
    );
    await tester.pumpAndSettle();
    final bannerPhoneBtn = find.byKey(const ValueKey('checkout-banner-phone-btn'));
    expect(bannerPhoneBtn, findsOneWidget);

    await tester.tap(bannerPhoneBtn);
    await tester.pumpAndSettle();
    expect(find.text('أكمل بياناتك لإرسال الطلب'), findsWidgets);
    // The address is already chosen, so only the number is asked for.
    expect(
      find.byKey(const ValueKey('complete-details-address')),
      findsNothing,
    );

    final phoneField = find.byKey(const ValueKey('complete-details-phone'));
    final save = find.byKey(const ValueKey('complete-details-save'));
    await tester.enterText(phoneField, '12345');
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(
      find.text('أدخل رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01).'),
      findsOneWidget,
    );
    expect(save, findsOneWidget);

    await tester.enterText(phoneField, '٠١٠١٢٣٤٥٦٧٨');
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(save, findsNothing);
    expect(find.text('تأكيد وإرسال الطلب'), findsOneWidget);
    final auth = tester
        .element(find.byType(CheckoutInvoiceScreen))
        .read<AuthProvider>();
    expect((auth as _SignedInAuth).lastSavedPhone, '01012345678');
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'a new customer registers the phone and the address in one window',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      savedAddresses = [];
      final cart = CartProvider()..addProduct(_product);
      addTearDown(cart.dispose);
      await tester.pumpWidget(
        _signedInCheckout(cart, ministryName: '', phone: ''),
      );
      await tester.pumpAndSettle();
      expect(
        find.text('سجّل رقم موبايلك وعنوان التوصيل لإرسال الطلب.'),
        findsOneWidget,
      );
      await tester.tap(find.text('أكمل بياناتك لإرسال الطلب'));
      await tester.pumpAndSettle();
      expect(
        find.text(
          'لا يمكن إرسال الطلب قبل تسجيل رقم موبايلك وعنوان التوصيل، '
          'ليصل إليك المندوب ويتواصل معك.',
        ),
        findsOneWidget,
      );
      if (const bool.fromEnvironment('VOLT_SHOTS')) {
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('volt_shots/details_empty.png'),
        );
      }

      final save = find.byKey(const ValueKey('complete-details-save'));
      await tester.enterText(
        find.byKey(const ValueKey('complete-details-phone')),
        '01012345678',
      );
      await tester.tap(save);
      await tester.pumpAndSettle();
      expect(find.text('حدد مكان التوصيل على الخريطة.'), findsOneWidget);
      if (const bool.fromEnvironment('VOLT_SHOTS')) {
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('volt_shots/details_no_address.png'),
        );
      }

      // What the map window does once the customer confirms the pin.
      cart.setDeliveryLocation(
        address: 'شارع الاختبار، الحي الثالث',
        latitude: 30.02,
        longitude: 31.72,
      );
      await tester.pumpAndSettle();
      expect(find.text('حدد مكان التوصيل على الخريطة.'), findsNothing);
      if (const bool.fromEnvironment('VOLT_SHOTS')) {
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('volt_shots/details_done.png'),
        );
      }
      await tester.tap(save);
      await tester.pumpAndSettle();
      expect(save, findsNothing);
      expect(
        find.text('تم حفظ بياناتك. راجع الإجمالي ثم أكّد الطلب.'),
        findsOneWidget,
      );
      expect(find.text('تأكيد وإرسال الطلب'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('the address row opens the map over the details window', (
    tester,
  ) async {
    savedAddresses = [];
    final cart = CartProvider()..addProduct(_product);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      _signedInCheckout(cart, ministryName: '', phone: ''),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('checkout-banner-details-btn')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('complete-details-address')));
    await tester.pumpAndSettle();
    expect(find.text('© OpenStreetMap contributors'), findsOneWidget);
  });

  testWidgets('cart quantities and payment options fit at large text size', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 680);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final cart = CartProvider()
      ..addProduct(_product, quantity: 10, options: {'الحجم': 'كبير'});
    addTearDown(cart.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AuthProvider>(create: (_) => _GuestAuth()),
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _CheckoutCatalog(),
          ),
          ChangeNotifierProvider<CartProvider>.value(value: cart),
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
          home: const CheckoutInvoiceScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('الحجم: كبير'), findsOneWidget);
    final increase = find.byTooltip('زيادة كمية ${_product.name}');
    expect(tester.getSize(increase).width, 44);
    await tester.tap(increase);
    await tester.pumpAndSettle();
    expect(cart.itemCount, 11);
    expect(find.text('140.25 ج.م'), findsOneWidget);

    final card = find.text('بطاقة بنكية (فيزا / ماستر)');
    await tester.scrollUntilVisible(card.hitTestable(), 120);
    await tester.pumpAndSettle();
    await tester.tap(card.hitTestable());
    await tester.pumpAndSettle();
    expect(find.text('دفع آمن'), findsOneWidget);
    expect(find.textContaining('جيديا'), findsNothing);
    expect(find.text('تسجيل الدخول للمتابعة'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('selecting InstaPay or Vodafone Cash shows platform transfer details', (
    tester,
  ) async {
    final cart = CartProvider()..addProduct(_product, quantity: 1);
    addTearDown(cart.dispose);
    var loads = 0;
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AuthProvider>(create: (_) => _GuestAuth()),
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _CheckoutCatalog(),
          ),
          ChangeNotifierProvider<CartProvider>.value(value: cart),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (_, page) =>
              Directionality(textDirection: TextDirection.rtl, child: page!),
          home: CheckoutInvoiceScreen(
            loadTransferInfo: () async {
              loads++;
              return (
                instapayHandle: 'sangoub@instapay',
                instapayLink: Uri.parse('https://ipn.eg/S/sangoub/instapay/'),
                walletPhone: '01012345678',
                accountName: 'سنجوب لتكنولوجيا التوصيل',
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final instapay = find.text('إنستاباي (InstaPay)');
    await tester.ensureVisible(instapay);
    await tester.pumpAndSettle();
    await tester.tap(instapay);
    await tester.pumpAndSettle();

    expect(loads, 1);
    expect(find.byKey(const ValueKey('checkout-transfer-info')), findsOneWidget);
    expect(find.text('باسم: سنجوب لتكنولوجيا التوصيل'), findsOneWidget);
    expect(find.text('sangoub@instapay'), findsOneWidget);
    expect(find.byKey(const ValueKey('checkout-open-instapay-link')), findsOneWidget);

    final wallet = find.text('فودافون كاش ومحافظ');
    await tester.ensureVisible(wallet);
    await tester.pumpAndSettle();
    await tester.tap(wallet);
    await tester.pumpAndSettle();

    // Cached once for platform transfer accounts, no duplicate request.
    expect(loads, 1);
    expect(find.text('باسم: سنجوب لتكنولوجيا التوصيل'), findsOneWidget);
    expect(find.text('01012345678'), findsOneWidget);
    expect(find.byKey(const ValueKey('checkout-copy-wallet')), findsOneWidget);
  });

  testWidgets('unconfigured InstaPay and Vodafone Cash are hidden', (
    tester,
  ) async {
    final cart = CartProvider()..addProduct(_product, quantity: 1);
    addTearDown(cart.dispose);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<AuthProvider>(create: (_) => _GuestAuth()),
          ChangeNotifierProvider<CatalogProvider>(
            create: (_) => _CheckoutCatalog(),
          ),
          ChangeNotifierProvider<CartProvider>.value(value: cart),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          builder: (_, page) =>
              Directionality(textDirection: TextDirection.rtl, child: page!),
          home: CheckoutInvoiceScreen(
            loadTransferInfo: () async => (
              instapayHandle: null,
              instapayLink: null,
              walletPhone: null,
              accountName: null,
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('غير مسجّل'), findsNothing);

    expect(find.text('نقدًا عند الاستلام (كاش)'), findsOneWidget);
    expect(find.text('إنستاباي (InstaPay)'), findsNothing);
    expect(find.text('فودافون كاش ومحافظ'), findsNothing);
    expect(find.byKey(const ValueKey('checkout-transfer-info')), findsNothing);
  });
}
