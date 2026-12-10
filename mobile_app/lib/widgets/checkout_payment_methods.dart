import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';

class CheckoutPaymentMethods extends StatelessWidget {
  const CheckoutPaymentMethods({
    super.key,
    required this.selectedMethod,
    required this.onChanged,
  });

  final String selectedMethod;
  final ValueChanged<String>? onChanged;

  TextStyle _text(
    double size, {
    FontWeight weight = FontWeight.w400,
    Color color = AppColors.navy,
  }) => GoogleFonts.cairo(
    fontSize: size,
    height: 1.4,
    color: color,
    fontWeight: weight,
  );

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Row(
        children: [
          const Icon(
            Icons.credit_card_rounded,
            size: 16,
            color: AppColors.primary,
          ),
          const SizedBox(width: 6),
          Text('طريقة الدفع', style: _text(12, weight: FontWeight.w800)),
        ],
      ),
      const SizedBox(height: 6),
      _paymentRow(
        'cash',
        'نقدًا عند الاستلام (كاش)',
        icon: Icons.payments_outlined,
      ),
      const Divider(height: 1, color: AppColors.border),
      _paymentRow(
        'vodafone_cash',
        'فودافون كاش ومحافظ',
        asset: 'assets/icons/payment/vodafone cach.png',
      ),
      const Divider(height: 1, color: AppColors.border),
      _paymentRow(
        'instapay',
        'إنستاباي (InstaPay)',
        asset: 'assets/icons/payment/instapay.png',
      ),
      const Divider(height: 1, color: AppColors.border),
      _paymentRow(
        'geidea',
        'بطاقة بنكية (فيزا / ماستر)',
        asset: 'assets/icons/payment/visa--logo.png',
        detail: 'دفع آمن',
      ),
    ],
  );

  Widget _paymentRow(
    String id,
    String title, {
    IconData? icon,
    String? asset,
    String? detail,
  }) {
    final selected = selectedMethod == id;
    final enabled = onChanged != null;
    return Semantics(
      checked: selected,
      inMutuallyExclusiveGroup: true,
      enabled: enabled,
      child: Material(
        color: selected ? AppColors.primaryContainer : AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: !enabled ? null : () => onChanged!(id),
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
            child: Row(
              children: [
                Container(
                  width: id == 'geidea' ? 49 : 27,
                  height: 27,
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: id == 'cash'
                        ? const Color(0xFF059669)
                        : Colors.white,
                    border: Border.all(
                      color: id == 'cash'
                          ? Colors.transparent
                          : AppColors.border,
                    ),
                    borderRadius: BorderRadius.circular(7),
                  ),
                  child: asset != null
                      ? Image.asset(
                          asset,
                          fit: BoxFit.contain,
                          errorBuilder: (_, _, _) =>
                              const Icon(Icons.payment_outlined, size: 14),
                        )
                      : Icon(icon, size: 16, color: Colors.white),
                ),
                const SizedBox(width: 7),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: _text(11, weight: FontWeight.w700)),
                      if (detail != null)
                        Text(
                          detail,
                          style: _text(10, color: AppColors.textSecondary),
                        ),
                    ],
                  ),
                ),
                Container(
                  width: 13,
                  height: 13,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: selected ? AppColors.primary : Colors.white,
                    border: Border.all(
                      color: selected
                          ? AppColors.primary
                          : const Color(0xFFCBD5E1),
                    ),
                  ),
                  child: selected
                      ? const Center(
                          child: CircleAvatar(
                            radius: 2.5,
                            backgroundColor: Colors.white,
                          ),
                        )
                      : null,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
