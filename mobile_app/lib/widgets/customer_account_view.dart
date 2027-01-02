import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../models/user_model.dart';
import 'app_image.dart';
import 'storefront_icon.dart';

/// Mirrors the customer website's account page (src/storefront/pages/AccountPage.tsx).
class CustomerAccountView extends StatelessWidget {
  static const _orange = Color(0xFFFF5900);
  static const _subtle = Color(0xFF9CA3AF);
  static const _red = Color(0xFFDC2626);
  static const _plus = Color(0xFF0F766E);

  const CustomerAccountView({
    super.key,
    this.user,
    this.unread = 0,
    this.cardCount = 0,
    this.couponSummary,
    this.appVersion,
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
    required this.onSupportCall,
    required this.onPartner,
    required this.onLogout,
    required this.onAdmin,
  });

  final UserModel? user;
  final int unread, cardCount;
  final String? couponSummary, appVersion;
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
      onSupportCall,
      onPartner,
      onLogout,
      onAdmin;

  TextStyle _style(
    double size, {
    Color color = AppColors.accountInk,
    FontWeight weight = FontWeight.w700,
  }) => GoogleFonts.cairo(
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: 1.35,
  );

  Widget _chip(
    String text, {
    required Color background,
    required Color foreground,
    Color? border,
    double radius = 6,
    double size = 11,
  }) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
    decoration: BoxDecoration(
      color: background,
      borderRadius: BorderRadius.circular(radius),
      border: border == null ? null : Border.all(color: border),
    ),
    child: Text(text, style: _style(size, color: foreground)),
  );

  Widget _soon({bool plus = false}) => _chip(
    'قريباً',
    background: plus ? const Color(0xFFF0FDFA) : const Color(0xFFF1F5F9),
    foreground: plus ? const Color(0xFF0F766E) : const Color(0xFF64748B),
  );

  Widget _row({
    required String title,
    required Widget icon,
    String? subtitle,
    VoidCallback? onTap,
    Widget? trailing,
    bool destructive = false,
  }) {
    final content = Container(
      constraints: const BoxConstraints(minHeight: 56),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          ExcludeSemantics(
            child: ConstrainedBox(
              constraints: const BoxConstraints(minWidth: 22),
              child: Center(child: icon),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: _style(
                    14,
                    color: destructive ? _red : AppColors.accountInk,
                    weight: destructive ? FontWeight.w900 : FontWeight.w700,
                  ),
                ),
                if (subtitle != null)
                  Text(
                    subtitle,
                    style: _style(
                      11,
                      color: AppColors.accountMuted,
                      weight: FontWeight.w500,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          trailing ??
              StorefrontIcon(
                'chevron-left',
                size: 18,
                color: destructive ? const Color(0xFFF87171) : _subtle,
              ),
        ],
      ),
    );
    if (onTap == null) return content;
    return InkWell(onTap: onTap, child: content);
  }

  Widget _avatar(String name, String avatar, bool signedIn) => Semantics(
    button: true,
    label: 'تعديل الصورة والبيانات',
    child: InkWell(
      onTap: signedIn ? onAccountInfo : onLogin,
      customBorder: const CircleBorder(),
      child: Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: const Color(0xFFF3F4F6),
          border: Border.all(color: const Color(0xFFE5E7EB)),
        ),
        clipBehavior: Clip.antiAlias,
        alignment: Alignment.center,
        child: avatar.isNotEmpty
            ? AppImage(
                urlOrPath: avatar,
                width: 48,
                height: 48,
                fit: BoxFit.cover,
                fallbackIcon: Icons.person_outline,
              )
            : signedIn && name.isNotEmpty
            ? Text(
                name.characters.first.toUpperCase(),
                style: _style(16, color: _orange, weight: FontWeight.w900),
              )
            : const StorefrontIcon('user', size: 20, color: _subtle),
      ),
    ),
  );

  Widget _header() {
    final customer = user;
    final signedIn = customer != null;
    final admin = customer?.role == UserRole.admin;
    final name = customer?.name.trim() ?? '';
    final title = !signedIn
        ? 'زائر سنجوب الكريم'
        : name.isEmpty
        ? 'بيانات الحساب'
        : name;
    final Widget detail;
    if (admin) {
      detail = Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 6,
        children: [
          Text(
            'حساب الإدارة المعتمد',
            style: _style(11, color: AppColors.accountMuted),
          ),
          Text('•', style: _style(11, color: const Color(0xFFD1D5DB))),
          InkWell(
            onTap: onAdmin,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'لوحة الإدارة',
                  style: _style(11, color: _orange).copyWith(
                    decoration: TextDecoration.underline,
                    decorationColor: _orange,
                  ),
                ),
                const SizedBox(width: 3),
                const StorefrontIcon('external-link', size: 10, color: _orange),
              ],
            ),
          ),
        ],
      );
    } else if (signedIn) {
      detail = Row(
        children: [
          const StorefrontIcon(
            'map-pin',
            size: 11,
            color: AppColors.accountMuted,
          ),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              'مصر - العاصمة الإدارية',
              style: _style(
                11,
                color: AppColors.accountMuted,
                weight: FontWeight.w500,
              ),
            ),
          ),
        ],
      );
    } else {
      detail = InkWell(
        onTap: onLogin,
        child: Text(
          'تسجيل الدخول / إنشاء حساب',
          style: _style(11, color: _orange).copyWith(
            decoration: TextDecoration.underline,
            decorationColor: _orange,
          ),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 4, bottom: 12),
      child: Row(
        children: [
          _avatar(name, customer?.avatarUrl?.trim() ?? '', signedIn),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 8,
                  runSpacing: 4,
                  children: [
                    InkWell(
                      onTap: signedIn ? onAccountInfo : onLogin,
                      child: Text(
                        title,
                        style: _style(14, weight: FontWeight.w800),
                      ),
                    ),
                    if (admin)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: ShapeDecoration(
                          color: const Color(0xFFF0FDFA),
                          shape: StadiumBorder(
                            side: const BorderSide(color: Color(0xFF99F6E4)),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const StorefrontIcon(
                              'shield-check',
                              size: 11,
                              color: Color(0xFF0F766E),
                            ),
                            const SizedBox(width: 3),
                            Text(
                              'مدير النظام',
                              style: _style(
                                9.5,
                                color: const Color(0xFF0F766E),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 2),
                detail,
              ],
            ),
          ),
          IconButton(
            onPressed: onSettings,
            tooltip: 'الإعدادات',
            icon: const StorefrontIcon('settings', size: 22),
          ),
        ],
      ),
    );
  }

  Widget _perksBanner() => Container(
    margin: const EdgeInsets.symmetric(vertical: 12),
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(16),
      gradient: const LinearGradient(
        begin: AlignmentDirectional.centerStart,
        end: AlignmentDirectional.centerEnd,
        colors: [Color(0xFF0D9488), Color(0xFF0F766E), Color(0xFF115E59)],
      ),
    ),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'مزايا حصرية لجميع أفراد العائلة',
                style: _style(14, color: Colors.white, weight: FontWeight.w900),
              ),
              const SizedBox(height: 4),
              Text(
                'توصيل سريع وخصومات حصرية على كافة طلباتك ومشترياتك اليومية.',
                style: _style(
                  11,
                  color: const Color(0xFFCCFBF1),
                  weight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 4,
                ),
                decoration: ShapeDecoration(
                  color: Colors.white.withValues(alpha: 0.2),
                  shape: const StadiumBorder(),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const StorefrontIcon(
                      'sparkles',
                      size: 13,
                      color: Color(0xFFFCD34D),
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        'مفعل تلقائياً لجميع عملاء سنجوب',
                        style: _style(11, color: Colors.white),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 12),
        ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: Opacity(
            opacity: 0.9,
            child: Image.asset(
              'assets/images/sangoub_market_logo.jpg',
              width: 80,
              height: 80,
              fit: BoxFit.cover,
              semanticLabel: 'سنجوب',
            ),
          ),
        ),
      ],
    ),
  );

  Widget _whatsAppCircle() => Container(
    width: 36,
    height: 36,
    decoration: const BoxDecoration(
      color: Color(0xFF25D366),
      shape: BoxShape.circle,
    ),
    alignment: Alignment.center,
    child: const StorefrontIcon('whatsapp', size: 20, color: Colors.white),
  );

  @override
  Widget build(BuildContext context) {
    final signedIn = user != null;
    final coupon = couponSummary;
    final entries = <Widget>[
      _row(
        title: 'المكافآت',
        icon: const StorefrontIcon('gift'),
        trailing: Text(
          '0 نقطة',
          style: _style(12, color: AppColors.accountMuted),
        ),
      ),
      _row(
        title: 'طلباتك',
        icon: const StorefrontIcon('file-text'),
        onTap: onOrders,
      ),
      if (onFavorites != null)
        _row(
          title: 'المفضلة',
          icon: const Icon(
            Icons.favorite_border_rounded,
            size: 20,
            color: AppColors.accountInk,
          ),
          onTap: onFavorites,
        ),
      if (signedIn)
        _row(
          title: 'التنبيهات والإشعارات',
          subtitle: 'تحديثات الطلبات والعروض الفورية',
          icon: Stack(
            clipBehavior: Clip.none,
            children: [
              const StorefrontIcon('bell', color: _orange),
              if (unread > 0)
                Positioned(
                  top: -2,
                  right: -2,
                  child: Container(
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(
                      color: const Color(0xFFEF4444),
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 2),
                    ),
                  ),
                ),
            ],
          ),
          onTap: onNotifications,
          trailing: unread > 0
              ? Semantics(
                  label: '$unread إشعار غير مقروء',
                  excludeSemantics: true,
                  child: _chip(
                    '${unread > 99 ? '99+' : unread} جديد',
                    background: _orange,
                    foreground: Colors.white,
                    radius: 99,
                  ),
                )
              : null,
        ),
      _row(
        title: 'عناوين التوصيل',
        icon: const StorefrontIcon('map-pin'),
        onTap: onAddresses,
      ),
      _row(
        title: 'البطاقات وطرق الدفع',
        subtitle: 'إدارة وتعيين البطاقات البنكية المعتمدة',
        icon: const StorefrontIcon('credit-card'),
        onTap: onCards,
        trailing: cardCount > 0
            ? Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _chip(
                    '$cardCount بطاقة',
                    background: const Color(0xFFFFF7ED),
                    foreground: const Color(0xFFC2410C),
                    border: const Color(0xFFFED7AA),
                    radius: 99,
                    size: 12,
                  ),
                  const SizedBox(width: 6),
                  const StorefrontIcon(
                    'chevron-left',
                    size: 18,
                    color: _subtle,
                  ),
                ],
              )
            : null,
      ),
      _row(
        title: 'التحديات',
        icon: const StorefrontIcon('trophy'),
        trailing: _soon(),
      ),
      _row(
        title: 'الهدايا والكوبونات',
        icon: const StorefrontIcon('tag'),
        onTap: onCoupons,
        trailing: coupon != null
            ? Flexible(
                child: _chip(
                  coupon,
                  background: const Color(0xFFECFDF5),
                  foreground: const Color(0xFF047857),
                  border: const Color(0xFFA7F3D0),
                ),
              )
            : _soon(),
      ),
      _row(
        title: 'سنجوب بلس',
        icon: Container(
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
          decoration: BoxDecoration(
            color: _plus,
            borderRadius: BorderRadius.circular(2),
          ),
          child: Text(
            'بلس',
            maxLines: 1,
            softWrap: false,
            style: _style(9, color: Colors.white, weight: FontWeight.w900),
          ),
        ),
        trailing: _soon(plus: true),
      ),
      _row(
        title: 'اتصل بسنجوب',
        subtitle: 'للمشاكل المستعجلة',
        icon: const StorefrontIcon('phone', color: _orange),
        onTap: onSupportCall,
      ),
      _row(
        title: 'ابعت رسالة لسنجوب',
        subtitle: 'على واتساب، لو مش مستعجل',
        icon: const StorefrontIcon('circle-help', color: Color(0xFF15803D)),
        onTap: onSupport,
        trailing: _whatsAppCircle(),
      ),
      _row(
        title: 'عن التطبيق',
        icon: const StorefrontIcon('info'),
        trailing: Text(
          appVersion == null ? 'الإصدار' : 'الإصدار $appVersion',
          textDirection: TextDirection.rtl,
          style: _style(12, color: AppColors.accountMuted),
        ),
      ),
      _row(
        title: 'سجل كتاجر أو شريك',
        icon: const StorefrontIcon('briefcase', color: _orange),
        onTap: onPartner,
      ),
      if (signedIn)
        _row(
          title: 'تسجيل الخروج من الحساب',
          icon: const StorefrontIcon('log-out', color: Color(0xFFEF4444)),
          onTap: onLogout,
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
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _header(),
                  _perksBanner(),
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
