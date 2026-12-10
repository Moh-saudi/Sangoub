import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/api_service.dart';

void main() {
  const session = '00000000-0000-4000-8000-000000000001';

  test('opens the hosted Geidea session directly without a bridge page', () {
    final uri = ApiService.geideaCheckoutUri(
      sessionId: session,
      redirectUrl: 'https://www.merchant.geidea.net/hpp/checkout/?session',
    );
    expect(
      uri.toString(),
      'https://www.merchant.geidea.net/hpp/checkout/?$session',
    );
  });

  test('uses a trusted provider redirect when supplied', () {
    const redirect = 'https://www.merchant.geidea.net/hpp/checkout/?session';
    expect(
      ApiService.geideaCheckoutUri(redirectUrl: redirect).toString(),
      redirect,
    );
  });

  test('rejects invalid sessions and redirects outside Geidea', () {
    for (final redirect in [
      'http://www.merchant.geidea.net/pay',
      'https://merchant.geidea.net.attacker.example/pay',
      'https://attacker.example/merchant.geidea.net',
      'javascript:alert(1)',
      'https://user:pass@www.merchant.geidea.net/pay',
      'https://www.merchant.geidea.net:8443/pay',
    ]) {
      expect(ApiService.geideaCheckoutUri(redirectUrl: redirect), isNull);
      expect(
        ApiService.geideaCheckoutUri(
          sessionId: session,
          redirectUrl: redirect,
        )?.host,
        'www.merchant.geidea.net',
      );
    }
    for (final invalid in ['', '../pay', '$session&amount=1', 'session']) {
      expect(ApiService.geideaCheckoutUri(sessionId: invalid), isNull);
    }
  });
}
