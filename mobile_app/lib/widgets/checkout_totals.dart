import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import '../core/constants/colors.dart';
import '../models/checkout_pricing.dart';

final _checkoutNumberFormat = NumberFormat('#,##0.##', 'en_US');

String formatCheckoutMoney(double value) =>
    '${_checkoutNumberFormat.format(value)} ج.م';

class CheckoutTotals extends StatefulWidget {
  const CheckoutTotals({
    super.key,
    required this.pricing,
    this.showHints = false,
    this.deliveryFeeKnown = true,
    this.deliveryTime = '',
    this.couponCode,
  });

  final CheckoutPricing pricing;
  final bool showHints;
  final bool deliveryFeeKnown;
  final String deliveryTime;
  final String? couponCode;

  @override
  State<CheckoutTotals> createState() => _CheckoutTotalsState();
}

class _CheckoutTotalsState extends State<CheckoutTotals> {
  String? _expanded;

  TextStyle _text({Color? color, FontWeight weight = FontWeight.w500}) =>
      GoogleFonts.cairo(
        fontSize: 11,
        fontWeight: weight,
        color: color ?? AppColors.textSecondary,
      );

  Widget _row(
    String label,
    String value, {
    String? hint,
    String? hintLabel,
    bool total = false,
  }) {
    final labelForHint = hintLabel ?? label;
    final expanded = _expanded == labelForHint;
    final hasHint = widget.showHints && hint != null;
    final labelText = Text(
      label,
      textAlign: TextAlign.start,
      style: total
          ? _text(color: AppColors.navy, weight: FontWeight.w800)
          : _text(),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(
            children: [
              Expanded(
                flex: 3,
                child: hasHint
                    ? Tooltip(
                        message: 'توضيح $labelForHint',
                        child: InkWell(
                          onTap: () => setState(
                            () => _expanded = expanded ? null : labelForHint,
                          ),
                          borderRadius: BorderRadius.circular(5),
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(minHeight: 25),
                            child: Row(
                              children: [
                                Flexible(child: labelText),
                                const SizedBox(width: 6),
                                Icon(
                                  Icons.info_outline_rounded,
                                  size: 14,
                                  color: expanded
                                      ? AppColors.primary
                                      : AppColors.textMuted,
                                ),
                              ],
                            ),
                          ),
                        ),
                      )
                    : labelText,
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 2,
                child: Text(
                  value,
                  textAlign: TextAlign.end,
                  style: _text(
                    color: total ? AppColors.primary : AppColors.navy,
                    weight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
        ),
        if (hasHint && expanded)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            margin: const EdgeInsets.only(bottom: 4),
            decoration: BoxDecoration(
              color: const Color(0xFFFFF7ED),
              border: Border.all(color: const Color(0xFFFED7AA)),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(hint, style: _text().copyWith(fontSize: 10)),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final pricing = widget.pricing;
    final money = formatCheckoutMoney;
    final freeDelivery =
        widget.showHints && widget.deliveryFeeKnown && pricing.deliveryFee == 0;
    final couponCode = widget.couponCode;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        _row('قيمة المنتجات', money(pricing.subtotal)),
        _row(
          freeDelivery ? 'توصيل مجاني' : 'رسوم التوصيل',
          freeDelivery
              ? 'مجانًا'
              : widget.deliveryFeeKnown
              ? money(pricing.deliveryFee)
              : 'تُحدد عند التأكيد',
          hintLabel: 'رسوم التوصيل',
          hint: [
            pricing.deliveryZoneName != null
                ? 'محسوبة حسب منطقتك (${pricing.deliveryZoneName}) والمسافة من المتجر.'
                : 'يحدد المتجر رسوم التوصيل.',
            if (widget.deliveryTime.isNotEmpty)
              'التوصيل المتوقع ${widget.deliveryTime}.',
          ].join(' '),
        ),
        if (pricing.serviceFee > 0 || widget.showHints)
          _row(
            'رسوم الخدمة',
            money(pricing.serviceFee),
            hint: '4٪ من قيمة المنتجات، بحد أدنى 4.90 وبحد أقصى 16.50 ج.م.',
          ),
        if (pricing.discount > 0)
          _row(
            couponCode == null ? 'الخصم' : 'خصم الكوبون ($couponCode)',
            '-${money(pricing.discount)}',
          ),
        if (pricing.additionalTax > 0)
          _row('ضريبة مضافة', money(pricing.additionalTax)),
        if (pricing.includedTax > 0)
          _row('ضريبة مشمولة في الأسعار', money(pricing.includedTax)),
        if (pricing.tip > 0) _row('الإكرامية', money(pricing.tip)),
        if (pricing.otherFees > 0) _row('رسوم أخرى', money(pricing.otherFees)),
        const Divider(height: 12, color: Color(0xFFE2E8F0)),
        _row(
          widget.deliveryFeeKnown ? 'الإجمالي المستحق' : 'الإجمالي قبل التوصيل',
          money(pricing.total),
          total: true,
        ),
      ],
    );
  }
}
