import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/services/cloudflare_r2_service.dart';
import '../../models/egyptian_mobile.dart';
import '../../widgets/complete_order_details_sheet.dart'
    show normalizeOrderPhone;
import 'cashier_style.dart';

const _ink = CashierColors.ink;
const _muted = CashierColors.muted;
const _orange = CashierColors.orange;
const _red = CashierColors.red;

TextStyle _text(
  double size, {
  Color color = _ink,
  FontWeight weight = FontWeight.w700,
}) => GoogleFonts.cairo(fontSize: size, color: color, fontWeight: weight);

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
}) => showModalBottomSheet<CashierDetails>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  backgroundColor: Colors.white,
  shape: const RoundedRectangleBorder(
    borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
  ),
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

  InputDecoration _field(String label, IconData icon, String? error) =>
      InputDecoration(
        labelText: label,
        labelStyle: _text(13, color: _muted),
        errorText: error,
        errorMaxLines: 2,
        errorStyle: _text(12, color: _red),
        prefixIcon: Icon(icon, size: 20, color: _muted),
        filled: true,
        fillColor: CashierColors.canvas,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: _orange, width: 1.5),
        ),
      );

  Widget _source(String label, IconData icon, ImageSource source) =>
      OutlinedButton.icon(
        key: ValueKey('cashier-photo-${source.name}'),
        onPressed: _saving ? null : () => _pick(source),
        style: OutlinedButton.styleFrom(
          foregroundColor: _ink,
          minimumSize: const Size(0, 44),
          side: const BorderSide(color: Color(0xFFE5E7EB)),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
        ),
        icon: Icon(icon, size: 18, color: _orange),
        label: Text(label, style: _text(13)),
      );

  @override
  Widget build(BuildContext context) {
    final photo = _photo;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          16,
          12,
          16,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'تعديل بياناتي',
                    style: _text(17, weight: FontWeight.w800),
                  ),
                ),
                IconButton(
                  tooltip: 'إغلاق',
                  onPressed: _saving ? null : () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                photo == null
                    ? CashierAvatar(
                        name: widget.details.name,
                        url: widget.details.avatarUrl,
                        radius: 38,
                      )
                    : CircleAvatar(
                        radius: 38,
                        backgroundColor: const Color(0xFFFFEDD5),
                        foregroundImage: MemoryImage(photo.bytes),
                      ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'صورتك انت، مش لوجو المتجر.',
                        style: _text(
                          12,
                          color: _muted,
                          weight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          _source(
                            'الكاميرا',
                            Icons.photo_camera_rounded,
                            ImageSource.camera,
                          ),
                          _source(
                            'الصور',
                            Icons.photo_library_rounded,
                            ImageSource.gallery,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            TextField(
              key: const ValueKey('cashier-edit-name'),
              controller: _name,
              enabled: !_saving,
              maxLength: 120,
              textInputAction: TextInputAction.next,
              style: _text(14),
              onChanged: (_) {
                if (_nameError != null) setState(() => _nameError = null);
              },
              decoration: _field(
                'الاسم',
                Icons.person_rounded,
                _nameError,
              ).copyWith(counterText: ''),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('cashier-edit-phone'),
              controller: _phone,
              enabled: !_saving,
              keyboardType: TextInputType.phone,
              textDirection: TextDirection.ltr,
              style: _text(14),
              onChanged: (_) {
                if (_phoneError != null) setState(() => _phoneError = null);
              },
              decoration: _field(
                'رقم الموبايل',
                Icons.phone_rounded,
                _phoneError,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'اسمك بيظهر في سجل الشغل. لتغيير الإيميل أو المتجر كلّم الإدارة.',
              style: _text(12, color: _muted, weight: FontWeight.w600),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Semantics(
                  liveRegion: true,
                  child: Text(_error!, style: _text(12, color: _red)),
                ),
              ),
            const SizedBox(height: 16),
            FilledButton(
              key: const ValueKey('cashier-edit-save'),
              onPressed: _saving ? null : _save,
              style: FilledButton.styleFrom(
                backgroundColor: _orange,
                minimumSize: const Size.fromHeight(50),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                ),
              ),
              child: _saving
                  ? const SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.2,
                        color: Colors.white,
                      ),
                    )
                  : Text('حفظ', style: _text(15, color: Colors.white)),
            ),
          ],
        ),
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
      backgroundColor: const Color(0xFFFFEDD5),
      foregroundImage: address.isEmpty
          ? null
          : NetworkImage(CloudflareR2Service.getMediaUrl(address)),
      // The letter stays when the photo does not load.
      onForegroundImageError: address.isEmpty ? null : (_, _) {},
      child: Text(
        shown.characters.first,
        style: _text(radius * .8, color: _orange, weight: FontWeight.w900),
      ),
    );
  }
}
