import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/checkout_pricing.dart';
import 'package:sangoub_customer_app/models/order_model.dart';

void main() {
  test('web fee limits, rounding and options subtotal match the cart', () {
    for (final entry in <double, double>{
      0: 0,
      5: 4.9,
      122.5: 4.9,
      122.63: 4.91,
      200: 8,
      412.5: 16.5,
      1000: 16.5,
    }.entries) {
      expect(calculateServiceFee(entry.key), entry.value);
    }
    final cart = CheckoutPricing.estimate(subtotal: 5, deliveryFee: 8);
    expect(cart.total, 17.9);
    expect(cart.otherFees, 0);
    final discounted = CheckoutPricing.estimate(
      subtotal: 200,
      deliveryFee: 8,
      discount: 200,
    );
    expect(discounted.serviceFee, 8);
    expect(discounted.total, 16);
  });

  test(
    'saved totals stay authoritative and old orders do not acquire new fees',
    () {
      final old = CheckoutPricing.fromMap({
        'subtotal': 5,
        'delivery_fee': 8,
        'total_amount': 13,
      });
      expect(old.serviceFee, 0);
      expect(old.total, 13);
      final webOrder = CheckoutPricing.fromMap({
        'subtotal': '5.00',
        'delivery_fee': '8.00',
        'total_amount': '17.90',
      });
      expect(webOrder.serviceFee, 4.9);
      expect(webOrder.otherFees, 0);
      final unknown = CheckoutPricing.fromMap({
        'subtotal': 5,
        'deliveryFee': 8,
        'total': 16,
      });
      expect(unknown.serviceFee, 0);
      expect(unknown.otherFees, 3);
    },
  );

  test(
    'discounts, tips and added VAT are excluded from the service fee remainder',
    () {
      final saved = OrderModel.fromMap({
        'subtotal': 200,
        'delivery_fee': 8,
        'discount': 20,
        'tip': 5,
        'additional_tax': 25.2,
        'included_tax': 0,
        'total_amount': 226.2,
      });
      expect(saved.pricing.serviceFee, 8);
      expect(saved.pricing.otherFees, 0);
      expect(saved.copyWith().pricing.total, 226.2);
      expect(saved.copyWith().pricing.additionalTax, 25.2);
      final included = OrderModel.fromMap({
        'subtotal': 114,
        'deliveryFee': 10,
        'serviceFee': 4.9,
        'includedTax': 14,
        'additionalTax': 0,
        'total': 128.9,
      });
      expect(included.pricing.otherFees, 0);
      expect(included.copyWith().pricing.includedTax, 14);
      expect(included.copyWith().pricing.serviceFee, 4.9);
    },
  );
}
