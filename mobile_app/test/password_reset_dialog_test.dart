import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/services/auth_email_status_service.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/screens/auth/login_screen.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

class _ResetAuth extends Fake with ChangeNotifier implements AuthProvider {
  final sentTo = <String>[];

  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;
  @override
  UserModel? get currentUser => null;
  @override
  bool get isAuthenticated => false;
  @override
  bool get isLoading => false;
  @override
  String? get errorMessage => null;

  @override
  Future<void> sendPasswordResetEmail(String email) async => sentTo.add(email);
}

class _StatusStub extends AuthEmailStatusService {
  _StatusStub(this.answer);
  final EmailStatus answer;

  @override
  Future<EmailStatus> check(String email) async => answer;
}

Future<_ResetAuth> _openReset(
  WidgetTester tester,
  EmailStatus answer,
  String email,
) async {
  tester.view.physicalSize = const Size(390, 760);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  final auth = _ResetAuth();
  final cart = CartProvider();
  addTearDown(auth.dispose);
  addTearDown(cart.dispose);
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: auth),
        ChangeNotifierProvider<CartProvider>.value(value: cart),
      ],
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        builder: (_, page) =>
            Directionality(textDirection: TextDirection.rtl, child: page!),
        home: LoginScreen(emailStatusService: _StatusStub(answer)),
      ),
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.text('نسيت كلمة المرور؟'));
  await tester.pumpAndSettle();
  await tester.enterText(
    find.descendant(
      of: find.byType(AlertDialog),
      matching: find.byType(TextFormField),
    ),
    email,
  );
  await tester.tap(find.text('إرسال الرابط'));
  await tester.pumpAndSettle();
  return auth;
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('an unknown email stays in the dialog and offers sign-up', (
    tester,
  ) async {
    final auth = await _openReset(
      tester,
      EmailStatus.unregistered,
      'typo@gmial.com',
    );
    expect(auth.sentTo, isEmpty);
    expect(find.textContaining('لا يوجد حساب بهذا البريد'), findsOneWidget);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/reset_unregistered.png'),
      );
    }
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('إنشاء حساب جديد'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.text('typo@gmial.com'), findsOneWidget);
  });

  testWidgets('a known email gets the link and a clear sent notice', (
    tester,
  ) async {
    final auth = await _openReset(
      tester,
      EmailStatus.registered,
      'known@example.com',
    );
    expect(auth.sentTo, ['known@example.com']);
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.textContaining('تم إرسال رسالة إلى بريدك'), findsOneWidget);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/reset_sent.png'),
      );
    }
  });
}
