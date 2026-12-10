import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../models/user_model.dart';
import 'app_image.dart';
import 'storefront_icon.dart';

class CustomerAccountView extends StatelessWidget {
  static const _accentInk = Color(0xFF9A3412);

  const CustomerAccountView({
    super.key,
    this.user,
    this.unread = 0,
    required this.onLogin,
    required this.onSettings,
    required this.onAccountInfo,
    required this.onOrders,
    this.onFavorites,
    required this.onNotifications,
    required this.onAddresses,
    required this.onCards,
    required this.onCoupons,
    required this.onSupport,
    required this.onPartner,
    required this.onLogout,
    required this.onAdmin,
  });

  final UserModel? user;
  final int unread;
  final VoidCallback? onFavorites;
  final VoidCallback onLogin,
      onSettings,
      onAccountInfo,
      onOrders,
      onNotifications,
      onAddresses,
      onCards,
      onCoupons,
      onSupport,
      onPartner,
      onLogout,
      onAdmin;

  TextStyle _style(double size, {Color color = AppColors.accountInk}) =>
      GoogleFonts.cairo(
        fontSize: size,
        color: color,
        fontWeight: FontWeight.w700,
        height: 1.35,
      );

  Widget _row(
    String title,
    Widget icon,
    VoidCallback onTap, {
    Widget? badge,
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
            ExcludeSemantics(
              child: SizedBox(width: 22, child: Center(child: icon)),
            ),
            const SizedBox(width: 11),
            Expanded(
              child: Text(title, style: _style(13, color: color)),
            ),
            if (badge != null) ...[const SizedBox(width: 8), badge],
            const SizedBox(width: 8),
            const StorefrontIcon(
              'chevron-left',
              size: 15,
              color: AppColors.accountMuted,
            ),
          ],
        ),
      ),
    );
  }

  Widget _notificationCount() => Semantics(
    label: '$unread إشعار غير مقروء',
    excludeSemantics: true,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
      decoration: const ShapeDecoration(
        color: AppColors.primaryContainer,
        shape: StadiumBorder(),
      ),
      child: Text(
        unread > 99 ? '99+' : '$unread',
        textDirection: TextDirection.ltr,
        style: _style(10, color: _accentInk),
      ),
    ),
  );

  Widget _profileHeader() {
    final customer = user;
    final name = customer?.name.trim() ?? '';
    final avatar = customer?.avatarUrl?.trim() ?? '';
    final label = customer == null
        ? 'تسجيل الدخول'
        : name.isEmpty
        ? 'بيانات الحساب'
        : name;
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(
                button: true,
                hint: customer == null ? null : 'فتح بيانات الحساب',
                child: InkWell(
                  onTap: customer == null ? onLogin : onAccountInfo,
                  borderRadius: BorderRadius.circular(12),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        ClipOval(
                          child: avatar.isNotEmpty
                              ? AppImage(
                                  urlOrPath: avatar,
                                  width: 44,
                                  height: 44,
                                  fit: BoxFit.cover,
                                  fallbackIcon: Icons.person_outline,
                                )
                              : Container(
                                  width: 44,
                                  height: 44,
                                  color: Colors.white,
                                  alignment: Alignment.center,
                                  child: ExcludeSemantics(
                                    child: name.isNotEmpty
                                        ? Text(
                                            name.characters.first.toUpperCase(),
                                            style: _style(
                                              16,
                                              color: _accentInk,
                                            ),
                                          )
                                        : const StorefrontIcon(
                                            'user',
                                            size: 19,
                                            color: AppColors.accountMuted,
                                          ),
                                  ),
                                ),
                        ),
                        const SizedBox(width: 11),
                        Expanded(
                          child: Text(
                            label,
                            style: _style(
                              15,
                              color: customer == null
                                  ? _accentInk
                                  : AppColors.accountInk,
                            ),
                          ),
                        ),
                        if (customer != null)
                          const Icon(
                            Icons.edit_outlined,
                            size: 15,
                            color: AppColors.accountMuted,
                          ),
                      ],
                    ),
                  ),
                ),
              ),
              if (customer?.role == UserRole.admin)
                TextButton(
                  onPressed: onAdmin,
                  child: Text(
                    'لوحة الإدارة',
                    style: _style(12, color: _accentInk),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        IconButton(
          onPressed: onSettings,
          tooltip: 'الإعدادات',
          icon: const StorefrontIcon('settings', size: 21),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final entries = <Widget>[
      _row('طلباتي', const StorefrontIcon('file-text', size: 19), onOrders),
      if (onFavorites != null)
        _row(
          'المفضلة',
          const Icon(Icons.favorite_border_rounded, size: 19),
          onFavorites!,
        ),
      if (user != null)
        _row(
          'الإشعارات',
          const StorefrontIcon('bell', size: 19),
          onNotifications,
          badge: unread > 0 ? _notificationCount() : null,
        ),
      _row(
        'عناوين التوصيل',
        const StorefrontIcon('map-pin', size: 19),
        onAddresses,
      ),
      _row('طرق الدفع', const StorefrontIcon('credit-card', size: 19), onCards),
      _row('الكوبونات', const StorefrontIcon('tag', size: 19), onCoupons),
      _row(
        'الدعم',
        const StorefrontIcon('whatsapp', size: 19, color: Color(0xFF15803D)),
        onSupport,
      ),
      _row('كن شريكًا', const StorefrontIcon('briefcase', size: 19), onPartner),
      if (user != null)
        _row(
          'تسجيل الخروج',
          const StorefrontIcon('log-out', size: 19, color: Color(0xFFB91C1C)),
          onLogout,
          destructive: true,
        ),
    ];

    return ColoredBox(
      color: AppColors.accountBackground,
      child: SingleChildScrollView(
        key: const ValueKey('customer-account-scroll'),
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 576),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _profileHeader(),
                  const SizedBox(height: 12),
                  Material(
                    color: Colors.white,
                    clipBehavior: Clip.antiAlias,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                      side: const BorderSide(color: AppColors.accountDivider),
                    ),
                    child: Column(
                      children: [
                        for (var i = 0; i < entries.length; i++) ...[
                          if (i > 0)
                            const Divider(
                              height: 1,
                              thickness: 1,
                              color: AppColors.accountDivider,
                            ),
                          entries[i],
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
