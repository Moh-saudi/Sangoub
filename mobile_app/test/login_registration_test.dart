import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/screens/auth/login_screen.dart';

import 'bundled_fonts.dart';

class _RegistrationAuth extends Fake
    with ChangeNotifier
    implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  ({String address, String floor, String room, String phone})? delivery;
  UserModel? _customer;

  @override
  UserModel? get currentUser => _customer;
  @override
  bool get isAuthenticated => _customer != null;
  @override
  bool get isLoading => false;
  @override
  String? get errorMessage => null;

  @override
  Future<bool> signUpWithEmailAndPassword({
    required String email,
    required String password,
    required String fullName,
    required String phone,
    String address = '',
    String floor = '',
    String room = '',
  }) async {
    delivery = (address: address, floor: floor, room: room, phone: phone);
    return false;
  }

  @override
  Future<void> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) async {
    _customer = UserModel(
      id: 'local-registration-test',
      name: 'عميل الاختبار',
      email: email,
      phone: delivery!.phone,
      ministryName: delivery!.address,
      floor: delivery!.floor,
      officeNumber: delivery!.room,
    );
    notifyListeners();
  }
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets(
    'registration submits delivery details and returns to original cart',
    (tester) async {
      tester.view.physicalSize = const Size(320, 720);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final auth = _RegistrationAuth();
      final cart = CartProvider()
        ..setDeliveryLocation(
          address: 'العنوان الأول',
          latitude: 30,
          longitude: 31,
        )
        ..addItem(
          id: 'product',
          name: 'صنف تجريبي',
          price: 12,
          storeId: 'store',
        );
      addTearDown(auth.dispose);
      addTearDown(cart.dispose);
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider<AuthProvider>.value(value: auth),
            ChangeNotifierProvider<CartProvider>.value(value: cart),
          ],
          child: MaterialApp(
            builder: (_, page) =>
                Directionality(textDirection: TextDirection.rtl, child: page!),
            home: Scaffold(
              body: Builder(
                builder: (context) => TextButton(
                  onPressed: () => Navigator.of(context).push<void>(
                    MaterialPageRoute(
                      builder: (routeContext) => LoginScreen(
                        checkoutRequired: true,
                        onAuthenticated: () async =>
                            Navigator.of(routeContext).pop(),
                      ),
                    ),
                  ),
                  child: const Text('السلة الأصلية'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('السلة الأصلية'));
      await tester.pumpAndSettle();
      final google = tester.getRect(find.text('Google'));
      final apple = tester.getRect(find.text('Apple'));
      expect((google.center.dy - apple.center.dy).abs(), lessThan(2));
      expect(find.textContaining('بالمتابعة فأنت توافق على'), findsOneWidget);
      await tester.tap(find.text('إنشاء حساب جديد').first);
      await tester.pumpAndSettle();

      Finder field(String label) => find.byKey(ValueKey('auth-field-$label'));
      Future<void> enter(String label, String value) async {
        final input = field(label);
        await tester.ensureVisible(input);
        await tester.enterText(input, value);
        await tester.pumpAndSettle();
      }

      expect(find.text('العنوان الأول'), findsOneWidget);
      await enter('الاسم بالكامل', 'عميل الاختبار');
      await enter(
        'رقم الهاتف / الواتساب (للتواصل وتأكيد الطلب)',
        '٠١٠١٢٣٤٥٦٧٨',
      );
      await enter('البريد الإلكتروني', 'registration@example.test');
      await enter('كلمة المرور', 'test-only-password');
      await enter('مكان التوصيل والشارع', ' ');
      final signUp = find.widgetWithText(FilledButton, 'إنشاء الحساب');
      await tester.ensureVisible(signUp);
      await tester.tap(signUp);
      await tester.pumpAndSettle();
      expect(auth.delivery, isNull);
      expect(find.text('أدخل اسم الشارع والحي للتوصيل.'), findsOneWidget);

      await enter('مكان التوصيل والشارع', 'شارع الاختبار، الحي الجديد');
      await enter('رقم الدور (اختياري)', ' 4 ');
      await enter('رقم الشقة/المكتب', ' 402 ');
      await tester.ensureVisible(signUp);
      await tester.tap(signUp);
      await tester.pumpAndSettle();
      expect(auth.delivery, isNull);
      expect(
        find.text('وافق على الشروط والأحكام وسياسة الخصوصية لإنشاء الحساب.'),
        findsOneWidget,
      );
      final terms = find.byKey(const ValueKey('auth-accept-terms'));
      await tester.ensureVisible(terms);
      await tester.tap(terms);
      await tester.pumpAndSettle();
      await tester.ensureVisible(signUp);
      await tester.tap(signUp);
      await tester.pumpAndSettle();
      expect(auth.delivery, (
        address: 'شارع الاختبار، الحي الجديد',
        floor: '4',
        room: '402',
        phone: '01012345678',
      ));
      expect(cart.selectedAddressLine, 'العنوان الأول');
      expect(find.textContaining('تحقق من بريدك الإلكتروني'), findsOneWidget);

      await enter('كلمة المرور', 'test-only-password');
      final signIn = find.widgetWithText(FilledButton, 'تسجيل الدخول');
      await tester.ensureVisible(signIn);
      await tester.tap(signIn);
      await tester.pumpAndSettle();
      expect(find.text('السلة الأصلية'), findsOneWidget);
      expect(cart.itemCount, 1);
      expect(cart.selectedAddressLine, 'شارع الاختبار، الحي الجديد');
      expect(cart.selectedLatitude, isNull);
      expect(tester.takeException(), isNull);
    },
    variant: const TargetPlatformVariant({
      TargetPlatform.android,
      TargetPlatform.iOS,
    }),
  );
}
