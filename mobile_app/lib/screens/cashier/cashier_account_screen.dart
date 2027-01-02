import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../core/services/cashier_alerts.dart';
import '../../core/services/sangoub_support.dart';
import '../courier/courier_profile_tab.dart' show CourierNotificationSettings;
import 'cashier_profile_sheet.dart';
import '../../design/design.dart';

/// The phone's location permission; tests replace it.
class CashierLocationAccess {
  const CashierLocationAccess();

  Future<bool> granted() async {
    final permission = await Geolocator.checkPermission();
    return permission == LocationPermission.always ||
        permission == LocationPermission.whileInUse;
  }

  /// Asks once; when the phone no longer asks, opens its settings.
  Future<bool> request() async {
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.deniedForever) {
      await Geolocator.openAppSettings();
      return false;
    }
    return permission == LocationPermission.always ||
        permission == LocationPermission.whileInUse;
  }
}

/// "حسابي" for the store's cashier: who is signed in and for which store,
/// order notifications, location, support and sign-out.
class CashierAccountScreen extends StatefulWidget {
  const CashierAccountScreen({
    super.key,
    required this.userId,
    required this.name,
    required this.email,
    required this.storeName,
    required this.onSignOut,
    required this.onOpenDashboard,
    this.onSaveProfile,
    this.onShowTour,
    this.photos = const CashierPhotoSource(),
    this.phone = '',
    this.avatarUrl,
    this.notifications = const CourierNotificationSettings(),
    this.location = const CashierLocationAccess(),
    this.alerts = const CashierAlerts(),
    this.version,
  });

  final String userId;
  final String name;
  final String email;
  final String phone;
  final String? avatarUrl;
  final String storeName;
  final Future<void> Function() onSignOut;
  final Future<void> Function() onOpenDashboard;

  /// Saves the cashier's own photo, name and number; no edit button when null.
  final Future<void> Function(CashierDetails)? onSaveProfile;

  /// Walks through the home again.
  final VoidCallback? onShowTour;
  final CashierPhotoSource photos;
  final CourierNotificationSettings notifications;
  final CashierLocationAccess location;
  final CashierAlerts alerts;

  /// The app version shown at the bottom; read from the phone when null.
  final String? version;

  @override
  State<CashierAccountScreen> createState() => _CashierAccountScreenState();
}

class _CashierAccountScreenState extends State<CashierAccountScreen>
    with WidgetsBindingObserver {
  late CashierDetails _details = (
    name: widget.name,
    phone: widget.phone,
    avatarUrl: widget.avatarUrl,
  );
  bool? _push;
  bool _silent = false;
  bool? _location;
  bool _orderSound = true;
  bool _orderVibrate = true;
  bool _busy = false;
  bool _signingOut = false;
  String _version = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _version = widget.version ?? '';
    unawaited(_load());
    if (widget.version == null) unawaited(_readVersion());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Back from the phone's settings: show what changed there.
    if (state == AppLifecycleState.resumed) unawaited(_load());
  }

  Future<void> _readVersion() async {
    try {
      final info = await PackageInfo.fromPlatform();
      if (mounted) {
        setState(() => _version = '${info.version} (${info.buildNumber})');
      }
    } catch (_) {}
  }

  Future<void> _load() async {
    try {
      final push = await widget.notifications.load(widget.userId);
      final location = await widget.location.granted();
      final alerts = await widget.alerts.load();
      if (!mounted) return;
      setState(() {
        _orderSound = alerts.sound;
        _orderVibrate = alerts.vibrate;
        _push = push.enabled;
        _silent = push.muted;
        _location = location;
      });
    } catch (_) {
      if (mounted) setState(() => _push ??= false);
    }
  }

  Future<void> _setPush(bool enabled) async {
    setState(() => _busy = true);
    try {
      final saved = await widget.notifications.setEnabled(
        widget.userId,
        enabled,
      );
      if (!mounted) return;
      setState(() => _push = enabled ? saved : false);
      if (enabled && !saved) {
        _say(
          'الإشعارات مغلقة من إعدادات الهاتف. افتحها وفعّل سنجوب.',
          problem: true,
        );
        await widget.notifications.openPhoneSettings();
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _setMuted(bool muted) async {
    setState(() => _silent = muted);
    final saved = await widget.notifications.setMuted(widget.userId, muted);
    if (!saved && mounted) setState(() => _silent = !muted);
  }

  Future<void> _setOrderSound(bool on) async {
    setState(() => _orderSound = on);
    await widget.alerts.setSound(on);
  }

  Future<void> _setOrderVibrate(bool on) async {
    setState(() => _orderVibrate = on);
    await widget.alerts.setVibrate(on);
    // Let the cashier feel it right away.
    if (on) await widget.alerts.vibrate();
  }

  Future<void> _askLocation() async {
    final granted = await widget.location.request();
    if (mounted) setState(() => _location = granted);
  }

  Future<void> _edit() async {
    final saved = await showCashierProfileSheet(
      context,
      userId: widget.userId,
      details: _details,
      onSave: widget.onSaveProfile!,
      photos: widget.photos,
    );
    if (saved == null || !mounted) return;
    setState(() => _details = saved);
    _say('تم حفظ بياناتك.');
  }

  Future<void> _contact(Future<bool> Function() open) async {
    if (!await open()) _say(sangoubSupportFailed, problem: true);
  }

  Future<void> _signOut() async {
    final confirmed = await askApp(
      context,
      title: 'تسجيل الخروج',
      text: 'بعد الخروج لن تصلك طلبات ${widget.storeName} على هذا الهاتف.',
      yes: 'خروج',
      color: Palette.danger,
    );
    if (!confirmed || !mounted) return;
    setState(() => _signingOut = true);
    final navigator = Navigator.of(context);
    await widget.onSignOut();
    if (navigator.mounted && navigator.canPop()) navigator.pop();
  }

  void _say(String message, {bool problem = false}) => showAppMessage(
    context,
    message,
    kind: problem ? MessageKind.problem : MessageKind.done,
  );

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: Palette.canvas,
        body: ListView(
          padding: appListPadding(context),
          children: [
            _header(),
            const SizedBox(height: 16),
            AppGroup(
              title: 'إشعارات الطلبات',
              children: [
                AppSwitchRow(
                  key: const ValueKey('cashier-push'),
                  value: _push ?? false,
                  onChanged: _push == null || _busy ? null : _setPush,
                  icon: _push == true ? AppIcons.bellRing : AppIcons.bellOff,
                  iconColor: _push == true ? Palette.success : Palette.muted,
                  title: 'إشعارات الطلبات الجديدة',
                  subtitle: _push == null
                      ? 'جارٍ التحقق…'
                      : _push!
                      ? 'مفعّلة: يصلك إشعار بكل طلب حتى والتطبيق مغلق.'
                      : 'مغلقة: لن يصلك إشعار والتطبيق مغلق.',
                ),
                AppSwitchRow(
                  key: const ValueKey('cashier-mute'),
                  value: !_silent,
                  onChanged: _push == true ? (on) => _setMuted(!on) : null,
                  icon: AppIcons.volume2,
                  title: 'صوت الإشعار',
                ),
                AppRow(
                  icon: AppIcons.settings,
                  title: 'إعدادات الإشعارات في الهاتف',
                  onTap: widget.notifications.openPhoneSettings,
                ),
              ],
            ),
            AppGroup(
              title: 'تنبيه الطلب الجديد والتطبيق مفتوح',
              children: [
                AppSwitchRow(
                  key: const ValueKey('cashier-order-sound'),
                  value: _orderSound,
                  onChanged: _setOrderSound,
                  icon: AppIcons.megaphone,
                  title: 'صوت التنبيه',
                ),
                AppSwitchRow(
                  key: const ValueKey('cashier-order-vibrate'),
                  value: _orderVibrate,
                  onChanged: _setOrderVibrate,
                  icon: AppIcons.vibrate,
                  title: 'الاهتزاز',
                  subtitle: 'يهتز الهاتف 3 مرات مع كل طلب جديد.',
                ),
              ],
            ),
            AppGroup(
              title: 'الموقع',
              children: [
                AppRow(
                  key: const ValueKey('cashier-location'),
                  icon: AppIcons.mapPin,
                  iconColor: _location == true
                      ? Palette.success
                      : Palette.muted,
                  title: _location == true ? 'الموقع مسموح' : 'السماح بالموقع',
                  subtitle: _location == true
                      ? 'يساعد في عرض المناديب القريبين على الخريطة.'
                      : 'اسمح بالموقع لعرض المناديب القريبين منك على الخريطة.',
                  onTap: _location == true ? null : _askLocation,
                ),
              ],
            ),
            AppGroup(
              title: 'المساعدة',
              children: [
                if (widget.onShowTour != null)
                  AppRow(
                    key: const ValueKey('cashier-show-tour'),
                    icon: AppIcons.circleHelp,
                    title: 'شرح التطبيق',
                    subtitle: 'جولة قصيرة في صفحة الطلبات.',
                    onTap: widget.onShowTour,
                  ),
                AppRow(
                  icon: AppIcons.phone,
                  iconColor: Palette.primary,
                  title: 'الاتصال بسنجوب',
                  subtitle: 'للحالات العاجلة: $sangoubSupportPhone',
                  onTap: () => _contact(callSangoub),
                ),
                AppRow(
                  icon: AppIcons.messageCircle,
                  iconColor: Palette.success,
                  title: 'مراسلة سنجوب',
                  subtitle: 'عبر واتساب، للحالات غير العاجلة.',
                  onTap: () => _contact(
                    () => openSangoubSupport(
                      'مرحبًا، أنا كاشير في ${widget.storeName} (${widget.email}) وأحتاج إلى مساعدة.',
                    ),
                  ),
                ),
                AppRow(
                  icon: AppIcons.layoutDashboard,
                  title: 'فتح لوحة المتجر',
                  subtitle: 'القائمة والأسعار والتقارير على الموقع.',
                  onTap: widget.onOpenDashboard,
                ),
              ],
            ),
            const SizedBox(height: 4),
            AppButton.outlined(
              'تسجيل الخروج',
              key: const ValueKey('cashier-signout'),
              icon: AppIcons.logOut,
              color: Palette.danger,
              onPressed: _signingOut ? null : _signOut,
            ),
            if (_version.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 14),
                child: Text(
                  'سنجوب - الإصدار $_version',
                  textAlign: TextAlign.center,
                  style: AppType.work.note(),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _header() {
    final name = _details.name.trim().isEmpty
        ? 'الكاشير'
        : _details.name.trim();
    return AppCard(
      child: Row(
        children: [
          CashierAvatar(name: name, url: _details.avatarUrl),
          const SizedBox(width: Gap.m),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, style: AppType.work.title()),
                Text(
                  'كاشير ${widget.storeName}',
                  style: AppType.work.note(color: Palette.primaryText),
                ),
                Text(
                  widget.email,
                  textDirection: TextDirection.ltr,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppType.work.note(),
                ),
                if (_details.phone.trim().isNotEmpty)
                  Text(
                    _details.phone,
                    textDirection: TextDirection.ltr,
                    style: AppType.work.note(),
                  ),
              ],
            ),
          ),
          if (widget.onSaveProfile != null) ...[
            const SizedBox(width: Gap.s),
            AppButton.outlined(
              'تعديل',
              key: const ValueKey('cashier-edit-profile'),
              onPressed: _edit,
            ),
          ],
        ],
      ),
    );
  }
}
