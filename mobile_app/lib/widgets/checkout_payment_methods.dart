import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/constants/colors.dart';
import '../core/services/api_service.dart';

class CheckoutPaymentMethods extends StatefulWidget {
  const CheckoutPaymentMethods({
    super.key,
    required this.selectedMethod,
    required this.onChanged,
    this.transferInfo,
    this.transferLoading = false,
  });

  final String selectedMethod;
  final ValueChanged<String>? onChanged;
  final StoreTransferInfo? transferInfo;
  final bool transferLoading;

  @override
  State<CheckoutPaymentMethods> createState() => _CheckoutPaymentMethodsState();
}

class _CheckoutPaymentMethodsState extends State<CheckoutPaymentMethods> {
  String? _copiedField;
  Timer? _copyReset;

  @override
  void dispose() {
    _copyReset?.cancel();
    super.dispose();
  }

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

  Future<void> _copy(String value, String field) async {
    try {
      await Clipboard.setData(ClipboardData(text: value));
      if (!mounted) return;
      _copyReset?.cancel();
      setState(() => _copiedField = field);
      _copyReset = Timer(const Duration(seconds: 2), () {
        if (mounted && _copiedField == field) {
          setState(() => _copiedField = null);
        }
      });
    } on Exception {
      // Clipboard may be unavailable on restricted platforms.
    }
  }

  @override
  Widget build(BuildContext context) {
    final showTransferPanel =
        (widget.selectedMethod == 'vodafone_cash' ||
            widget.selectedMethod == 'instapay') &&
        (widget.transferLoading || widget.transferInfo != null);
    return Column(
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
        if (showTransferPanel) ...[
          const SizedBox(height: 8),
          _transferDetailsBox(),
        ],
      ],
    );
  }

  Widget _transferDetailsBox() {
    final isInstapay = widget.selectedMethod == 'instapay';
    final info = widget.transferInfo;
    final wallet = info?.walletPhone;
    final handle = info?.instapayHandle;
    final link = info?.instapayLink;
    final accountName = info?.accountName;

    return Container(
      key: const ValueKey('checkout-transfer-info'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
      decoration: BoxDecoration(
        color: AppColors.surfaceMuted,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppColors.primary.withValues(alpha: .30)),
      ),
      child: widget.transferLoading
          ? Row(
              children: [
                const SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'جارٍ تحميل بيانات التحويل المسجّلة…',
                    style: _text(11, color: AppColors.textSecondary),
                  ),
                ),
              ],
            )
          : isInstapay
          ? (handle != null || link != null
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        'بيانات التحويل عبر إنستاباي (InstaPay)',
                        style: _text(11, weight: FontWeight.w800),
                      ),
                      if (accountName != null && accountName.isNotEmpty)
                        Text(
                          'باسم: $accountName',
                          style: _text(10, color: AppColors.textSecondary),
                        ),
                      if (handle != null) ...[
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            Expanded(
                              child: Directionality(
                                textDirection: TextDirection.ltr,
                                child: SelectableText(
                                  handle,
                                  style: _text(
                                    13,
                                    weight: FontWeight.w800,
                                    color: AppColors.navy,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            OutlinedButton.icon(
                              key: const ValueKey('checkout-copy-instapay'),
                              onPressed: () => _copy(handle, 'instapay'),
                              style: OutlinedButton.styleFrom(
                                visualDensity: VisualDensity.compact,
                                foregroundColor: AppColors.navy,
                                side: const BorderSide(color: AppColors.border),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 4,
                                ),
                              ),
                              icon: Icon(
                                _copiedField == 'instapay'
                                    ? Icons.check_rounded
                                    : Icons.copy_outlined,
                                size: 14,
                              ),
                              label: Text(
                                _copiedField == 'instapay' ? 'تم النسخ' : 'نسخ',
                                style: _text(10.5, weight: FontWeight.w700),
                              ),
                            ),
                          ],
                        ),
                      ],
                      if (link != null) ...[
                        const SizedBox(height: 6),
                        Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: TextButton.icon(
                            key: const ValueKey('checkout-open-instapay-link'),
                            onPressed: () => launchUrl(
                              link,
                              mode: LaunchMode.externalApplication,
                            ),
                            style: TextButton.styleFrom(
                              visualDensity: VisualDensity.compact,
                              foregroundColor: AppColors.primary,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 2,
                              ),
                            ),
                            icon: const Icon(
                              Icons.open_in_new_rounded,
                              size: 14,
                            ),
                            label: Text(
                              'فتح رابط إنستاباي',
                              style: _text(
                                11,
                                weight: FontWeight.w800,
                                color: AppColors.primary,
                              ),
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: 4),
                      Text(
                        'بعد تأكيد الطلب، ارفع صورة إيصال التحويل من صفحة متابعة الطلب.',
                        style: _text(10, color: AppColors.textSecondary),
                      ),
                    ],
                  )
                : Text(
                    'بيانات إنستاباي غير مسجّلة في لوحة التحكم بعد. يمكنك اختيار الدفع نقدًا أو التواصل مع الدعم.',
                    style: _text(10.5, color: AppColors.textSecondary),
                  ))
          : (wallet != null
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        'رقم التحويل (فودافون كاش / محفظة)',
                        style: _text(11, weight: FontWeight.w800),
                      ),
                      if (accountName != null && accountName.isNotEmpty)
                        Text(
                          'باسم: $accountName',
                          style: _text(10, color: AppColors.textSecondary),
                        ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Expanded(
                            child: Directionality(
                              textDirection: TextDirection.ltr,
                              child: SelectableText(
                                wallet,
                                style: _text(
                                  13.5,
                                  weight: FontWeight.w800,
                                  color: AppColors.navy,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          OutlinedButton.icon(
                            key: const ValueKey('checkout-copy-wallet'),
                            onPressed: () => _copy(wallet, 'wallet'),
                            style: OutlinedButton.styleFrom(
                              visualDensity: VisualDensity.compact,
                              foregroundColor: AppColors.navy,
                              side: const BorderSide(color: AppColors.border),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 4,
                              ),
                            ),
                            icon: Icon(
                              _copiedField == 'wallet'
                                  ? Icons.check_rounded
                                  : Icons.copy_outlined,
                              size: 14,
                            ),
                            label: Text(
                              _copiedField == 'wallet' ? 'تم النسخ' : 'نسخ',
                              style: _text(10.5, weight: FontWeight.w700),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'بعد تأكيد الطلب، ارفع صورة إيصال التحويل من صفحة متابعة الطلب.',
                        style: _text(10, color: AppColors.textSecondary),
                      ),
                    ],
                  )
                : Text(
                    'رقم المحفظة غير مسجّل في لوحة التحكم بعد. يمكنك اختيار الدفع نقدًا أو التواصل مع الدعم.',
                    style: _text(10.5, color: AppColors.textSecondary),
                  )),
    );
  }

  Widget _paymentRow(
    String id,
    String title, {
    IconData? icon,
    String? asset,
    String? detail,
  }) {
    final selected = widget.selectedMethod == id;
    final enabled = widget.onChanged != null;
    return Semantics(
      checked: selected,
      inMutuallyExclusiveGroup: true,
      enabled: enabled,
      child: Material(
        color: selected ? AppColors.primaryContainer : AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: !enabled ? null : () => widget.onChanged!(id),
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
