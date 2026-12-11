import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/services/customer_account_service.dart';
import '../../core/services/sangoub_support.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/notification_inbox_provider.dart';
import '../../widgets/customer_account_view.dart';
import '../auth/customer_auth_gate.dart';
import '../profile/account_info_screen.dart';
import '../profile/settings_screen.dart';
import '../profile/saved_addresses_screen.dart';
import '../profile/account_resources_screen.dart';
import 'notification_inbox_screen.dart';
import 'favorites_screen.dart';
import '../../widgets/customer_skeleton.dart';

class UserProfileScreen extends StatelessWidget {
  const UserProfileScreen({
    super.key,
    this.onOpenOrders,
    this.onOpenNotifications,
  });
  final VoidCallback? onOpenOrders, onOpenNotifications;

  Future<void> _open(
    BuildContext context,
    Widget page, {
    bool private = false,
  }) async {
    if (private && !await ensureCustomerSignIn(context)) return;
    if (context.mounted) {
      await Navigator.of(
        context,
      ).push<void>(MaterialPageRoute(builder: (_) => page));
    }
  }

  Future<void> _cardsPage(BuildContext context) async {
    if (!await ensureCustomerSignIn(context) || !context.mounted) return;
    final owner = context.read<AuthProvider>().authenticatedUserId;
    if (owner == null) return;
    await _open(context, CustomerCardsScreen(ownerId: owner));
  }

  Future<void> _launch(BuildContext context, Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {}
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر فتح الرابط. أعد المحاولة.')),
      );
    }
  }

  Future<void> _logout(BuildContext context) async {
    final auth = context.read<AuthProvider>();
    try {
      await auth.signOut();
      if (context.mounted && auth.authenticatedUserId == null) {
        context.read<CartProvider>().clearCustomerSession();
      }
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذر تسجيل الخروج. أعد المحاولة.')),
        );
      }
    }
  }

  Future<void> _support(BuildContext context) async {
    final opened = await openSangoubSupport(
      'مرحبًا خدمة عملاء سنجوب، أحتاج مساعدة بخصوص طلبي.',
    );
    if (!opened && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذّر فتح واتساب. حاول مرة أخرى.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.isAuthenticated ? auth.currentUser : null;
    if (auth.isLoading && user == null) {
      return const CustomerSkeleton(
        layout: CustomerSkeletonLayout.account,
        label: 'جارٍ تحميل حسابك…',
      );
    }
    final unread = context.select<NotificationInboxProvider, int>(
      (inbox) => inbox.unreadCount,
    );
    return _AccountExtras(
      ownerId: user == null ? null : auth.authenticatedUserId,
      builder: (cards, coupon, version) => CustomerAccountView(
        user: user,
        unread: unread,
        cardCount: cards,
        couponSummary: coupon,
        appVersion: version,
        onLogin: () => ensureCustomerSignIn(context),
        onSettings: () => _open(context, const SettingsScreen()),
        onAccountInfo: () =>
            _open(context, const AccountInfoScreen(), private: true),
        onOrders: onOpenOrders ?? () {},
        onFavorites: () => _open(context, const FavoritesScreen()),
        onNotifications:
            onOpenNotifications ??
            () => _open(context, const NotificationInboxScreen()),
        onAddresses: () =>
            _open(context, const SavedAddressesScreen(), private: true),
        onCards: () => _cardsPage(context),
        onCoupons: () =>
            showCustomerCoupons(context, CustomerAccountService().coupons),
        onPartner: () => showCustomerPartner(context),
        onLogout: () => _logout(context),
        onSupport: () => _support(context),
        onAdmin: () =>
            _launch(context, Uri.https('sangoub.el7lm.com', '/admin')),
      ),
    );
  }
}

/// Loads the live details the website shows on its account page: saved card
/// count, the first active coupon and the installed version. Failures keep
/// the neutral defaults so the page never blocks on them.
class _AccountExtras extends StatefulWidget {
  const _AccountExtras({required this.ownerId, required this.builder});
  final String? ownerId;
  final Widget Function(int cards, String? coupon, String? version) builder;

  @override
  State<_AccountExtras> createState() => _AccountExtrasState();
}

class _AccountExtrasState extends State<_AccountExtras> {
  int _cards = 0;
  String? _coupon, _version;

  @override
  void initState() {
    super.initState();
    _loadVersion();
    _loadCoupon();
    _loadCards();
  }

  @override
  void didUpdateWidget(covariant _AccountExtras old) {
    super.didUpdateWidget(old);
    if (old.ownerId != widget.ownerId) {
      _cards = 0;
      _loadCards();
    }
  }

  Future<void> _loadVersion() async {
    try {
      final info = await PackageInfo.fromPlatform();
      if (mounted) setState(() => _version = info.version);
    } catch (_) {}
  }

  Future<void> _loadCoupon() async {
    try {
      final list = await CustomerAccountService().coupons();
      if (mounted && list.isNotEmpty) {
        setState(() => _coupon = list.first.summary);
      }
    } catch (_) {}
  }

  Future<void> _loadCards() async {
    final owner = widget.ownerId;
    if (owner == null) return;
    try {
      final list = await CustomerAccountService().cards();
      if (mounted && widget.ownerId == owner) {
        setState(() => _cards = list.length);
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) =>
      widget.builder(_cards, _coupon, _version);
}
