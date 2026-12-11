import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/services/delivery_service_coverage.dart';

/// A fair-price gauge: the zone's usual range for this trip with a marker for
/// the expected price, or for the courier's offer once it arrives.
class VoltFareGuide extends StatelessWidget {
  const VoltFareGuide({super.key, required this.fare, this.offer});

  final DeliveryFareQuote fare;
  final double? offer;

  static const _amber = Color(0xFFB45309);
  static const _routeColor = Color(0xFF08766B);
  static const _ink = Color(0xFF0F172A);
  static const _muted = Color(0xFF64748B);

  static String money(double amount) => amount == amount.roundToDouble()
      ? amount.toStringAsFixed(0)
      : amount.toStringAsFixed(2);

  @override
  Widget build(BuildContext context) {
    final offer = this.offer;
    final value = offer ?? fare.fee;
    final high = offer != null && offer > fare.max;
    final low = offer != null && offer < fare.min;
    final accent = high ? _amber : _routeColor;
    final span = fare.max - fare.min;
    final position = span <= 0
        ? 0.5
        : ((value - fare.min) / span).clamp(0.0, 1.0);
    final small = GoogleFonts.cairo(
      fontSize: 11.5,
      fontWeight: FontWeight.w700,
      color: _muted,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    final String note;
    if (offer == null) {
      note =
          'محسوب من مسافة المشوار وأسعار ${fare.zoneName}. المندوب يرسل سعره وتقارنه هنا قبل الموافقة.';
    } else if (high) {
      note =
          'العرض أعلى من المعتاد في ${fare.zoneName} بـ ${money(offer - fare.max)} ج.م. يمكنك رفضه وطلب عرض آخر.';
    } else if (low) {
      note = 'العرض أقل من المعتاد في ${fare.zoneName}.';
    } else {
      note = 'العرض ضمن السعر المعتاد في ${fare.zoneName}.';
    }

    return Semantics(
      container: true,
      label: offer == null
          ? 'السعر المتوقع ${money(fare.fee)} جنيه، والمعتاد من ${money(fare.min)} إلى ${money(fare.max)}'
          : 'عرض المندوب ${money(offer)} جنيه، والمعتاد من ${money(fare.min)} إلى ${money(fare.max)}',
      child: ExcludeSemantics(
        child: Container(
          key: const Key('volt-fare-guide'),
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          decoration: BoxDecoration(
            color: high ? const Color(0xFFFFFBEB) : const Color(0xFFEFF8F6),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: Text(
                      offer == null ? 'السعر المتوقع للمشوار' : 'عرض المندوب',
                      style: GoogleFonts.cairo(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: _ink,
                      ),
                    ),
                  ),
                  Text(
                    '${money(value)} ج.م',
                    style: GoogleFonts.cairo(
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                      color: accent,
                      height: 1.1,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              SizedBox(
                height: 18,
                child: LayoutBuilder(
                  builder: (context, box) {
                    const knob = 18.0;
                    final width = box.maxWidth;
                    final center = knob / 2 + (width - knob) * position;
                    return Stack(
                      children: [
                        PositionedDirectional(
                          start: 0,
                          end: 0,
                          top: 6,
                          height: 6,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(3),
                              border: Border.all(
                                color: accent.withValues(alpha: .25),
                              ),
                            ),
                          ),
                        ),
                        PositionedDirectional(
                          start: 0,
                          width: center,
                          top: 6,
                          height: 6,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: accent.withValues(alpha: .4),
                              borderRadius: BorderRadius.circular(3),
                            ),
                          ),
                        ),
                        PositionedDirectional(
                          start: center - knob / 2,
                          top: 0,
                          width: knob,
                          height: knob,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: accent,
                              shape: BoxShape.circle,
                              border: Border.all(color: Colors.white, width: 3),
                            ),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
              const SizedBox(height: 4),
              Row(
                children: [
                  Text('${money(fare.min)} ج.م', style: small),
                  const Spacer(),
                  Text('${money(fare.max)} ج.م', style: small),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                note,
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  height: 1.55,
                  color: high ? _amber : _muted,
                  fontWeight: high ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
