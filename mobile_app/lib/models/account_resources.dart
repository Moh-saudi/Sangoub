class CustomerCoupon {
  const CustomerCoupon({
    required this.code,
    required this.value,
    required this.percent,
    required this.minimum,
    this.title = '',
    this.description = '',
  });
  final String code, title, description;
  final double value, minimum;
  final bool percent;
  String get valueLabel =>
      '${value.toStringAsFixed(value == value.roundToDouble() ? 0 : 2)}${percent ? '%' : ' ج.م'}';
  String get summary => 'كود $code متاح ($valueLabel)';
  static CustomerCoupon? activeRow(Map<String, dynamic> row, DateTime now) {
    final start = DateTime.tryParse('${row['starts_at'] ?? ''}');
    final end = DateTime.tryParse('${row['expires_at'] ?? ''}');
    final limit = num.tryParse('${row['max_uses']}');
    final used = num.tryParse('${row['used_count']}') ?? 0;
    final code = '${row['code'] ?? ''}'.trim().toUpperCase();
    final value = num.tryParse('${row['value']}')?.toDouble();
    if (code.isEmpty ||
        value == null ||
        value <= 0 ||
        (start != null && start.isAfter(now)) ||
        (end != null && !end.isAfter(now)) ||
        (limit != null && used >= limit)) {
      return null;
    }
    return CustomerCoupon(
      code: code,
      value: value,
      percent: row['discount_type'] == 'percent',
      minimum: num.tryParse('${row['min_order']}')?.toDouble() ?? 0,
      title: '${row['title'] ?? code}',
      description: '${row['description'] ?? ''}',
    );
  }
}

class CustomerSavedCard {
  const CustomerSavedCard({
    required this.id,
    required this.holder,
    required this.brand,
    required this.last4,
    required this.month,
    required this.year,
    required this.isDefault,
  });
  final String id, holder, brand, last4, month, year;
  final bool isDefault;
  factory CustomerSavedCard.fromRow(Map<String, dynamic> row) =>
      CustomerSavedCard(
        id: '${row['id']}',
        holder: '${row['cardholder_name'] ?? ''}',
        brand: '${row['brand'] ?? 'card'}',
        last4: '${row['last4'] ?? ''}',
        month: '${row['expiry_month'] ?? ''}',
        year: '${row['expiry_year'] ?? ''}',
        isDefault: row['is_default'] == true,
      );
  static const brands = {
    'visa': 'فيزا',
    'mastercard': 'ماستركارد',
    'meeza': 'ميزة',
    'card': 'أخرى',
  };

  static bool validExpiry(String month, String year, DateTime now) {
    final m = int.tryParse(month);
    var y = int.tryParse(year);
    if (m == null || y == null || m < 1 || m > 12) return false;
    if (y < 100) y += 2000;
    return y <= now.year + 20 &&
        (y > now.year || (y == now.year && m >= now.month));
  }
}
