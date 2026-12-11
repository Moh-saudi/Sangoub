import 'dart:async';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../models/product_model.dart';
import '../models/product_social_proof.dart';

typedef SocialProofSource =
    ProductSocialProof Function(ProductModel product, DateTime now);

/// Live activity under the price: viewers now, orders today, and progress
/// towards free delivery for the chosen quantity.
class ProductSocialProofBar extends StatefulWidget {
  const ProductSocialProofBar({
    super.key,
    required this.product,
    required this.quantity,
    this.source = ProductSocialProof.current,
    this.clock = DateTime.now,
  });

  final ProductModel product;
  final int quantity;
  final SocialProofSource source;
  final DateTime Function() clock;

  @override
  State<ProductSocialProofBar> createState() => _ProductSocialProofBarState();
}

class _ProductSocialProofBarState extends State<ProductSocialProofBar> {
  static const _live = Color(0xFFE11D48);
  static const _hot = Color(0xFFEA580C);
  static const _green = Color(0xFF047857);
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 20), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  TextStyle _style(Color color, {double size = 12}) => GoogleFonts.cairo(
    fontSize: size,
    fontWeight: FontWeight.w800,
    color: color,
    height: 1.35,
  );

  @override
  Widget build(BuildContext context) {
    final proof = widget.source(widget.product, widget.clock());
    if (proof.isEmpty) return const SizedBox.shrink();
    final viewers = proof.visibleViewers;
    final sold = proof.visibleSoldToday;
    final freeAt = proof.visibleFreeDelivery;
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          if (viewers != null || sold != null)
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (viewers != null)
                  _pill(
                    key: const Key('social-viewers'),
                    color: _live,
                    leading: const _PulsingDot(color: _live),
                    label: 'يشاهده الآن $viewers',
                  ),
                if (sold != null)
                  _pill(
                    key: const Key('social-sold'),
                    color: _hot,
                    leading: const Icon(
                      Icons.local_fire_department_rounded,
                      size: 15,
                      color: _hot,
                    ),
                    label: 'طُلب ${arabicTimes(sold)} اليوم',
                  ),
              ],
            ),
          if (freeAt != null) _freeDelivery(freeAt),
        ],
      ),
    );
  }

  Widget _pill({
    required Key key,
    required Color color,
    required Widget leading,
    required String label,
  }) => DecoratedBox(
    key: key,
    decoration: BoxDecoration(
      color: color.withValues(alpha: .08),
      borderRadius: BorderRadius.circular(999),
    ),
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 6,
        children: [
          leading,
          Text(label, style: _style(color)),
        ],
      ),
    ),
  );

  Widget _freeDelivery(int freeAt) {
    final quantity = widget.quantity.clamp(0, freeAt);
    final remaining = freeAt - quantity;
    final reached = remaining == 0;
    return Container(
      key: const Key('social-free-delivery'),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
      decoration: BoxDecoration(
        color: const Color(0xFFECFDF5),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFA7F3D0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          Row(
            spacing: 8,
            children: [
              Icon(
                reached
                    ? Icons.check_circle_rounded
                    : Icons.local_shipping_rounded,
                color: _green,
                size: 20,
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'توصيل مجاني عند طلب ${arabicPieces(freeAt)}',
                      style: _style(_green, size: 13),
                    ),
                    Text(
                      reached
                          ? 'كميتك تكفي للتوصيل المجاني'
                          : 'أضف ${arabicPieces(remaining)} لتحصل عليه',
                      style: _style(AppColors.textSecondary, size: 11),
                    ),
                  ],
                ),
              ),
            ],
          ),
          Semantics(
            label: 'تقدمك نحو التوصيل المجاني: $quantity من $freeAt',
            child: ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: LinearProgressIndicator(
                value: quantity / freeAt,
                minHeight: 6,
                backgroundColor: const Color(0xFFD1FAE5),
                color: _green,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A live-indicator dot that breathes, or stays still when the person has
/// asked for reduced motion.
class _PulsingDot extends StatefulWidget {
  const _PulsingDot({required this.color});

  final Color color;

  @override
  State<_PulsingDot> createState() => _PulsingDotState();
}

class _PulsingDotState extends State<_PulsingDot>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final still = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (still) {
      _controller.stop();
    } else if (!_controller.isAnimating) {
      _controller.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: 12,
    child: Center(
      child: FadeTransition(
        opacity: Tween<double>(begin: 1, end: .35).animate(_controller),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: widget.color,
            shape: BoxShape.circle,
          ),
          child: const SizedBox.square(dimension: 8),
        ),
      ),
    ),
  );
}
