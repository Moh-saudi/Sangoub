import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import 'storefront_icon.dart';

class CustomerSettingsView extends StatelessWidget {
  const CustomerSettingsView({
    super.key,
    required this.notificationsOn,
    required this.onAccount,
    required this.onAddresses,
    required this.onCards,
    this.onNotificationsChanged,
    this.invoicesOn,
    this.offersOn,
    this.onInvoicesChanged,
    this.onOffersChanged,
    this.saving = '',
    this.onEmailRetry,
    this.onLogout,
  });

  final bool notificationsOn;
  final bool? invoicesOn, offersOn;
  final VoidCallback onAccount, onAddresses, onCards;
  final ValueChanged<bool>? onNotificationsChanged,
      onInvoicesChanged,
      onOffersChanged;

  /// Which switch is being saved: 'notifications', 'invoices' or 'offers'.
  final String saving;

  /// Set when the email choices could not be loaded; tapping a row retries.
  final VoidCallback? onEmailRetry;
  final VoidCallback? onLogout;

  Widget _switchRow(
    String key,
    String label,
    Widget icon, {
    required bool? value,
    required ValueChanged<bool>? onChanged,
  }) {
    final enabled = value != null && onChanged != null && saving.isEmpty;
    final retry = key != 'notifications' && value == null ? onEmailRetry : null;
    return MergeSemantics(
      child: InkWell(
        onTap: enabled ? () => onChanged(!value) : retry,
        child: Container(
          constraints: const BoxConstraints(minHeight: 52),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
            children: [
              ExcludeSemantics(child: icon),
              const SizedBox(width: 11),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      label,
                      style: GoogleFonts.cairo(
                        fontSize: 13,
                        height: 1.35,
                        color: AppColors.accountInk,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (saving == key || retry != null)
                      Text(
                        saving == key
                            ? 'جارٍ الحفظ...'
                            : 'تعذر التحميل. اضغط للمحاولة مرة أخرى.',
                        style: GoogleFonts.cairo(
                          fontSize: 11,
                          height: 1.35,
                          color: AppColors.accountMuted,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                width: 22,
                height: 22,
                child: Checkbox(
                  value: value ?? true,
                  onChanged: enabled
                      ? (next) => onChanged(next ?? false)
                      : null,
                  activeColor: AppColors.primary,
                  materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  visualDensity: VisualDensity.compact,
                  side: const BorderSide(color: Color(0xFF9CA3AF)),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
              ),
              const SizedBox(width: 6),
            ],
          ),
        ),
      ),
    );
  }

  Widget _row(
    String label,
    Widget icon, {
    String? value,
    VoidCallback? onTap,
    bool destructive = false,
  }) {
    final color = destructive ? const Color(0xFFB91C1C) : AppColors.accountInk;
    return InkWell(
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(
          children: [
            ExcludeSemantics(child: icon),
            const SizedBox(width: 11),
            Expanded(
              child: Text(
                label,
                style: GoogleFonts.cairo(
                  fontSize: 13,
                  height: 1.35,
                  color: color,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            if (value != null) ...[
              const SizedBox(width: 8),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 96),
                child: Text(
                  value,
                  textAlign: TextAlign.end,
                  style: GoogleFonts.cairo(
                    fontSize: 11,
                    height: 1.25,
                    color: AppColors.accountMuted,
                  ),
                ),
              ),
            ],
            if (onTap != null) ...[
              const SizedBox(width: 8),
              const StorefrontIcon(
                'chevron-left',
                size: 15,
                color: AppColors.accountMuted,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _group(List<Widget> rows) => Material(
    color: Colors.white,
    clipBehavior: Clip.antiAlias,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: const BorderSide(color: AppColors.accountDivider),
    ),
    child: Column(
      children: [
        for (var i = 0; i < rows.length; i++) ...[
          if (i > 0) const Divider(height: 1, color: AppColors.accountDivider),
          rows[i],
        ],
      ],
    ),
  );

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      _group([
        _row(
          'بيانات الحساب',
          const StorefrontIcon('user', size: 19),
          onTap: onAccount,
        ),
        _row(
          'عناوين التوصيل',
          const StorefrontIcon('map-pin', size: 19),
          onTap: onAddresses,
        ),
        _row(
          'طرق الدفع',
          const StorefrontIcon('credit-card', size: 19),
          onTap: onCards,
        ),
      ]),
      const SizedBox(height: 12),
      _group([
        _switchRow(
          'notifications',
          'إشعارات الطلبات والعروض',
          const StorefrontIcon('bell', size: 19),
          value: notificationsOn,
          onChanged: onNotificationsChanged,
        ),
        if (onInvoicesChanged != null)
          _switchRow(
            'invoices',
            'الفاتورة على البريد',
            const StorefrontIcon('file-text', size: 19),
            value: invoicesOn,
            onChanged: onInvoicesChanged,
          ),
        if (onOffersChanged != null)
          _switchRow(
            'offers',
            'العروض على البريد',
            const StorefrontIcon('mail', size: 19),
            value: offersOn,
            onChanged: onOffersChanged,
          ),
      ]),
      const SizedBox(height: 12),
      _group([
        _row(
          'اللغة',
          const Icon(Icons.translate_rounded, size: 19),
          value: 'العربية',
        ),
        _row(
          'الدولة',
          const Icon(Icons.language_rounded, size: 19),
          value: 'مصر',
        ),
      ]),
      if (onLogout != null) ...[
        const SizedBox(height: 12),
        _group([
          _row(
            'تسجيل الخروج',
            const StorefrontIcon('log-out', size: 19, color: Color(0xFFB91C1C)),
            onTap: onLogout,
            destructive: true,
          ),
        ]),
      ],
    ],
  );
}
