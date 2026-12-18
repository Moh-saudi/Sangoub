import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import 'storefront_icon.dart';

class CustomerSettingsView extends StatelessWidget {
  const CustomerSettingsView({
    super.key,
    required this.notifications,
    required this.onAccount,
    required this.onAddresses,
    required this.onCards,
    required this.onNotifications,
    this.onEmails,
    this.onLogout,
  });

  final String notifications;
  final VoidCallback onAccount, onAddresses, onCards, onNotifications;
  final VoidCallback? onEmails;
  final VoidCallback? onLogout;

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
        _row(
          'الإشعارات',
          const StorefrontIcon('bell', size: 19),
          value: notifications,
          onTap: onNotifications,
        ),
        if (onEmails != null)
          _row(
            'رسائل البريد الإلكتروني',
            const StorefrontIcon('mail', size: 19),
            onTap: onEmails,
          ),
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
