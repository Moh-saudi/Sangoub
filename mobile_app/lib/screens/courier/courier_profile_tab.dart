import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/services/cloudflare_r2_service.dart';
import '../../core/services/courier_profile.dart';
import '../../providers/courier_controller.dart';
import '../../widgets/app_image.dart';
import 'courier_ui.dart';

/// "حسابي": the courier's photo, contact number and vehicle, which the
/// store and the customer see, plus support and sign-out.
class CourierProfileTab extends StatefulWidget {
  const CourierProfileTab({
    super.key,
    required this.controller,
    required this.email,
    required this.userId,
    required this.onNotifications,
    required this.onSignOut,
  });

  final CourierController controller;
  final String email;
  final String? userId;
  final VoidCallback onNotifications;
  final VoidCallback onSignOut;

  @override
  State<CourierProfileTab> createState() => _CourierProfileTabState();
}

class _CourierProfileTabState extends State<CourierProfileTab> {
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

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_takeProfile);
    _takeProfile();
  }

  @override
  void dispose() {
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
    final first = _base == null;
    _base = profile;
    if (!first && _saving) return;
    setState(() {
      _name.text = profile.fullName;
      _phone.text = profile.phone;
      _plate.text = profile.vehiclePlate;
      _make.text = profile.vehicleMake;
      _model.text = profile.vehicleModel;
      _vehicle = profile.vehicleType;
      _avatar = profile.avatarUrl;
      _box = profile.hasThermalBox;
      _backpack = profile.hasThermalBackpack;
    });
  }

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
      if (mounted) setState(() => _avatar = url);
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
              PositionedDirectional(
                bottom: -4,
                end: -4,
                child: Material(
                  color: CourierColors.orange,
                  shape: const CircleBorder(side: BorderSide(color: Colors.white, width: 2)),
                  child: InkWell(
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
    required IconData icon,
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) => InkWell(
    borderRadius: BorderRadius.circular(14),
    onTap: () => onChanged(!value),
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
  }) => ListTile(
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
  );

  @override
  Widget build(BuildContext context) {
    final profile = widget.controller.profile;
    final approved = profile?.approved ?? true;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        _hero(approved),
        const SizedBox(height: 14),
        CourierPanel(
          title: 'بياناتي',
          icon: Icons.badge_rounded,
          child: Column(
            children: [
              TextField(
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
            ],
          ),
        ),
        const SizedBox(height: 12),
        CourierPanel(
          title: 'معدات الحفظ',
          icon: Icons.ac_unit_rounded,
          child: Column(
            children: [
              _gear(
                icon: Icons.inventory_2_rounded,
                title: 'صندوق حراري مثبت',
                subtitle: 'يحفظ الطلبات الكبيرة ساخنة أو باردة',
                value: _box,
                onChanged: (value) => setState(() => _box = value),
              ),
              const Divider(height: 1, color: CourierColors.line),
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
        const SizedBox(height: 16),
        FilledButton.icon(
          key: const ValueKey('courier-profile-save'),
          style: courierPrimaryButton(CourierColors.orange),
          onPressed: _saving || _uploading ? null : _save,
          icon: _saving
              ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Icon(Icons.check_rounded),
          label: const Text('حفظ التعديلات'),
        ),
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
