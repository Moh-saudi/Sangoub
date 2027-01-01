import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/services/cloudflare_r2_service.dart';
import '../../models/egyptian_mobile.dart';
import '../../widgets/complete_order_details_sheet.dart'
    show normalizeOrderPhone;
import '../../design/design.dart';

/// What a cashier may change about themselves. The email, the store and the
/// permissions stay with the administration.
typedef CashierDetails = ({String name, String phone, String? avatarUrl});

/// Choosing and uploading the cashier's own photo; tests replace it.
class CashierPhotoSource {
  const CashierPhotoSource();

  Future<({Uint8List bytes, String contentType})?> pick(
    ImageSource source,
  ) async {
    final picked = await ImagePicker().pickImage(
      source: source,
      maxWidth: 600,
      maxHeight: 600,
      imageQuality: 85,
    );
    if (picked == null) return null;
    return (
      bytes: await picked.readAsBytes(),
      contentType: picked.name.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/jpeg',
    );
  }

  Future<String> upload(String userId, Uint8List bytes, String contentType) =>
      CloudflareR2Service.uploadUserAvatar(
        imageBytes: bytes,
        userId: userId,
        contentType: contentType,
        persistProfile: false,
      );
}

/// Edits the cashier's own photo, name and mobile number. Returns what was
/// saved, or null when closed.
Future<CashierDetails?> showCashierProfileSheet(
  BuildContext context, {
  required String userId,
  required CashierDetails details,
  required Future<void> Function(CashierDetails) onSave,
  CashierPhotoSource photos = const CashierPhotoSource(),
}) => showAppSheet<CashierDetails>(
  context,
  builder: (_) => _CashierProfileSheet(
    userId: userId,
    details: details,
    onSave: onSave,
    photos: photos,
  ),
);

class _CashierProfileSheet extends StatefulWidget {
  const _CashierProfileSheet({
    required this.userId,
    required this.details,
    required this.onSave,
    required this.photos,
  });

  final String userId;
  final CashierDetails details;
  final Future<void> Function(CashierDetails) onSave;
  final CashierPhotoSource photos;

  @override
  State<_CashierProfileSheet> createState() => _CashierProfileSheetState();
}

class _CashierProfileSheetState extends State<_CashierProfileSheet> {
  late final _name = TextEditingController(text: widget.details.name);
  late final _phone = TextEditingController(text: widget.details.phone);
  ({Uint8List bytes, String contentType})? _photo;

  /// The address of [_photo] once uploaded, so a retry does not upload twice.
  String? _uploaded;
  String? _nameError;
  String? _phoneError;
  String? _error;
  bool _saving = false;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  Future<void> _pick(ImageSource source) async {
    try {
      final picked = await widget.photos.pick(source);
      if (picked == null || !mounted) return;
      setState(() {
        _photo = picked;
        _uploaded = null;
        _error = null;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = 'تعذر فتح الصورة. اسمح لسنجوب بالكاميرا والصور.');
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    final name = _name.text.trim();
    final typed = _phone.text.trim();
    // A number that was not touched is left as the administration wrote it.
    final changed = typed != widget.details.phone.trim();
    final phone = changed ? normalizeOrderPhone(typed) : typed;
    setState(() {
      _error = null;
      _nameError = name.length < 2 ? 'اكتب اسمك.' : null;
      _phoneError =
          changed && !(phone.startsWith('0') && isEgyptianMobile(phone))
          ? 'اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01).'
          : null;
    });
    if (_nameError != null || _phoneError != null) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _saving = true);
    try {
      final photo = _photo;
      if (photo != null) {
        _uploaded ??= await widget.photos.upload(
          widget.userId,
          photo.bytes,
          photo.contentType,
        );
      }
      final saved = (
        name: name,
        phone: phone,
        avatarUrl: _uploaded ?? widget.details.avatarUrl,
      );
      await widget.onSave(saved);
      if (mounted) Navigator.of(context).pop(saved);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = 'بياناتك ما اتحفظتش. اتأكد من الإنترنت وجرّب تاني.';
      });
    }
  }

  Widget _source(String label, IconData icon, ImageSource source) =>
      AppButton.outlined(
        label,
        key: ValueKey('cashier-photo-${source.name}'),
        icon: icon,
        onPressed: _saving ? null : () => _pick(source),
      );

  @override
  Widget build(BuildContext context) {
    final photo = _photo;
    void close() => Navigator.of(context).pop();
    return AppSheet(
      title: 'تعديل بياناتي',
      onClose: _saving ? null : close,
      first: AppButton(
        'حفظ',
        key: const ValueKey('cashier-edit-save'),
        busy: _saving,
        onPressed: _save,
      ),
      second: AppButton.outlined('إلغاء', onPressed: _saving ? null : close),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              photo == null
                  ? CashierAvatar(
                      name: widget.details.name,
                      url: widget.details.avatarUrl,
                      radius: 32,
                    )
                  : CircleAvatar(
                      radius: 32,
                      backgroundColor: Palette.primarySoft,
                      foregroundImage: MemoryImage(photo.bytes),
                    ),
              const SizedBox(width: Gap.m),
              Expanded(
                child: Text(
                  'صورتك انت، مش لوجو المتجر.',
                  style: AppType.work.note(),
                ),
              ),
            ],
          ),
          const SizedBox(height: Gap.m),
          AppButtonRow(
            first: _source(
              'الكاميرا',
              Icons.photo_camera_rounded,
              ImageSource.camera,
            ),
            second: _source(
              'الصور',
              Icons.photo_library_rounded,
              ImageSource.gallery,
            ),
          ),
          const SizedBox(height: Gap.l),
          TextField(
            key: const ValueKey('cashier-edit-name'),
            controller: _name,
            enabled: !_saving,
            maxLength: 120,
            textInputAction: TextInputAction.next,
            style: AppType.work.body(),
            onChanged: (_) {
              if (_nameError != null) setState(() => _nameError = null);
            },
            decoration: appField(
              context,
              label: 'الاسم',
              icon: Icons.person_rounded,
              error: _nameError,
            ),
          ),
          const SizedBox(height: Gap.m),
          TextField(
            key: const ValueKey('cashier-edit-phone'),
            controller: _phone,
            enabled: !_saving,
            keyboardType: TextInputType.phone,
            textDirection: TextDirection.ltr,
            style: AppType.work.body(),
            onChanged: (_) {
              if (_phoneError != null) setState(() => _phoneError = null);
            },
            decoration: appField(
              context,
              label: 'رقم الموبايل',
              icon: Icons.phone_rounded,
              error: _phoneError,
            ),
          ),
          const SizedBox(height: Gap.s),
          Text(
            'اسمك بيظهر في سجل الشغل. لتغيير الإيميل أو المتجر كلّم الإدارة.',
            style: AppType.work.note(),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: Gap.s),
              child: Semantics(
                liveRegion: true,
                child: AppNote.problem(_error!),
              ),
            ),
        ],
      ),
    );
  }
}

/// The account owner's own photo, or the first letter of their name. It never
/// falls back to the store's logo.
class CashierAvatar extends StatelessWidget {
  const CashierAvatar({
    super.key,
    required this.name,
    required this.url,
    this.radius = 32,
  });

  final String name;
  final String? url;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final address = url?.trim() ?? '';
    final shown = name.trim().isEmpty ? 'الكاشير' : name.trim();
    return CircleAvatar(
      radius: radius,
      backgroundColor: Palette.primarySoft,
      foregroundImage: address.isEmpty
          ? null
          : NetworkImage(CloudflareR2Service.getMediaUrl(address)),
      // The letter stays when the photo does not load.
      onForegroundImageError: address.isEmpty ? null : (_, _) {},
      child: Text(
        shown.characters.first,
        style: radius < 24
            ? AppType.work.title(color: Palette.primaryText)
            : AppType.work.number(color: Palette.primaryText),
      ),
    );
  }
}
