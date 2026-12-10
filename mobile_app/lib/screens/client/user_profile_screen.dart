import 'package:flutter/material.dart';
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
    return CustomerAccountView(
      user: user,
      unread: unread,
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
      onAdmin: () => _launch(context, Uri.https('sangoub.el7lm.com', '/admin')),
    );
  }
}
