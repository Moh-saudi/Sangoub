import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/payment_return_link.dart';

void main() {
  test('accepts the order reference from the app payment return only', () {
    const id = 'ab000000-0000-4000-8000-000000000004';
    const query = '?orderId=$id';
    expect(
      paymentReturnOrderId(
        Uri.parse('com.el7lm.sangoub://payment/return$query&status=paid'),
      ),
      id,
    );
    for (final link in [
      'https://sangoub.el7lm.com/api/geidea/return$query',
      'com.el7lm.sangoub://auth/callback$query',
      'com.el7lm.sangoub://payment/other$query',
      'com.el7lm.sangoub://payment/return?orderId=invalid',
      'com.el7lm.sangoub://payment/return$query&orderId=$id',
    ]) {
      expect(paymentReturnOrderId(Uri.parse(link)), isNull);
    }
  });
}
