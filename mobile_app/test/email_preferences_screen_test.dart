import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';
import 'package:sangoub_customer_app/core/services/email_preferences_service.dart';
import 'package:sangoub_customer_app/screens/profile/email_preferences_screen.dart';

class _Signed extends Fake with ChangeNotifier implements AuthProvider {
  @override
  UserModel? get currentUser => null;
}

Widget _host(Widget child) => MultiProvider(
  providers: [
    ChangeNotifierProvider(create: (_) => CartProvider()),
    ChangeNotifierProvider<AuthProvider>(create: (_) => _Signed()),
    Provider(
      create: (_) =>
          CustomerShellController()
            ..attach(Object(), select: (_) {}, delivery: () async {}),
    ),
  ],
  child: MaterialApp(
    home: Directionality(textDirection: TextDirection.rtl, child: child),
  ),
);

void main() {
  testWidgets('loads the email choices and saves a change', (tester) async {
    final requests = <Map<String, dynamic>>[];
    var invoices = true;
    final client = MockClient((request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      requests.add(body);
      expect(request.headers['Authorization'], 'Bearer token-1');
      if (body['action'] == 'set-preferences') invoices = body['invoices'];
      return http.Response(
        jsonEncode({
          'email': 'sara@example.com',
          'invoices': invoices,
          'offers': true,
        }),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    });
    final service = EmailPreferencesService(
      transport: client,
      baseUrl: 'https://sangoub.el7lm.com',
      tokenProvider: () => 'token-1',
    );

    await tester.pumpWidget(_host(EmailPreferencesScreen(service: service)));
    await tester.pumpAndSettle();

    expect(find.text('تصل الرسائل إلى sara@example.com'), findsOneWidget);
    expect(find.text('فاتورة كل طلب'), findsOneWidget);
    final invoiceSwitch = find.byType(SwitchListTile).first;
    expect(tester.widget<SwitchListTile>(invoiceSwitch).value, isTrue);

    await tester.tap(invoiceSwitch);
    await tester.pumpAndSettle();

    expect(requests.last, {'action': 'set-preferences', 'invoices': false});
    expect(tester.widget<SwitchListTile>(invoiceSwitch).value, isFalse);
  });

  testWidgets('shows the server error and a retry', (tester) async {
    final service = EmailPreferencesService(
      transport: MockClient(
        (_) async => http.Response(
          jsonEncode({'error': 'انتهت الجلسة. سجّل الدخول مرة أخرى.'}),
          401,
          headers: {'content-type': 'application/json; charset=utf-8'},
        ),
      ),
      baseUrl: 'https://sangoub.el7lm.com',
      tokenProvider: () => 'token-1',
    );
    await tester.pumpWidget(_host(EmailPreferencesScreen(service: service)));
    await tester.pumpAndSettle();
    expect(find.text('انتهت الجلسة. سجّل الدخول مرة أخرى.'), findsOneWidget);
    expect(find.text('إعادة المحاولة'), findsOneWidget);
  });
}
