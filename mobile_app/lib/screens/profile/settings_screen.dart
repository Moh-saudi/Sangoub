import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import '../../core/services/notification_service.dart';
import '../../providers/auth_provider.dart';
import '../../providers/catalog_provider.dart';
import '../auth/customer_auth_gate.dart';
import 'account_info_screen.dart';
import 'email_preferences_screen.dart';
import 'saved_addresses_screen.dart';
import 'account_resources_screen.dart';
import '../../providers/cart_provider.dart';
import '../../providers/customer_shell_controller.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/customer_settings_view.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen>
    with WidgetsBindingObserver {
  bool _previewing = false;
  String _notificationPermission = 'unknown';
  static const _showLocalTestTools =
      kDebugMode && bool.fromEnvironment('SANGOUB_ENABLE_LOCAL_TEST_TOOLS');

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refreshPermission();
  }

  void _refreshPermission() {
    NotificationService.instance.permissionStatusName().then((status) {
      if (mounted) setState(() => _notificationPermission = status);
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _refreshPermission();
  }

  Future<void> _previewNotification({
    bool system = false,
    bool store = false,
  }) async {
    if (_previewing) return;
    setState(() => _previewing = true);
    try {
      bool displayed;
      if (store) {
        final catalog = context.read<CatalogProvider>();
        if (catalog.isLoading) await catalog.refresh();
        if (!mounted) return;
        final available = catalog.stores
            .where(
              (entry) =>
                  !entry.isClosed &&
                  catalog.getProductsForStore(entry.id).isNotEmpty,
            )
            .toList();
        if (available.isEmpty) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('لا توجد بيانات متجر جاهزة للمعاينة الآن.'),
            ),
          );
          return;
        }
        displayed = await NotificationService.instance.previewStoreOnThisDevice(
          storeId: available.first.id,
          storeName: available.first.name,
        );
      } else {
        displayed = await NotificationService.instance.previewOnThisDevice(
          system: system,
        );
      }
      if (!mounted) return;
      if (displayed && !system) {
        _refreshPermission();
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            displayed
                ? system
                      ? 'أُرسل إشعار محلي لهذا الجهاز فقط. افتح لوحة الإشعارات لمعاينته.'
                      : 'ظهرت معاينة التنبيه أعلى الشاشة.'
                : 'الإشعارات غير مسموحة. يمكنك تفعيلها من إعدادات الجهاز.',
          ),
        ),
      );
      _refreshPermission();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذرت معاينة الإشعار. أعد المحاولة.')),
        );
      }
    } finally {
      if (mounted) setState(() => _previewing = false);
    }
  }

  Future<void> _testRemoteNotification() async {
    if (_previewing) return;
    setState(() => _previewing = true);
    try {
      final probe = await NotificationService.instance.startFcmDebugProbe();
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: const Text('اختبار اتصال Firebase'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'أرسل رسالة اختبار لهذا الجهاز بالعنوان التالي خلال دقيقتين، مع إبقاء التطبيق مفتوحاً. هذه معاينة Debug فقط.',
                ),
                const SizedBox(height: 12),
                SelectableText(probe.title, textDirection: TextDirection.ltr),
                TextButton(
                  onPressed: () =>
                      Clipboard.setData(ClipboardData(text: probe.title)),
                  child: const Text('نسخ عنوان الاختبار'),
                ),
                const SizedBox(height: 8),
                const Text('معرّف جهاز الاختبار'),
                SelectableText(
                  probe.token,
                  textDirection: TextDirection.ltr,
                  style: const TextStyle(fontSize: 10),
                ),
                TextButton(
                  onPressed: () =>
                      Clipboard.setData(ClipboardData(text: probe.token)),
                  child: const Text('نسخ معرّف الجهاز'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialog),
              child: const Text('تم'),
            ),
          ],
        ),
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'تعذر بدء اختبار Firebase. تأكد من الاتصال وإذن الإشعارات.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _previewing = false);
    }
  }

  Future<void> _requestNotificationPermission() async {
    final uid = Provider.of<AuthProvider>(
      context,
      listen: false,
    ).authenticatedUserId;
    if (uid == null) return;
    final enabled = await NotificationService.instance
        .setDeviceNotificationsEnabled(uid, true);
    final status = await NotificationService.instance.permissionStatusName();
    if (!mounted) return;
    setState(() => _notificationPermission = status);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          !enabled
              ? 'تعذر ربط جهاز الإشعارات بالخادم. تحقق من الاتصال والإعدادات.'
              : 'تم السماح بالإشعارات وربط هذا الجهاز بالحساب.',
          style: GoogleFonts.cairo(),
        ),
      ),
    );
  }

  void _showNotificationInfo() {
    final signedIn = context.read<AuthProvider>().isAuthenticated;
    final allowed =
        signedIn &&
        (_notificationPermission == 'authorized' ||
            _notificationPermission == 'provisional');
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(
          'إشعارات سنجوب',
          style: GoogleFonts.cairo(fontWeight: FontWeight.bold),
        ),
        content: Text(
          allowed
              ? 'إشعارات الطلبات والعروض مفعلة على هذا الجهاز. يمكنك إيقافها لحسابك هنا.'
              : !signedIn
              ? 'سجّل الدخول لربط إشعارات الطلبات والعروض بحسابك.'
              : _notificationPermission == 'disabled'
              ? 'أوقفت إشعارات سنجوب لهذا الحساب على هذا الجهاز. يمكنك تفعيلها من هنا.'
                : 'فعّل الإشعارات لتلقي تحديثات الطلب.',
          style: GoogleFonts.cairo(),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('إغلاق'),
          ),
          if (allowed)
            TextButton(
              onPressed: () async {
                Navigator.of(dialogContext).pop();
                final owner = context.read<AuthProvider>().authenticatedUserId;
                if (owner == null) return;
                try {
                  await NotificationService.instance
                      .setDeviceNotificationsEnabled(owner, false);
                } catch (_) {}
                _refreshPermission();
              },
              child: const Text('إيقاف إشعارات هذا الجهاز'),
            ),
          if (allowed)
            FilledButton(
              onPressed: () async {
                Navigator.of(dialogContext).pop();
                await openAppSettings();
              },
              child: const Text('إعدادات الجهاز'),
            ),
          if (!allowed)
            FilledButton(
              onPressed: () async {
                Navigator.of(dialogContext).pop();
                if (!context.mounted) return;
                if (!await ensureCustomerSignIn(context) || !context.mounted) {
                  return;
                }
                final status = await NotificationService.instance
                    .permissionStatusName();
                if (!context.mounted) return;
                if (status == 'denied') {
                  await openAppSettings();
                } else {
                  await _requestNotificationPermission();
                }
              },
              child: Text(
                !signedIn
                    ? 'تسجيل الدخول'
                    : _notificationPermission == 'denied'
                    ? 'فتح إعدادات الجهاز'
                    : 'تفعيل الإشعارات',
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _open(Widget page) async {
    if (!await ensureCustomerSignIn(context) || !mounted) return;
    await Navigator.push(context, MaterialPageRoute(builder: (_) => page));
  }

  Future<void> _logout() async {
    final auth = context.read<AuthProvider>();
    final shell = context.read<CustomerShellController>();
    final cart = context.read<CartProvider>();
    final owner = auth.authenticatedUserId;
    try {
      await auth.signOut();
      if (!mounted ||
          (auth.authenticatedUserId != null &&
              auth.authenticatedUserId != owner)) {
        return;
      }
      cart.clearCustomerSession();
      shell.select(context, 3);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('تعذر تسجيل الخروج. أعد المحاولة.')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) => CustomerPageFrame(
    title: 'الإعدادات',
    child: ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        CustomerSettingsView(
          notifications:
              context.watch<AuthProvider>().isAuthenticated &&
                  (_notificationPermission == 'authorized' ||
                      _notificationPermission == 'provisional')
              ? 'مفعلة'
              : 'غير مفعلة',
          onAccount: () => _open(const AccountInfoScreen()),
          onAddresses: () => _open(const SavedAddressesScreen()),
          onCards: () async {
            if (!await ensureCustomerSignIn(context) || !context.mounted) {
              return;
            }
            final owner = context.read<AuthProvider>().authenticatedUserId;
            if (owner != null) await _open(CustomerCardsScreen(ownerId: owner));
          },
          onNotifications: _showNotificationInfo,
          onEmails: () => _open(const EmailPreferencesScreen()),
          onLogout: context.watch<AuthProvider>().isAuthenticated
              ? _logout
              : null,
        ),
        if (_showLocalTestTools) ...[
          const SizedBox(height: 24),
          ExpansionTile(
            title: Text(
              'أدوات الاختبار المحلي',
              style: GoogleFonts.cairo(fontSize: 12),
            ),
            children: [
              ListTile(
                title: const Text('معاينة صوت وشكل الإشعار'),
                enabled: !_previewing,
                onTap: () => _previewNotification(),
              ),
              ListTile(
                title: const Text('معاينة إشعار النظام'),
                enabled: !_previewing,
                onTap: () => _previewNotification(system: true),
              ),
              ListTile(
                title: const Text('معاينة تنبيه متجر'),
                enabled: !_previewing,
                onTap: () => _previewNotification(store: true),
              ),
              ListTile(
                title: const Text('اختبار اتصال Firebase'),
                enabled: !_previewing,
                onTap: _testRemoteNotification,
              ),
            ],
          ),
        ],
      ],
    ),
  );
}
