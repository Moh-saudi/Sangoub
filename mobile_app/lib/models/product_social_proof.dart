import 'product_model.dart';

/// Activity shown on a product: people viewing it now, orders today and a
/// free-delivery quantity. Real figures are not wired yet; until they are,
/// only builds made with --dart-define=SANGOUB_DEMO_SOCIAL_PROOF=true show
/// demo figures, so store builds never display invented numbers.
class ProductSocialProof {
  const ProductSocialProof({
    this.viewers,
    this.soldToday,
    this.freeDeliveryQuantity,
  });

  static const none = ProductSocialProof();
  static const demoEnabled = bool.fromEnvironment('SANGOUB_DEMO_SOCIAL_PROOF');

  /// Below these the line is hidden: "1 viewing" or "ordered once" reads
  /// as a quiet product, not a popular one.
  static const minViewers = 2;
  static const minSoldToday = 3;

  final int? viewers;
  final int? soldToday;
  final int? freeDeliveryQuantity;

  int? get visibleViewers =>
      viewers != null && viewers! >= minViewers ? viewers : null;
  int? get visibleSoldToday =>
      soldToday != null && soldToday! >= minSoldToday ? soldToday : null;
  int? get visibleFreeDelivery =>
      freeDeliveryQuantity != null && freeDeliveryQuantity! > 1
      ? freeDeliveryQuantity
      : null;

  bool get isEmpty =>
      visibleViewers == null &&
      visibleSoldToday == null &&
      visibleFreeDelivery == null;

  /// The figures the app shows today: demo ones in demo builds, none in
  /// store builds.
  static ProductSocialProof current(ProductModel product, DateTime now) =>
      demoEnabled ? demo(product, now) : none;

  /// Demo figures that behave plausibly: each product keeps its own level,
  /// viewers drift by one every 20 seconds, and orders build up through the
  /// day from 7 am to 10 pm.
  static ProductSocialProof demo(ProductModel product, DateTime now) {
    final seed = _hash(product.id);
    final slot = now.millisecondsSinceEpoch ~/ 20000;
    final drift = _hash('${product.id}:$slot') % 3 - 1;
    final viewers = 2 + seed % 7 + drift;
    final dayShare = ((now.hour - 7) + now.minute / 60).clamp(0, 15) / 15;
    final soldToday = (dayShare * (4 + seed % 22)).round();
    final freeDelivery = seed % 3 != 0
        ? null
        : product.price < 25
        ? 6
        : product.price < 60
        ? 4
        : 2;
    return ProductSocialProof(
      viewers: viewers,
      soldToday: soldToday,
      freeDeliveryQuantity: freeDelivery,
    );
  }

  static int _hash(String value) {
    var hash = 0x811c9dc5;
    for (final unit in value.codeUnits) {
      hash = ((hash ^ unit) * 0x01000193) & 0xffffffff;
    }
    return hash;
  }
}

/// "قطعة واحدة", "قطعتين", "3 قطع", "11 قطعة".
String arabicPieces(int count) => switch (count) {
  1 => 'قطعة واحدة',
  2 => 'قطعتين',
  >= 3 && <= 10 => '$count قطع',
  _ => '$count قطعة',
};

/// "مرة واحدة", "مرتين", "6 مرات", "12 مرة".
String arabicTimes(int count) => switch (count) {
  1 => 'مرة واحدة',
  2 => 'مرتين',
  >= 3 && <= 10 => '$count مرات',
  _ => '$count مرة',
};
