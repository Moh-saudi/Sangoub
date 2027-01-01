import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../core/services/cashier_alerts.dart';
import '../../core/services/sangoub_support.dart';
import '../courier/courier_profile_tab.dart' show CourierNotificationSettings;
import 'cashier_profile_sheet.dart';
import 'cashier_style.dart';

const _ink = CashierColors.ink;
const _muted = CashierColors.muted;
const _orange = CashierColors.orange;
const _green = CashierColors.green;
const _red = CashierColors.red;
const _line = CashierColors.line;

TextStyle _text(
  double size, {
  Color color = _ink,
  FontWeight weight = FontWeight.w700,
}) => GoogleFonts.cairo(fontSize: size, color: color, fontWeight: weight);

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
        _say('الإشعارات مقفولة من إعدادات الموبايل. افتحها وفعّل سنجوب.');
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
    _say('بياناتك اتحفظت.');
  }

  Future<void> _support() async {
    final opened = await openSangoubSupport(
      'أهلًا سنجوب، أنا كاشير في ${widget.storeName} (${widget.email}) ومحتاج مساعدة.',
    );
    if (!opened) _say('تعذر فتح واتساب. كلّمنا على 01029613338.');
  }

  Future<void> _signOut() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('تسجيل الخروج', style: _text(18, weight: FontWeight.w800)),
        content: Text(
          'بعد الخروج مش هتوصلك طلبات ${widget.storeName} على الموبايل ده.',
          style: _text(14, color: _muted, weight: FontWeight.w600),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text('إلغاء', style: _text(14)),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: _red),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text('خروج', style: _text(14, color: Colors.white)),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _signingOut = true);
    final navigator = Navigator.of(context);
    await widget.onSignOut();
    if (navigator.mounted && navigator.canPop()) navigator.pop();
  }

  void _say(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message, style: _text(13, color: Colors.white)),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: CashierColors.canvas,
        appBar: AppBar(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.white,
          title: Text('حسابي', style: _text(17, weight: FontWeight.w800)),
        ),
        body: ListView(
          padding: cashierListPadding(context),
          children: [
            _header(),
            const SizedBox(height: 16),
            _Group(
              title: 'إشعارات الطلبات',
              children: [
                SwitchListTile(
                  key: const ValueKey('cashier-push'),
                  value: _push ?? false,
                  activeThumbColor: _orange,
                  onChanged: _push == null || _busy ? null : _setPush,
                  secondary: Icon(
                    _push == true
                        ? Icons.notifications_active_rounded
                        : Icons.notifications_off_rounded,
                    color: _push == true ? _green : _muted,
                  ),
                  title: Text('إشعارات الطلبات الجديدة', style: _text(14)),
                  subtitle: Text(
                    _push == null
                        ? 'جارٍ التحقق…'
                        : _push!
                        ? 'شغالة: هيوصلك إشعار بكل طلب حتى والتطبيق مقفول.'
                        : 'مقفولة: مش هيوصلك إشعار لما التطبيق يكون مقفول.',
                    style: _text(12, color: _muted, weight: FontWeight.w600),
                  ),
                ),
                SwitchListTile(
                  key: const ValueKey('cashier-mute'),
                  value: !_silent,
                  activeThumbColor: _orange,
                  onChanged: _push == true ? (on) => _setMuted(!on) : null,
                  secondary: const Icon(Icons.volume_up_rounded, color: _muted),
                  title: Text('صوت الإشعار', style: _text(14)),
                ),
                _Row(
                  icon: Icons.settings_rounded,
                  title: 'إعدادات الإشعارات في الموبايل',
                  onTap: widget.notifications.openPhoneSettings,
                ),
              ],
            ),
            _Group(
              title: 'تنبيه الطلب الجديد والتطبيق مفتوح',
              children: [
                SwitchListTile(
                  key: const ValueKey('cashier-order-sound'),
                  value: _orderSound,
                  activeThumbColor: _orange,
                  onChanged: _setOrderSound,
                  secondary: const Icon(Icons.campaign_rounded, color: _muted),
                  title: Text('صوت التنبيه', style: _text(14)),
                ),
                SwitchListTile(
                  key: const ValueKey('cashier-order-vibrate'),
                  value: _orderVibrate,
                  activeThumbColor: _orange,
                  onChanged: _setOrderVibrate,
                  secondary: const Icon(Icons.vibration_rounded, color: _muted),
                  title: Text('الاهتزاز', style: _text(14)),
                  subtitle: Text(
                    'الموبايل يهتز ٣ مرات مع كل طلب جديد.',
                    style: _text(12, color: _muted, weight: FontWeight.w600),
                  ),
                ),
              ],
            ),
            _Group(
              title: 'الموقع',
              children: [
                _Row(
                  key: const ValueKey('cashier-location'),
                  icon: Icons.location_on_rounded,
                  iconColor: _location == true ? _green : _muted,
                  title: _location == true ? 'الموقع مسموح' : 'السماح بالموقع',
                  subtitle: _location == true
                      ? 'بيساعد في عرض المناديب القريبين على الخريطة.'
                      : 'اسمح بالموقع عشان تشوف المناديب القريبين منك على الخريطة.',
                  onTap: _location == true ? null : _askLocation,
                ),
              ],
            ),
            _Group(
              title: 'المساعدة',
              children: [
                _Row(
                  icon: Icons.support_agent_rounded,
                  title: 'كلّم دعم سنجوب',
                  subtitle: 'واتساب: 01029613338',
                  onTap: _support,
                ),
                _Row(
                  icon: Icons.dashboard_rounded,
                  title: 'فتح لوحة المتجر',
                  subtitle: 'المنيو والأسعار والتقارير على الموقع.',
                  onTap: widget.onOpenDashboard,
                ),
              ],
            ),
            const SizedBox(height: 4),
            OutlinedButton.icon(
              key: const ValueKey('cashier-signout'),
              style: OutlinedButton.styleFrom(
                foregroundColor: _red,
                side: const BorderSide(color: Color(0xFFFECACA)),
                minimumSize: const Size.fromHeight(50),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                ),
              ),
              onPressed: _signingOut ? null : _signOut,
              icon: const Icon(Icons.logout_rounded),
              label: Text('تسجيل الخروج', style: _text(15, color: _red)),
            ),
            if (_version.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 14),
                child: Text(
                  'سنجوب - الإصدار $_version',
                  textAlign: TextAlign.center,
                  style: _text(12, color: _muted, weight: FontWeight.w600),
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
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _line),
      ),
      child: Row(
        children: [
          CashierAvatar(name: name, url: _details.avatarUrl),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, style: _text(18, weight: FontWeight.w800)),
                Text(
                  widget.email,
                  textDirection: TextDirection.ltr,
                  style: _text(13, color: _muted, weight: FontWeight.w600),
                ),
                if (_details.phone.trim().isNotEmpty)
                  Text(
                    _details.phone,
                    textDirection: TextDirection.ltr,
                    style: _text(13, color: _muted, weight: FontWeight.w600),
                  ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    _Chip(widget.storeName, color: _orange),
                    const _Chip('كاشير', color: _green),
                  ],
                ),
                if (widget.onSaveProfile != null)
                  TextButton.icon(
                    key: const ValueKey('cashier-edit-profile'),
                    style: TextButton.styleFrom(
                      foregroundColor: _orange,
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(0, 44),
                    ),
                    onPressed: _edit,
                    icon: const Icon(Icons.edit_rounded, size: 16),
                    label: Text(
                      'تعديل بياناتي',
                      style: _text(13, color: _orange),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip(this.label, {required this.color});
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(20),
    ),
    child: Text(label, style: _text(12, color: color)),
  );
}

class _Group extends StatelessWidget {
  const _Group({required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 0, 4, 6),
          child: Text(title, style: _text(13, color: _muted)),
        ),
        Material(
          color: Colors.white,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: const BorderSide(color: _line),
          ),
          child: Column(children: children),
        ),
      ],
    ),
  );
}

class _Row extends StatelessWidget {
  const _Row({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.onTap,
    this.iconColor = _muted,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Color iconColor;
  final FutureOr<void> Function()? onTap;

  @override
  Widget build(BuildContext context) => ListTile(
    leading: Icon(icon, color: iconColor),
    title: Text(title, style: _text(14)),
    subtitle: subtitle == null
        ? null
        : Text(
            subtitle!,
            style: _text(12, color: _muted, weight: FontWeight.w600),
          ),
    trailing: onTap == null
        ? null
        : const Icon(Icons.chevron_left_rounded, color: _muted),
    onTap: onTap == null ? null : () => onTap!(),
  );
}
