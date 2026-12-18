import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/screens/auth/password_recovery_screen.dart';

import 'bundled_fonts.dart';

class _RecoveryAuth extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  final saved = <String>[];
  int cancellations = 0;

  @override
  Future<void> finishPasswordRecovery(String password) async =>
      saved.add(password);

  @override
  Future<void> cancelPasswordRecovery() async => cancellations++;
}

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets(
    'recovery saves only a matching new password and supports cancellation',
    (tester) async {
      final auth = _RecoveryAuth();
      await tester.pumpWidget(
        ChangeNotifierProvider<AuthProvider>.value(
          value: auth,
          child: const MaterialApp(home: PasswordRecoveryScreen()),
        ),
      );

      final save = find.text('حفظ كلمة المرور');
      final password = find.byType(TextFormField).first;
      final confirmation = find.byType(TextFormField).last;
      await tester.enterText(password, 'example-test-password');
      await tester.enterText(confirmation, 'does-not-match');
      await tester.tap(save);
      await tester.pump();
      expect(auth.saved, isEmpty);
      expect(find.text('كلمتا المرور غير متطابقتين.'), findsOneWidget);

      await tester.enterText(confirmation, 'example-test-password');
      await tester.tap(save);
      await tester.pumpAndSettle();
      expect(auth.saved, ['example-test-password']);

      await tester.tap(find.text('إلغاء'));
      await tester.pumpAndSettle();
      expect(auth.cancellations, 1);
    },
  );
}
