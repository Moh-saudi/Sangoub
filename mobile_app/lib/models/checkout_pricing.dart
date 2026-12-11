double roundMoney(double value) => (value * 100).roundToDouble() / 100;

// Matches calculateServiceFee in src/utils/orderCalculations.ts.
double calculateServiceFee(double subtotal) {
  if (subtotal <= 0) return 0;
  return roundMoney(subtotal * .04).clamp(4.90, 16.50);
}

class CheckoutPricing {
  final double subtotal;
  final double deliveryFee;
  final double discount;
  final double tip;
  final double additionalTax;
  final double includedTax;
  final double total;
  final double? recordedServiceFee;

  /// The zone that priced delivery, when the server priced it by zone.
  final String? deliveryZoneName;

  const CheckoutPricing({
    required this.subtotal,
    required this.deliveryFee,
    required this.total,
    this.discount = 0,
    this.tip = 0,
    this.additionalTax = 0,
    this.includedTax = 0,
    this.recordedServiceFee,
    this.deliveryZoneName,
  });

  factory CheckoutPricing.estimate({
    required double subtotal,
    required double deliveryFee,
    double discount = 0,
    String? deliveryZoneName,
  }) {
    final serviceFee = calculateServiceFee(subtotal);
    return CheckoutPricing(
      subtotal: subtotal,
      deliveryFee: deliveryFee,
      discount: discount,
      recordedServiceFee: serviceFee,
      deliveryZoneName: deliveryZoneName,
      total: roundMoney(
        (subtotal - discount).clamp(0, double.infinity) +
            deliveryFee +
            serviceFee,
      ),
    );
  }

  static double? number(dynamic value) {
    final parsed = value is num
        ? value.toDouble()
        : double.tryParse(value?.toString() ?? '');
    return parsed != null && parsed.isFinite ? parsed : null;
  }

  factory CheckoutPricing.fromMap(Map<String, dynamic> data) => CheckoutPricing(
    subtotal: number(data['subtotal']) ?? 0,
    deliveryFee: number(data['deliveryFee'] ?? data['delivery_fee']) ?? 0,
    discount: number(data['discount']) ?? 0,
    tip: number(data['tip']) ?? 0,
    additionalTax: number(data['additionalTax'] ?? data['additional_tax']) ?? 0,
    includedTax: number(data['includedTax'] ?? data['included_tax']) ?? 0,
    recordedServiceFee: number(data['serviceFee'] ?? data['service_fee']),
    total: number(data['total'] ?? data['total_amount']) ?? 0,
    deliveryZoneName: _zoneName(data['deliveryZone']),
  );

  static String? _zoneName(Object? zone) {
    final name = zone is Map ? zone['name'] : null;
    return name is String && name.trim().isNotEmpty ? name.trim() : null;
  }

  double get _remainingCharges => roundMoney(
    total -
        (subtotal - discount).clamp(0, double.infinity) -
        deliveryFee -
        tip -
        additionalTax,
  );

  // Older orders persist the fee inside total_amount without a separate column.
  // Identify it only when the actual charged remainder matches the web rule.
  // Never add today's fee to an order's recorded total.
  double get serviceFee {
    if (recordedServiceFee != null) return recordedServiceFee!;
    final expected = calculateServiceFee(subtotal);
    return (_remainingCharges - expected).abs() < .005 ? expected : 0;
  }

  double get otherFees =>
      roundMoney(_remainingCharges - serviceFee).clamp(0, double.infinity);
}
