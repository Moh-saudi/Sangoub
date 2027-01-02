import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:permission_handler/permission_handler.dart'
    show openAppSettings;

import '../../core/services/cloudflare_r2_service.dart';
import '../../core/services/courier_profile.dart';
import '../../core/services/notification_service.dart';
import '../../design/design.dart';
import '../../providers/courier_controller.dart';
import '../../widgets/courier_photo.dart';
import '../../core/services/sangoub_support.dart';
import '../../widgets/sangoub_contact.dart';
import 'courier_tasks_tab.dart' show changeDuty;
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
      _say(
        enabled
            ? 'الإشعارات مفعّلة على هذا الهاتف.'
            : 'أُوقفت الإشعارات على هذا الهاتف.',
      );
    } else {
      await _loadPush();
      if (!mounted) return;
      if (enabled && _pushOn != true) {
        _say('اسمح بإشعارات سنجوب من إعدادات الهاتف.', error: true);
        await widget.notifications.openPhoneSettings();
      } else if (!enabled && _pushOn == true) {
        _say('تعذّر إيقاف الإشعارات. أعد المحاولة.', error: true);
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
      _say(muted ? 'ستظهر الإشعارات بدون صوت.' : 'تم تفعيل صوت الإشعارات.');
    } else {
      _say(
        'تعذّر حفظ الاختيار. تحقق من الإنترنت ثم أعد المحاولة.',
        error: true,
      );
    }
  }

  Future<void> _setWorking(bool working) async {
    await changeDuty(context, widget.controller, working);
    if (!mounted) return;
    final problem = widget.controller.error;
    if (problem != null) {
      _say(problem, error: true);
    } else {
      _say(working ? 'أنت الآن في الخدمة.' : 'أنت الآن خارج الخدمة.');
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
    final source = await showAppSheet<ImageSource>(
      context,
      builder: (sheet) => AppSheet(
        title: 'الصورة الشخصية',
        onClose: () => Navigator.pop(sheet),
        first: AppButton(
          'الكاميرا',
          icon: AppIcons.camera,
          onPressed: () => Navigator.pop(sheet, ImageSource.camera),
        ),
        second: AppButton.outlined(
          'الصور',
          icon: AppIcons.image,
          onPressed: () => Navigator.pop(sheet, ImageSource.gallery),
        ),
        child: Text(
          'اختر صورة واضحة لوجهك. يتعرف عليك الكاشير والعميل من خلالها.',
          style: AppType.work.body(color: Palette.body),
        ),
      ),
    );
    if (source == null || !mounted) return;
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
        contentType: picked.name.toLowerCase().endsWith('.png')
            ? 'image/png'
            : 'image/jpeg',
        persistProfile: false,
      );
      if (!mounted) return;
      if (_editing) {
        setState(() => _avatar = url);
      } else {
        // Changed straight from the picture: nothing else waits for "حفظ".
        await widget.controller.saveProfile(
          (_base ?? const CourierProfile()).copyWith(avatarUrl: url),
        );
        _say('تم حفظ صورتك.');
      }
    } catch (_) {
      _say('تعذّر رفع الصورة. أعد المحاولة.', error: true);
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _save() async {
    final base = _base ?? const CourierProfile();
    if (_name.text.trim().length < 2) {
      _say('أدخل اسمك كما سيظهر للعميل.', error: true);
      return;
    }
    if (!RegExp(r'^\+?[0-9]{10,14}$').hasMatch(_phone.text.trim())) {
      _say('أدخل رقم هاتف صحيحًا ليتواصل معك العميل والمتجر.', error: true);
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
      _say('تعذّر حفظ بياناتك. تحقق من الإنترنت ثم أعد المحاولة.', error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _say(String text, {bool error = false}) {
    if (!mounted) return;
    showAppMessage(
      context,
      text,
      kind: error ? MessageKind.problem : MessageKind.done,
    );
  }

  static const _vehicleIcons = <String, IconData>{
    'motorcycle': AppIcons.motorbike,
    'car': AppIcons.car,
    'auto': AppIcons.motorbike,
    'bicycle': AppIcons.bike,
  };

  Widget _who(bool approved) => AppCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            CourierPhoto(url: _avatar, size: 72),
            const SizedBox(width: Gap.m),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _name.text.trim().isEmpty
                        ? 'كابتن سنجوب'
                        : _name.text.trim(),
                    style: context.type.page(),
                  ),
                  Text(
                    widget.email,
                    textDirection: TextDirection.ltr,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: context.type.note(),
                  ),
                  const SizedBox(height: Gap.xs),
                  approved
                      ? const CourierBadge(
                          'كابتن معتمد',
                          tone: Tone.good,
                          icon: AppIcons.badgeCheck,
                        )
                      : const CourierBadge(
                          'بانتظار موافقة الإدارة',
                          tone: Tone.warn,
                          icon: AppIcons.hourglass,
                        ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: Gap.m),
        AppButtonRow(
          first: AppButton.outlined(
            'تغيير الصورة',
            key: const ValueKey('courier-photo-change'),
            icon: AppIcons.camera,
            busy: _uploading,
            onPressed: _base == null ? null : _pickAvatar,
          ),
          second: _editing
              ? null
              : AppButton.outlined(
                  'تعديل بياناتي',
                  key: const ValueKey('courier-profile-edit'),
                  icon: AppIcons.pencil,
                  onPressed: _base == null
                      ? null
                      : () => setState(() => _editing = true),
                ),
        ),
      ],
    ),
  );

  Widget _line(String label, String value, {Color color = Palette.ink}) {
    final missing = value.trim().isEmpty;
    return CourierRow(
      label,
      missing ? 'غير مسجل' : value.trim(),
      valueColor: missing ? Palette.warning : color,
    );
  }

  Widget _settings() {
    final controller = widget.controller;
    final pushOn = _pushOn ?? false;
    final waiting = _pushOn == null || _changingPush;
    return AppGroup(
      key: const ValueKey('courier-settings'),
      title: 'الإعدادات',
      children: [
        AppSwitchRow(
          key: const ValueKey('courier-setting-work'),
          icon: AppIcons.power,
          iconColor: controller.offDuty ? Palette.muted : Palette.success,
          title: controller.offDuty ? 'أنت خارج الخدمة' : 'أنت في الخدمة',
          subtitle: controller.offDuty
              ? 'فعّله عند عودتك لتصلك الطلبات'
              : 'أوقفه وقت الراحة فلا تصلك طلبات جديدة',
          value: !controller.offDuty,
          onChanged:
              controller.changingDuty ||
                  controller.switching ||
                  controller.record == null
              ? null
              : _setWorking,
        ),
        AppSwitchRow(
          key: const ValueKey('courier-setting-push'),
          icon: pushOn ? AppIcons.bellRing : AppIcons.bellOff,
          iconColor: pushOn || _pushOn == null ? Palette.muted : Palette.danger,
          title: 'إشعارات هذا الهاتف',
          subtitle: _pushOn == null
              ? 'جارٍ التحقق...'
              : pushOn
              ? 'تصلك الطلبات والشاشة مغلقة'
              : 'مغلقة، لن تصلك الطلبات والتطبيق مغلق',
          value: pushOn,
          onChanged: waiting ? null : _setPush,
        ),
        AppSwitchRow(
          key: const ValueKey('courier-setting-mute'),
          icon: _muted ? AppIcons.volumeX : AppIcons.volume2,
          title: 'بدون صوت',
          subtitle: _muted ? 'يظهر الإشعار بدون صوت' : 'يصلك كل طلب بصوت سنجوب',
          value: _muted,
          onChanged: waiting || !pushOn ? null : _setMuted,
        ),
        AppRow(
          key: const ValueKey('courier-setting-phone'),
          icon: AppIcons.settings,
          title: 'إعدادات الإشعارات في الهاتف',
          onTap: widget.notifications.openPhoneSettings,
        ),
      ],
    );
  }

  static const _space = SizedBox(height: Gap.m);

  List<Widget> _details(CourierProfile? profile) => [
    CourierSection(
      title: 'بياناتي',
      child: Column(
        children: [
          _line('الاسم', profile?.fullName ?? ''),
          _line('رقم الهاتف', profile?.phone ?? ''),
          _line(
            'جهة العمل',
            profile?.storeCourier ?? false
                ? (widget.controller.record?.storeName ?? '')
                : 'سنجوب',
          ),
        ],
      ),
    ),
    _space,
    CourierSection(
      title: 'المركبة',
      child: Column(
        children: [
          _line(
            'النوع',
            profile?.vehicleRecorded ?? false ? profile!.vehicleName : '',
          ),
          _line('رقم اللوحة', profile?.vehiclePlate ?? ''),
          _line('الماركة', profile?.vehicleMake ?? ''),
          _line('الموديل', profile?.vehicleModel ?? ''),
          _line(
            'صندوق حراري',
            profile?.hasThermalBox ?? false ? 'متوفر' : 'غير متوفر',
          ),
          _line(
            'حقيبة ظهر حرارية',
            profile?.hasThermalBackpack ?? false ? 'متوفرة' : 'غير متوفر',
          ),
        ],
      ),
    ),
  ];

  Widget _input(
    TextEditingController controller,
    String label, {
    Key? key,
    IconData? icon,
    bool phone = false,
  }) => TextField(
    key: key,
    controller: controller,
    enabled: !_saving,
    keyboardType: phone ? TextInputType.phone : null,
    textDirection: phone ? TextDirection.ltr : null,
    style: context.type.body(),
    decoration: appField(context, label: label, icon: icon),
  );

  List<Widget> _form() => [
    CourierSection(
      title: 'تعديل بياناتي',
      child: Column(
        children: [
          _input(
            _name,
            'الاسم',
            key: const ValueKey('courier-profile-name'),
            icon: AppIcons.user,
          ),
          _space,
          _input(_phone, 'رقم الهاتف', icon: AppIcons.phone, phone: true),
        ],
      ),
    ),
    _space,
    CourierSection(
      title: 'المركبة',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: Gap.s,
            runSpacing: Gap.s,
            children: [
              for (final entry in CourierProfile.vehicleNames.entries)
                _VehicleChoice(
                  key: ValueKey('courier-vehicle-${entry.key}'),
                  icon: _vehicleIcons[entry.key] ?? AppIcons.motorbike,
                  label: entry.value,
                  selected: _vehicle == entry.key,
                  onTap: () => setState(() => _vehicle = entry.key),
                ),
            ],
          ),
          _space,
          _input(_plate, 'رقم اللوحة', icon: AppIcons.hash),
          _space,
          Row(
            children: [
              Expanded(child: _input(_make, 'الماركة')),
              const SizedBox(width: Gap.s),
              Expanded(child: _input(_model, 'الموديل')),
            ],
          ),
          const SizedBox(height: Gap.s),
          AppSwitchRow(
            icon: AppIcons.package,
            title: 'صندوق حراري',
            value: _box,
            onChanged: (value) => setState(() => _box = value),
          ),
          AppSwitchRow(
            icon: AppIcons.backpack,
            title: 'حقيبة ظهر حرارية',
            value: _backpack,
            onChanged: (value) => setState(() => _backpack = value),
          ),
        ],
      ),
    ),
    _space,
    AppButtonRow(
      first: AppButton(
        'حفظ',
        key: const ValueKey('courier-profile-save'),
        busy: _saving,
        onPressed: _uploading ? null : _save,
      ),
      second: AppButton.outlined(
        'إلغاء',
        key: const ValueKey('courier-profile-cancel'),
        onPressed: _saving || _uploading ? null : _cancelEdit,
      ),
    ),
    const SizedBox(height: Gap.l),
  ];

  Widget _recordPanel() {
    final record = widget.controller.record;
    final expiry = DateTime.tryParse(record?.licenseExpiryDate ?? '');
    final now = DateTime.now();
    final expired =
        expiry != null &&
        expiry.isBefore(DateTime(now.year, now.month, now.day));
    Color check(String status) => switch (status) {
      'passed' => Palette.success,
      'failed' => Palette.danger,
      _ => Palette.ink,
    };
    const divider = Divider(height: Gap.xl, color: Palette.line);
    return CourierSection(
      key: const ValueKey('courier-record'),
      title: 'بياناتي لدى الإدارة',
      child: record == null
          ? widget.controller.recordFailed
                ? AppNotice(
                    icon: AppIcons.wifiOff,
                    title: 'تعذّر تحميل البيانات',
                    text: 'تحقق من الاتصال بالإنترنت ثم أعد المحاولة.',
                    action: 'إعادة المحاولة',
                    onAction: widget.controller.refreshRecord,
                  )
                : const AppLoading()
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _line('الرقم القومي', record.nationalId),
                _line('رقم الطوارئ', record.emergencyPhone),
                _line('العنوان الحالي', record.currentAddress),
                _line('عنوان البطاقة', record.idCardAddress),
                divider,
                _line('رقم الرخصة', record.drivingLicenseNumber),
                _line('إصدار الرخصة', record.licenseIssueDate),
                _line(
                  'انتهاء الرخصة',
                  expired
                      ? '${record.licenseExpiryDate} (منتهية)'
                      : record.licenseExpiryDate,
                  color: expired ? Palette.danger : Palette.ink,
                ),
                _line('سنة صنع المركبة', record.vehicleYear),
                divider,
                _line(
                  'تحليل المخدرات',
                  record.drugTest,
                  color: check(record.drugTestStatus),
                ),
                _line('تاريخ التحليل', record.drugTestDate),
                _line(
                  'الفيش الجنائي',
                  record.criminalRecord,
                  color: check(record.criminalRecordStatus),
                ),
                _line('تاريخ الفيش', record.criminalRecordDate),
                const SizedBox(height: Gap.m),
                AppButton.outlined(
                  'طلب تعديل من الإدارة',
                  key: const ValueKey('courier-record-request'),
                  icon: AppIcons.notebookPen,
                  onPressed: () => courierOpenWhatsApp(
                    courierSupportPhone,
                    'مرحبًا، أنا كابتن في سنجوب (${widget.email}) وأريد تعديل بياناتي المسجلة لدى الإدارة.',
                  ),
                ),
              ],
            ),
    );
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.controller,
    builder: (context, _) => _page(context),
  );

  Widget _page(BuildContext context) {
    final profile = widget.controller.profile;
    return ListView(
      padding: appListPadding(context),
      children: [
        _who(profile?.approved ?? true),
        const SizedBox(height: Gap.l),
        if (_editing)
          ..._form()
        else ...[
          _settings(),
          ..._details(profile),
          _space,
          _recordPanel(),
          const SizedBox(height: Gap.l),
        ],
        AppGroup(
          title: 'المساعدة',
          children: [
            AppRow(
              icon: AppIcons.bell,
              title: 'الإشعارات',
              onTap: widget.onNotifications,
            ),
            AppRow(
              icon: AppIcons.phone,
              iconColor: Palette.primary,
              title: 'الاتصال بدعم الكباتن',
              subtitle: 'للحالات العاجلة: $sangoubSupportPhone',
              onTap: () => contactSangoub(context, callSangoub),
            ),
            AppRow(
              icon: AppIcons.messageCircle,
              iconColor: Palette.success,
              title: 'مراسلة دعم الكباتن',
              subtitle: 'عبر واتساب، للحالات غير العاجلة.',
              onTap: () => courierOpenWhatsApp(
                courierSupportPhone,
                'مرحبًا، أنا كابتن في سنجوب وأحتاج مساعدة.',
              ),
            ),
          ],
        ),
        AppButton.outlined(
          'تسجيل الخروج',
          key: const ValueKey('courier-profile-sign-out'),
          icon: AppIcons.logOut,
          color: Palette.danger,
          onPressed: widget.onSignOut,
        ),
      ],
    );
  }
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
  Widget build(BuildContext context) => ChoiceChip(
    avatar: Icon(
      icon,
      size: 20,
      color: selected ? Palette.primaryText : Palette.muted,
    ),
    label: Text(
      label,
      style: context.type.body(
        color: selected ? Palette.primaryText : Palette.ink,
      ),
    ),
    selected: selected,
    showCheckmark: false,
    backgroundColor: Palette.surface,
    selectedColor: Palette.primarySoft,
    side: BorderSide(color: selected ? Palette.primary : Palette.line),
    onSelected: (_) => onTap(),
  );
}
