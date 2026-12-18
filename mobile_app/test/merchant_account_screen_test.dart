import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/screens/merchant/merchant_account_screen.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

class _MerchantAuth extends Fake with ChangeNotifier implements AuthProvider {
  bool signedOut = false;

  @override
  UserModel? get currentUser => UserModel(
    id: 'merchant',
    name: 'مدير المتجر',
    email: 'store@example.test',
    phone: '',
    role: UserRole.restaurant,
  );

  @override
  Future<void> signOut() async => signedOut = true;
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets(
    'a store account opens the dashboard in the browser and can sign out',
    (tester) async {
      tester.view.physicalSize = const Size(390, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final auth = _MerchantAuth();
      final opened = <Uri>[];
      addTearDown(auth.dispose);
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: auth,
          child: MaterialApp(
            debugShowCheckedModeBanner: false,
            builder: (_, page) =>
                Directionality(textDirection: TextDirection.rtl, child: page!),
            home: MerchantAccountScreen(
              opener: (url) async {
                opened.add(url);
                return true;
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(opened, [MerchantAccountScreen.dashboardUrl]);
      expect(find.text('هذا حساب متجر'), findsOneWidget);
      expect(find.text('store@example.test'), findsOneWidget);
      expect(find.text('فتح لوحة المتجر'), findsOneWidget);
      if (_shots) {
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('volt_shots/merchant_account.png'),
        );
      }
      await tester.tap(find.text('تسجيل الخروج والدخول بحساب عميل'));
      await tester.pumpAndSettle();
      expect(auth.signedOut, isTrue);
    },
  );
}
