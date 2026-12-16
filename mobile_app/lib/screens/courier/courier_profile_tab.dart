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
    final messenger = ScaffoldMessenger.of(context);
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
      messenger.showSnackBar(const SnackBar(content: Text('تعذر رفع الصورة. أعد المحاولة.')));
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _save() async {
    final base = _base ?? const CourierProfile();
    if (_name.text.trim().length < 2) {
      _say('اكتب اسمك كما يظهر للعميل.');
      return;
    }
    if (!RegExp(r'^\+?[0-9]{10,14}$').hasMatch(_phone.text.trim())) {
      _say('اكتب رقم هاتف صحيح ليتصل بك العميل والمتجر.');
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
      _say('تعذر حفظ البيانات. تحقق من الإنترنت وأعد المحاولة.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _say(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  InputDecoration _field(String label, {String? hint}) => InputDecoration(
    labelText: label,
    hintText: hint,
    filled: true,
    fillColor: CourierColors.canvas,
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: BorderSide.none,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final profile = widget.controller.profile;
    final approved = profile?.approved ?? true;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        CourierPanel(
          child: Column(
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  _avatar == null
                      ? Container(
                          width: 92,
                          height: 92,
                          decoration: BoxDecoration(
                            color: CourierColors.orangeSoft,
                            borderRadius: BorderRadius.circular(28),
                          ),
                          child: const Icon(Icons.person_rounded, size: 46, color: CourierColors.orange),
                        )
                      : AppImage(
                          urlOrPath: _avatar,
                          width: 92,
                          height: 92,
                          borderRadius: BorderRadius.circular(28),
                          fallbackIcon: Icons.person_rounded,
                        ),
                  PositionedDirectional(
                    bottom: -6,
                    end: -6,
                    child: IconButton.filled(
                      tooltip: 'تغيير الصورة',
                      style: IconButton.styleFrom(backgroundColor: CourierColors.orange),
                      onPressed: _pickAvatar,
                      icon: _uploading
                          ? const SizedBox.square(
                              dimension: 18,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Icon(Icons.photo_camera_rounded, size: 18),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                _name.text.isEmpty ? 'كابتن سنجوب' : _name.text,
                style: courierText(18, weight: FontWeight.w900),
              ),
              Text(widget.email, textDirection: TextDirection.ltr, style: courierText(12, color: CourierColors.muted)),
              const SizedBox(height: 8),
              approved
                  ? const CourierBadge('مندوب معتمد', color: CourierColors.green, background: CourierColors.greenSoft)
                  : const CourierBadge('بانتظار اعتماد الإدارة', color: CourierColors.amber, background: CourierColors.amberSoft),
            ],
          ),
        ),
        const SizedBox(height: 12),
        CourierPanel(
          title: 'بياناتي',
          icon: Icons.badge_rounded,
          child: Column(
            children: [
              TextField(controller: _name, decoration: _field('الاسم كما يظهر للعميل')),
              const SizedBox(height: 10),
              TextField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                decoration: _field('رقم الهاتف', hint: '01xxxxxxxxx'),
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
              DropdownButtonFormField<String>(
                initialValue: _vehicle,
                decoration: _field('النوع'),
                items: [
                  for (final entry in CourierProfile.vehicleNames.entries)
                    DropdownMenuItem(value: entry.key, child: Text(entry.value)),
                ],
                onChanged: (value) => setState(() => _vehicle = value ?? _vehicle),
              ),
              const SizedBox(height: 10),
              TextField(controller: _plate, decoration: _field('رقم اللوحة', hint: 'مثال: س ع ق 194')),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(child: TextField(controller: _make, decoration: _field('الماركة'))),
                  const SizedBox(width: 10),
                  Expanded(child: TextField(controller: _model, decoration: _field('الموديل'))),
                ],
              ),
              const SizedBox(height: 6),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _box,
                onChanged: (value) => setState(() => _box = value),
                title: Text('صندوق حفظ حراري مثبت', style: courierText(13, weight: FontWeight.w700)),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _backpack,
                onChanged: (value) => setState(() => _backpack = value),
                title: Text('حقيبة ظهر عازلة للحرارة', style: courierText(13, weight: FontWeight.w700)),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          key: const ValueKey('courier-profile-save'),
          style: courierPrimaryButton(CourierColors.navy),
          onPressed: _saving || _uploading ? null : _save,
          icon: _saving
              ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Icon(Icons.save_rounded),
          label: const Text('حفظ البيانات'),
        ),
        const SizedBox(height: 14),
        CourierPanel(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.notifications_rounded, color: CourierColors.orange),
                title: Text('الإشعارات', style: courierText(14, weight: FontWeight.w700)),
                trailing: const Icon(Icons.chevron_left_rounded),
                onTap: widget.onNotifications,
              ),
              const Divider(height: 1, color: CourierColors.line),
              ListTile(
                leading: const Icon(Icons.support_agent_rounded, color: CourierColors.green),
                title: Text('دعم كباتن سنجوب', style: courierText(14, weight: FontWeight.w700)),
                subtitle: Text('واتساب فريق العمليات', style: courierText(12, color: CourierColors.muted)),
                trailing: const Icon(Icons.chevron_left_rounded),
                onTap: () => courierOpenWhatsApp(courierSupportPhone, 'مرحبًا، أنا كابتن في سنجوب وأحتاج مساعدة.'),
              ),
              const Divider(height: 1, color: CourierColors.line),
              ListTile(
                key: const ValueKey('courier-profile-sign-out'),
                leading: const Icon(Icons.logout_rounded, color: CourierColors.red),
                title: Text('تسجيل الخروج', style: courierText(14, weight: FontWeight.w700, color: CourierColors.red)),
                onTap: widget.onSignOut,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
