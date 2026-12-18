import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/auth_email_status_service.dart';

void main() {
  const base = 'https://store.example.test';

  AuthEmailStatusService service(
    Future<http.Response> Function(http.Request request) handler,
  ) => AuthEmailStatusService(transport: MockClient(handler), baseUrl: base);

  test('sends the trimmed email with a same-origin header', () async {
    late http.Request seen;
    final status = await service((request) async {
      seen = request;
      return http.Response(jsonEncode({'registered': true}), 200);
    }).check('  known@example.com ');
    expect(status, EmailStatus.registered);
    expect(seen.url.toString(), '$base/api/auth/email-status');
    expect(seen.headers['Origin'], base);
    expect(jsonDecode(seen.body), {'email': 'known@example.com'});
  });

  test('reports an email without an account', () async {
    final status = await service(
      (_) async => http.Response(jsonEncode({'registered': false}), 200),
    ).check('nobody@example.com');
    expect(status, EmailStatus.unregistered);
  });

  test('turns the server limit into a message for the person', () async {
    final checker = service(
      (_) async => http.Response(
        jsonEncode({'error': 'انتظر قليلا'}),
        429,
        headers: {'content-type': 'application/json; charset=utf-8'},
      ),
    );
    await expectLater(
      checker.check('nobody@example.com'),
      throwsA(
        isA<EmailStatusLimitException>().having(
          (error) => error.message,
          'message',
          'انتظر قليلا',
        ),
      ),
    );
  });

  test('answers unknown when the check cannot run', () async {
    expect(
      await service((_) async => http.Response('oops', 503)).check('a@b.co'),
      EmailStatus.unknown,
    );
    expect(
      await service(
        (_) async => throw http.ClientException('offline'),
      ).check('a@b.co'),
      EmailStatus.unknown,
    );
  });
}
