import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:permission_handler/permission_handler.dart' show openAppSettings;

import '../../core/services/cloudflare_r2_service.dart';
import '../../core/services/courier_profile.dart';
import '../../core/services/notification_service.dart';
import '../../providers/courier_controller.dart';
import '../../widgets/app_image.dart';
import 'courier_ui.dart';

/// This phone's notification switches; tests replace it.
class CourierNotificationSettings {
  const CourierNotificationSettings();

  Future<({bool enabled, bool muted})> load(String uid) async {
    final service = NotificationService.instance;
    final ready =
        await service.pushReady(uid) ??
        await service.permissionStatusName() == 'authorized';
    return (enabled: ready, muted: await service.isMuted(uid));
  }

  Future<bool> setEnabled(String uid, bool enabled) =>
      NotificationService.instance.setDeviceNotificationsEnabled(uid, enabled);

  Future<bool> setMuted(String uid, bool muted) =>
      NotificationService.instance.setMuted(uid, muted);

  Future<void> openPhoneSettings() => openAppSettings();
}

/// "حسابي": work and notification settings, everything recorded about the
/// courier, support and sign-out. The details open for reading; the courier
/// presses "تعديل" to change the ones the store and the customer see, and
/// asks the administration to change the rest.
class CourierProfileTab extends StatefulWidget {
  const CourierProfileTab({
    super.key,
    required this.controller,
    required this.email,
    required this.userId,
    required this.onNotifications,
    required this.onSignOut,
    this.onPushChanged,
    this.notifications = const CourierNotificationSettings(),
  });

  final CourierController controller;
  final String email;
  final String? userId;
  final VoidCallback onNotifications;
  final VoidCallback onSignOut;
  final VoidCallback? onPushChanged;
  final CourierNotificationSettings notifications;

  @override
  State<CourierProfileTab> createState() => _CourierProfileTabState();
}

class _CourierProfileTabState extends State<CourierProfileTab>
    with WidgetsBindingObserver {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _plate = TextEditingController();
  final _make = TextEditingController();
  final _model = TextEditingController();
  CourierProfile? _base;
  String _vehicle = 'motorcycle';
  String? _avatar;
  bool _box = false;
  bool _backpack = false;
  bool _saving = false;
  bool _uploading = false;
  bool _editing = false;

  /// Null until this phone answers.
  bool? _pushOn;
  bool _muted = false;
  bool _changingPush = false;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_takeProfile);
    _takeProfile();
    WidgetsBinding.instance.addObserver(this);
    _loadPush();
    if (widget.controller.record == null) widget.controller.refreshRecord();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // The courier may be back from the phone's notification settings.
    if (state == AppLifecycleState.resumed) _loadPush();
  }

  Future<void> _loadPush() async {
    final uid = widget.userId;
    if (uid == null || _changingPush) return;
    try {
      final state = await widget.notifications.load(uid);
      if (!mounted || _changingPush) return;
      setState(() {
        _pushOn = state.enabled;
        _muted = state.muted;
      });
    } catch (_) {
      if (mounted) setState(() => _pushOn ??= false);
    }
  }

  Future<void> _setPush(bool enabled) async {
    final uid = widget.userId;
    if (uid == null || _changingPush) return;
    setState(() => _changingPush = true);
    var saved = false;
    try {
      saved = await widget.notifications.setEnabled(uid, enabled);
    } catch (_) {
      // Read again below: the phone may have changed even so.
    }
    if (!mounted) return;
    setState(() => _changingPush = false);
    if (saved) {
      setState(() => _pushOn = enabled);
      _say(enabled ? 'الإشعارات تعمل على هذا الهاتف.' : 'أوقفت الإشعارات على هذا الهاتف.');
    } else {
      await _loadPush();
      if (!mounted) return;
      if (enabled && _pushOn != true) {
        _say('اسمح بإشعارات سنجوب من إعدادات الهاتف.', error: true);
        await widget.notifications.openPhoneSettings();
      } else if (!enabled && _pushOn == true) {
        _say('تعذر إيقاف الإشعارات. أعد المحاولة.', error: true);
      }
    }
    widget.onPushChanged?.call();
  }

  Future<void> _setMuted(bool muted) async {
    final uid = widget.userId;
    if (uid == null || _changingPush) return;
    setState(() => _changingPush = true);
    var saved = false;
    try {
      saved = await widget.notifications.setMuted(uid, muted);
    } catch (_) {
      saved = false;
    }
    if (!mounted) return;
    setState(() {
      _changingPush = false;
      if (saved) _muted = muted;
    });
    if (saved) {
      _say(muted ? 'ستظهر الإشعارات بدون صوت.' : 'عاد صوت الإشعارات.');
    } else {
      _say('تعذر حفظ الاختيار. تحقق من الإنترنت وأعد المحاولة.', error: true);
    }
  }

  Future<void> _setWorking(bool working) async {
    final saved = await widget.controller.setWorking(working);
    if (saved) {
      _say(working ? 'بدأت العمل.' : 'أوقفت العمل.');
    } else {
      _say(widget.controller.error ?? 'تعذر حفظ حالة العمل.', error: true);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.controller.removeListener(_takeProfile);
    for (final field in [_name, _phone, _plate, _make, _model]) {
      field.dispose();
    }
    super.dispose();
  }

  /// Fills the form once the profile arrives, without overwriting edits.
  void _takeProfile() {
    final profile = widget.controller.profile;
    if (profile == null || identical(profile, _base)) return;
    _base = profile;
    if (_editing) return;
    setState(() => _fill(profile));
  }

  void _fill(CourierProfile profile) {
    _name.text = profile.fullName;
    _phone.text = profile.phone;
    _plate.text = profile.vehiclePlate;
    _make.text = profile.vehicleMake;
    _model.text = profile.vehicleModel;
    _vehicle = profile.vehicleType;
    _avatar = profile.avatarUrl;
    _box = profile.hasThermalBox;
    _backpack = profile.hasThermalBackpack;
  }

  void _cancelEdit() => setState(() {
    _editing = false;
    _fill(_base ?? const CourierProfile());
  });

  Future<void> _pickAvatar() async {
    final owner = widget.userId;
    if (owner == null || _uploading) return;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (sheet) => Directionality(
        textDirection: TextDirection.rtl,
        child: SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const Icon(Icons.camera_alt_outlined),
                title: const Text('التقاط صورة'),
                onTap: () => Navigator.pop(sheet, ImageSource.camera),
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_outlined),
                title: const Text('اختيار من الصور'),
                onTap: () => Navigator.pop(sheet, ImageSource.gallery),
              ),
            ],
          ),
        ),
      ),
    );
    if (source == null || !mounted) return;
    final overlay = courierOverlay(context);
    try {
      final picked = await ImagePicker().pickImage(
        source: source,
        maxWidth: 600,
        maxHeight: 600,
        imageQuality: 85,
      );
      if (picked == null || !mounted) return;
      setState(() => _uploading = true);
      final url = await CloudflareR2Service.uploadUserAvatar(
        imageBytes: await picked.readAsBytes(),
        userId: owner,
        contentType: picked.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg',
        persistProfile: false,
      );
      if (!mounted) return;
      if (_editing) {
        setState(() => _avatar = url);
      } else {
        // Changed straight from the picture: nothing else waits for "حفظ".
        await widget.controller.saveProfile((_base ?? const CourierProfile()).copyWith(avatarUrl: url));
        _say('تم حفظ صورتك.');
      }
    } catch (_) {
      showCourierToast(overlay, 'تعذر رفع الصورة. أعد المحاولة.', kind: CourierToastKind.error);
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _save() async {
    final base = _base ?? const CourierProfile();
    if (_name.text.trim().length < 2) {
      _say('اكتب اسمك كما يظهر للعميل.', error: true);
      return;
    }
    if (!RegExp(r'^\+?[0-9]{10,14}$').hasMatch(_phone.text.trim())) {
      _say('اكتب رقم هاتف صحيح ليتصل بك العميل والمتجر.', error: true);
      return;
    }
    setState(() => _saving = true);
    try {
      await widget.controller.saveProfile(
        base.copyWith(
          fullName: _name.text,
          phone: _phone.text,
          avatarUrl: _avatar,
          vehicleType: _vehicle,
          vehiclePlate: _plate.text,
          vehicleMake: _make.text,
          vehicleModel: _model.text,
          hasThermalBox: _box,
          hasThermalBackpack: _backpack,
        ),
      );
      if (mounted) setState(() => _editing = false);
      _say('تم حفظ بياناتك.');
    } catch (_) {
      _say('تعذر حفظ البيانات. تحقق من الإنترنت وأعد المحاولة.', error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _say(String text, {bool error = false}) {
    if (!mounted) return;
    showCourierToast(courierOverlay(context), text, kind: error ? CourierToastKind.error : CourierToastKind.success);
  }

  InputDecoration _field(String label, {String? hint, IconData? icon}) => InputDecoration(
    labelText: label,
    hintText: hint,
    prefixIcon: icon == null ? null : Icon(icon, size: 20, color: CourierColors.muted),
    filled: true,
    fillColor: CourierColors.canvas,
    labelStyle: courierText(13, color: CourierColors.muted),
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: BorderSide.none,
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: const BorderSide(color: CourierColors.orange, width: 1.4),
    ),
  );

  static const _vehicleIcons = <String, IconData>{
    'motorcycle': Icons.two_wheeler_rounded,
    'car': Icons.directions_car_filled_rounded,
    'auto': Icons.electric_moped_rounded,
    'bicycle': Icons.pedal_bike_rounded,
  };

  Widget _hero(bool approved) {
    final month = widget.controller.earnings?.month;
    final week = widget.controller.earnings?.week;
    final avatar = _avatar == null
        ? Container(
            width: 84,
            height: 84,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                colors: [Color(0xFFFF8A3D), CourierColors.orange],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              shape: BoxShape.circle,
            ),
            child: Text(
              _name.text.trim().isEmpty ? 'ك' : _name.text.trim().characters.first,
              style: courierText(34, weight: FontWeight.w900, color: Colors.white),
            ),
          )
        : AppImage(
            urlOrPath: _avatar,
            width: 84,
            height: 84,
            borderRadius: BorderRadius.circular(42),
            fallbackIcon: Icons.person_rounded,
          );
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 20, 16, 16),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF14213D), CourierColors.navy],
          begin: Alignment.topRight,
          end: Alignment.bottomLeft,
        ),
        borderRadius: BorderRadius.circular(24),
      ),
      child: Column(
        children: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: approved ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
                    width: 2.5,
                  ),
                ),
                child: avatar,
              ),
              if (_editing || _base != null)
              PositionedDirectional(
                bottom: -4,
                end: -4,
                child: Material(
                  color: CourierColors.orange,
                  shape: const CircleBorder(side: BorderSide(color: Colors.white, width: 2)),
                  child: InkWell(
                    key: const ValueKey('courier-photo-change'),
                    customBorder: const CircleBorder(),
                    onTap: _pickAvatar,
                    child: Padding(
                      padding: const EdgeInsets.all(8),
                      child: _uploading
                          ? const SizedBox.square(
                              dimension: 16,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Icon(Icons.photo_camera_rounded, size: 16, color: Colors.white),
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            _name.text.trim().isEmpty ? 'كابتن سنجوب' : _name.text.trim(),
            style: courierText(19, weight: FontWeight.w900, color: Colors.white),
          ),
          Text(widget.email, textDirection: TextDirection.ltr, style: courierText(12, color: Colors.white60)),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
            decoration: BoxDecoration(
              color: (approved ? const Color(0xFF34D399) : const Color(0xFFFBBF24)).withValues(alpha: 0.16),
              borderRadius: BorderRadius.circular(99),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  approved ? Icons.verified_rounded : Icons.hourglass_top_rounded,
                  size: 15,
                  color: approved ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
                ),
                const SizedBox(width: 6),
                Text(
                  approved ? 'كابتن معتمد في سنجوب' : 'بانتظار اعتماد الإدارة',
                  style: courierText(12, weight: FontWeight.w800, color: approved ? const Color(0xFF6EE7B7) : const Color(0xFFFCD34D)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.symmetric(vertical: 10),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.07),
              borderRadius: BorderRadius.circular(16),
            ),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _HeroStat(label: 'توصيلات الأسبوع', value: week == null ? '-' : '${week.count}'),
                  Container(width: 1, color: Colors.white.withValues(alpha: 0.1)),
                  _HeroStat(label: 'توصيلات الشهر', value: month == null ? '-' : '${month.count}'),
                  Container(width: 1, color: Colors.white.withValues(alpha: 0.1)),
                  _HeroStat(
                    label: 'متوسط التوصيل',
                    value: month?.averageMinutes == null ? '-' : '${month!.averageMinutes!.round()} د',
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _vehiclePicker() => GridView.count(
    crossAxisCount: 4,
    shrinkWrap: true,
    physics: const NeverScrollableScrollPhysics(),
    mainAxisSpacing: 8,
    crossAxisSpacing: 8,
    childAspectRatio: 0.82,
    children: [
      for (final entry in CourierProfile.vehicleNames.entries)
        _VehicleChoice(
          key: ValueKey('courier-vehicle-${entry.key}'),
          icon: _vehicleIcons[entry.key] ?? Icons.two_wheeler_rounded,
          label: entry.value,
          selected: _vehicle == entry.key,
          onTap: () => setState(() => _vehicle = entry.key),
        ),
    ],
  );

  Widget _gear({
    Key? key,
    required IconData icon,
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool>? onChanged,
  }) => InkWell(
    key: key,
    borderRadius: BorderRadius.circular(14),
    onTap: onChanged == null ? null : () => onChanged(!value),
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: value ? CourierColors.greenSoft : CourierColors.canvas,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(icon, size: 20, color: value ? CourierColors.green : CourierColors.muted),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: courierText(13.5, weight: FontWeight.w800)),
                Text(subtitle, style: courierText(11.5, color: CourierColors.muted)),
              ],
            ),
          ),
          Switch.adaptive(value: value, activeTrackColor: CourierColors.green, onChanged: onChanged),
        ],
      ),
    ),
  );

  Widget _tile({
    Key? key,
    required IconData icon,
    required Color color,
    required String title,
    String? subtitle,
    required VoidCallback onTap,
    bool chevron = true,
  }) => Material(
    type: MaterialType.transparency,
    child: ListTile(
      key: key,
      onTap: onTap,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14),
      leading: Container(
        width: 38,
        height: 38,
        decoration: BoxDecoration(color: color.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(12)),
        child: Icon(icon, size: 20, color: color),
      ),
      title: Text(title, style: courierText(14, weight: FontWeight.w800, color: color == CourierColors.red ? color : CourierColors.ink)),
      subtitle: subtitle == null ? null : Text(subtitle, style: courierText(12, color: CourierColors.muted)),
      trailing: chevron ? const Icon(Icons.chevron_left_rounded, color: CourierColors.muted) : null,
    ),
  );

  Widget _line(String label, String value, {Color? color}) => CourierRow(
    label,
    value.trim().isEmpty ? 'غير مسجل' : value.trim(),
    valueColor: value.trim().isEmpty ? CourierColors.amber : color,
  );

  static const _divider = Divider(height: 1, color: CourierColors.line);

  Widget _settings() {
    final controller = widget.controller;
    final pushOn = _pushOn ?? false;
    final waiting = _pushOn == null || _changingPush;
    return CourierPanel(
      key: const ValueKey('courier-settings'),
      title: 'الإعدادات',
      icon: Icons.settings_rounded,
      child: Column(
        children: [
          _gear(
            key: const ValueKey('courier-setting-work'),
            icon: Icons.power_settings_new_rounded,
            title: controller.offDuty ? 'أنت متوقف عن العمل' : 'أنت تعمل الآن',
            subtitle: controller.offDuty
                ? 'شغّله عندما تعود لاستقبال الطلبات'
                : 'أوقفه عند الراحة ليعرف المتجر أنك غير متاح',
            value: !controller.offDuty,
            onChanged: controller.changingDuty || controller.record == null ? null : _setWorking,
          ),
          _divider,
          _gear(
            key: const ValueKey('courier-setting-push'),
            icon: pushOn ? Icons.notifications_active_rounded : Icons.notifications_off_rounded,
            title: 'إشعارات هذا الهاتف',
            subtitle: _pushOn == null
                ? 'جارٍ الفحص...'
                : pushOn
                ? 'تصلك الطلبات والشاشة مقفولة'
                : 'متوقفة، لن يصلك الطلب والتطبيق مقفول',
            value: pushOn,
            onChanged: waiting ? null : _setPush,
          ),
          _divider,
          _gear(
            key: const ValueKey('courier-setting-mute'),
            icon: _muted ? Icons.volume_off_rounded : Icons.volume_up_rounded,
            title: 'كتم صوت الإشعارات',
            subtitle: _muted ? 'يظهر الإشعار بدون صوت' : 'يصلك كل طلب بصوت سنجوب',
            value: _muted,
            onChanged: waiting || !pushOn ? null : _setMuted,
          ),
          _divider,
          _tile(
            key: const ValueKey('courier-setting-phone'),
            icon: Icons.phonelink_setup_rounded,
            color: CourierColors.blue,
            title: 'إعدادات الإشعارات في الهاتف',
            subtitle: 'شاشة القفل والشعار والصوت',
            onTap: widget.notifications.openPhoneSettings,
          ),
        ],
      ),
    );
  }

  List<Widget> _details(CourierProfile? profile) => [
    CourierPanel(
      title: 'بياناتي',
      icon: Icons.badge_rounded,
      trailing: TextButton.icon(
        key: const ValueKey('courier-profile-edit'),
        onPressed: profile == null ? null : () => setState(() => _editing = true),
        icon: const Icon(Icons.edit_rounded, size: 16),
        label: const Text('تعديل'),
      ),
      child: Column(
        children: [
          _line('الاسم', profile?.fullName ?? ''),
          _line('رقم الهاتف', profile?.phone ?? ''),
          _line('البريد', widget.email),
          _line(
            'جهة العمل',
            profile?.storeCourier ?? false
                ? (widget.controller.record?.storeName ?? '')
                : 'سنجوب',
          ),
        ],
      ),
    ),
    const SizedBox(height: 12),
    CourierPanel(
      title: 'وسيلة التوصيل',
      icon: Icons.two_wheeler_rounded,
      child: Column(
        children: [
          _line('النوع', profile?.vehicleRecorded ?? false ? profile!.vehicleName : ''),
          _line('رقم اللوحة', profile?.vehiclePlate ?? ''),
          _line('الماركة', profile?.vehicleMake ?? ''),
          _line('الموديل', profile?.vehicleModel ?? ''),
          _line('صندوق حراري مثبت', profile?.hasThermalBox ?? false ? 'موجود' : 'لا يوجد'),
          _line('حقيبة ظهر عازلة', profile?.hasThermalBackpack ?? false ? 'موجودة' : 'لا توجد'),
        ],
      ),
    ),
  ];

  List<Widget> _form() => [
    CourierPanel(
      title: 'تعديل بياناتي',
      icon: Icons.badge_rounded,
      child: Column(
        children: [
          TextField(
            key: const ValueKey('courier-profile-name'),
            controller: _name,
            onChanged: (_) => setState(() {}),
            decoration: _field('الاسم كما يظهر للعميل', icon: Icons.person_outline_rounded),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            textDirection: TextDirection.ltr,
            decoration: _field('رقم الهاتف', hint: '01xxxxxxxxx', icon: Icons.phone_outlined),
          ),
        ],
      ),
    ),
    const SizedBox(height: 12),
    CourierPanel(
      title: 'وسيلة التوصيل',
      icon: Icons.two_wheeler_rounded,
      child: Column(
        children: [
          _vehiclePicker(),
          const SizedBox(height: 12),
          TextField(
            controller: _plate,
            decoration: _field('رقم اللوحة', hint: 'مثال: س ع ق 194', icon: Icons.pin_outlined),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: TextField(controller: _make, decoration: _field('الماركة'))),
              const SizedBox(width: 10),
              Expanded(child: TextField(controller: _model, decoration: _field('الموديل'))),
            ],
          ),
          const SizedBox(height: 8),
          _gear(
            icon: Icons.inventory_2_rounded,
            title: 'صندوق حراري مثبت',
            subtitle: 'يحفظ الطلبات الكبيرة ساخنة أو باردة',
            value: _box,
            onChanged: (value) => setState(() => _box = value),
          ),
          _divider,
          _gear(
            icon: Icons.backpack_rounded,
            title: 'حقيبة ظهر عازلة',
            subtitle: 'مناسبة لطلبات المطاعم والمشروبات',
            value: _backpack,
            onChanged: (value) => setState(() => _backpack = value),
          ),
        ],
      ),
    ),
    const SizedBox(height: 12),
    FilledButton.icon(
      key: const ValueKey('courier-profile-save'),
      style: courierPrimaryButton(CourierColors.orange),
      onPressed: _saving || _uploading ? null : _save,
      icon: _saving
          ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
          : const Icon(Icons.check_rounded),
      label: const Text('حفظ التعديلات'),
    ),
    const SizedBox(height: 8),
    OutlinedButton(
      key: const ValueKey('courier-profile-cancel'),
      style: courierSecondaryButton(),
      onPressed: _saving || _uploading ? null : _cancelEdit,
      child: const Text('إلغاء'),
    ),
  ];

  Widget _recordPanel() {
    final record = widget.controller.record;
    final expiry = DateTime.tryParse(record?.licenseExpiryDate ?? '');
    final now = DateTime.now();
    final expired = expiry != null && expiry.isBefore(DateTime(now.year, now.month, now.day));
    Color? check(String status) => switch (status) {
      'passed' => CourierColors.green,
      'failed' => CourierColors.red,
      _ => null,
    };
    return CourierPanel(
      key: const ValueKey('courier-record'),
      title: 'بياناتي لدى الإدارة',
      icon: Icons.verified_user_rounded,
      child: record == null
          ? widget.controller.recordFailed
                ? Column(
                    children: [
                      Text('تعذر تحميل البيانات.', style: courierText(13, color: CourierColors.red)),
                      TextButton(
                        onPressed: widget.controller.refreshRecord,
                        child: const Text('إعادة المحاولة'),
                      ),
                    ],
                  )
                : const Center(
                    child: Padding(
                      padding: EdgeInsets.all(12),
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _line('الرقم القومي', record.nationalId),
                _line('هاتف الطوارئ', record.emergencyPhone),
                _line('العنوان الحالي', record.currentAddress),
                _line('عنوان البطاقة', record.idCardAddress),
                const Divider(height: 20, color: CourierColors.line),
                _line('رقم رخصة القيادة', record.drivingLicenseNumber),
                _line('تاريخ إصدار الرخصة', record.licenseIssueDate),
                _line(
                  'تاريخ انتهاء الرخصة',
                  expired ? '${record.licenseExpiryDate} (منتهية)' : record.licenseExpiryDate,
                  color: expired ? CourierColors.red : null,
                ),
                _line('سنة صنع المركبة', record.vehicleYear),
                const Divider(height: 20, color: CourierColors.line),
                _line('تحليل المخدرات', record.drugTest, color: check(record.drugTestStatus)),
                _line('تاريخ التحليل', record.drugTestDate),
                _line('الفيش الجنائي', record.criminalRecord, color: check(record.criminalRecordStatus)),
                _line('تاريخ الفيش', record.criminalRecordDate),
                const SizedBox(height: 10),
                Text(
                  'هذه البيانات تسجلها الإدارة بعد مراجعة المستندات.',
                  style: courierText(12, color: CourierColors.muted, height: 1.5),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  key: const ValueKey('courier-record-request'),
                  style: courierSecondaryButton(),
                  onPressed: () => courierOpenWhatsApp(
                    courierSupportPhone,
                    'مرحبًا، أنا كابتن في سنجوب (${widget.email}) وأريد تعديل بياناتي المسجلة لدى الإدارة.',
                  ),
                  icon: const Icon(Icons.edit_note_rounded, size: 20),
                  label: const Text('طلب تعديل من الإدارة'),
                ),
              ],
            ),
    );
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.controller,
    builder: (context, _) => _page(),
  );

  Widget _page() {
    final profile = widget.controller.profile;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        _hero(profile?.approved ?? true),
        const SizedBox(height: 14),
        if (_editing) ..._form() else ...[
          _settings(),
          const SizedBox(height: 12),
          ..._details(profile),
          const SizedBox(height: 12),
          _recordPanel(),
        ],
        const SizedBox(height: 16),
        CourierPanel(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(
            children: [
              _tile(
                icon: Icons.notifications_rounded,
                color: CourierColors.orange,
                title: 'الإشعارات',
                subtitle: 'كل ما وصلك من طلبات وتنبيهات',
                onTap: widget.onNotifications,
              ),
              const Divider(height: 1, indent: 16, endIndent: 16, color: CourierColors.line),
              _tile(
                icon: Icons.support_agent_rounded,
                color: CourierColors.green,
                title: 'دعم كباتن سنجوب',
                subtitle: 'واتساب فريق العمليات',
                onTap: () => courierOpenWhatsApp(courierSupportPhone, 'مرحبًا، أنا كابتن في سنجوب وأحتاج مساعدة.'),
              ),
              const Divider(height: 1, indent: 16, endIndent: 16, color: CourierColors.line),
              _tile(
                key: const ValueKey('courier-profile-sign-out'),
                icon: Icons.logout_rounded,
                color: CourierColors.red,
                title: 'تسجيل الخروج',
                onTap: widget.onSignOut,
                chevron: false,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _HeroStat extends StatelessWidget {
  const _HeroStat({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Column(
      children: [
        Text(value, style: courierText(18, weight: FontWeight.w900, color: Colors.white, height: 1.2)),
        const SizedBox(height: 2),
        Text(label, style: courierText(11, color: Colors.white60)),
      ],
    ),
  );
}

class _VehicleChoice extends StatelessWidget {
  const _VehicleChoice({
    super.key,
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: selected ? CourierColors.orangeSoft : CourierColors.canvas,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(14),
      side: BorderSide(color: selected ? CourierColors.orange : Colors.transparent, width: 1.5),
    ),
    child: InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 26, color: selected ? CourierColors.orange : CourierColors.muted),
            const SizedBox(height: 6),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 2,
              style: courierText(11, weight: FontWeight.w800, color: selected ? CourierColors.orange : CourierColors.body, height: 1.2),
            ),
          ],
        ),
      ),
    ),
  );
}
