import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import '../core/services/cloudflare_r2_service.dart';
import 'storefront_icon.dart';

class CustomerProfileForm extends StatelessWidget {
  const CustomerProfileForm({
    super.key,
    required this.controllers,
    this.fieldAnchors = const {},
    this.errors = const {},
    this.onFieldChanged,
    required this.editing,
    required this.busy,
    required this.initial,
    this.avatarUrl,
    this.avatarBytes,
    this.uploading = false,
    required this.gender,
    required this.hasWhatsApp,
    required this.receiveOffers,
    required this.newsletter,
    required this.onPickAvatar,
    required this.onRemoveAvatar,
    required this.onDate,
    this.onClearDate,
    required this.onGender,
    required this.onWhatsApp,
    required this.onOffers,
    required this.onNewsletter,
    required this.onDelete,
  });
  final Map<String, TextEditingController> controllers;
  final Map<String, GlobalKey> fieldAnchors;
  final Map<String, String> errors;
  final ValueChanged<String>? onFieldChanged;
  final bool editing, busy, uploading, hasWhatsApp, receiveOffers, newsletter;
  final String initial, gender;
  final String? avatarUrl;
  final Uint8List? avatarBytes;
  final VoidCallback onPickAvatar, onRemoveAvatar, onDate, onDelete;
  final VoidCallback? onClearDate;
  final ValueChanged<String> onGender;
  final ValueChanged<bool> onWhatsApp, onOffers, onNewsletter;
  TextStyle _style(
    double size, {
    Color color = AppColors.accountInk,
    FontWeight weight = FontWeight.w700,
  }) => GoogleFonts.cairo(
    fontSize: size,
    height: 1.5,
    color: color,
    fontWeight: weight,
  );
  Widget _field(
    String key,
    String label, {
    String? icon,
    TextInputType? keyboard,
    String? hint,
    bool readOnly = false,
    VoidCallback? onTap,
  }) => Container(
    key: fieldAnchors[key],
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
    decoration: BoxDecoration(
      color: const Color(0xFFF9FAFB),
      borderRadius: BorderRadius.circular(16),
      border: Border.all(
        color: errors.containsKey(key)
            ? Colors.red.shade700
            : AppColors.accountDivider,
      ),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: _style(11, color: AppColors.accountMuted)),
        const SizedBox(height: 2),
        Row(
          children: [
            Expanded(
              child: TextField(
                key: ValueKey('profile-field-$key'),
                controller: controllers[key],
                enabled: editing && !busy,
                readOnly: readOnly,
                onTap: onTap,
                onChanged: (_) => onFieldChanged?.call(key),
                keyboardType: keyboard,
                textAlign: TextAlign.right,
                textDirection:
                    key == 'email' || key == 'phone' || key == 'birthDate'
                    ? TextDirection.ltr
                    : TextDirection.rtl,
                style: _style(13),
                cursorColor: AppColors.primary,
                decoration: InputDecoration(
                  hintText: hint,
                  hintStyle: _style(12, color: AppColors.accountMuted),
                  isDense: true,
                  contentPadding: EdgeInsets.zero,
                  filled: false,
                  border: InputBorder.none,
                  enabledBorder: InputBorder.none,
                  disabledBorder: InputBorder.none,
                  focusedBorder: InputBorder.none,
                  errorBorder: InputBorder.none,
                  focusedErrorBorder: InputBorder.none,
                  constraints: const BoxConstraints(minHeight: 22),
                ),
              ),
            ),
            if (icon != null) ...[
              const SizedBox(width: 8),
              StorefrontIcon(
                icon,
                size: key == 'birthDate' ? 16 : 15,
                color: const Color(0xFF9CA3AF),
              ),
            ],
            if (key == 'birthDate' &&
                editing &&
                !busy &&
                (controllers[key]?.text.isNotEmpty ?? false) &&
                onClearDate != null)
              IconButton(
                tooltip: 'إزالة تاريخ الميلاد',
                onPressed: onClearDate,
                icon: const Icon(Icons.close_rounded, size: 17),
              ),
          ],
        ),
        if (errors[key] case final error?) _fieldError(error),
      ],
    ),
  );

  Widget _fieldError(String message) => Padding(
    padding: const EdgeInsets.only(top: 4),
    child: Semantics(
      liveRegion: true,
      child: Text(message, style: _style(11, color: Colors.red.shade800)),
    ),
  );
  Widget _checkbox(
    String label,
    bool value,
    ValueChanged<bool>? onChanged, {
    Color color = AppColors.primary,
  }) => InkWell(
    onTap: onChanged == null ? null : () => onChanged(!value),
    child: ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 44),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          SizedBox(
            width: 24,
            height: 24,
            child: Checkbox(
              value: value,
              onChanged: onChanged == null
                  ? null
                  : (value) => onChanged(value ?? false),
              activeColor: color,
              materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
              visualDensity: VisualDensity.compact,
              side: const BorderSide(color: Color(0xFF9CA3AF)),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              label,
              style: _style(
                12,
                color: color == AppColors.primary
                    ? const Color(0xFF374151)
                    : color,
              ),
            ),
          ),
        ],
      ),
    ),
  );
  Widget _radio(String value, String label) => Semantics(
    label: label,
    checked: gender == value,
    inMutuallyExclusiveGroup: true,
    enabled: editing && !busy,
    onTap: editing && !busy ? () => onGender(value) : null,
    child: ExcludeSemantics(
      child: InkWell(
        onTap: editing && !busy ? () => onGender(value) : null,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 16,
                height: 16,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: gender == value
                        ? AppColors.primary
                        : const Color(0xFF9CA3AF),
                  ),
                ),
                child: gender == value
                    ? Center(
                        child: Container(
                          width: 8,
                          height: 8,
                          decoration: const BoxDecoration(
                            color: AppColors.primary,
                            shape: BoxShape.circle,
                          ),
                        ),
                      )
                    : null,
              ),
              const SizedBox(width: 8),
              Text(label, style: _style(14, color: const Color(0xFF374151))),
            ],
          ),
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final ImageProvider? photo = avatarBytes != null
        ? MemoryImage(avatarBytes!)
        : avatarUrl?.trim().isNotEmpty == true
        ? NetworkImage(CloudflareR2Service.getMediaUrl(avatarUrl!))
        : null;
    final fallback = Center(
      child: Text(
        initial,
        style: _style(30, color: AppColors.primary, weight: FontWeight.w900),
      ),
    );
    return SingleChildScrollView(
      key: const ValueKey('profile-details-scroll'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 4, bottom: 12),
            child: Column(
              children: [
                Container(
                  width: 84,
                  height: 84,
                  decoration: BoxDecoration(
                    color: AppColors.primaryContainer,
                    shape: BoxShape.circle,
                    border: Border.all(color: AppColors.accountDivider),
                  ),
                  child: ClipOval(
                    child: uploading
                        ? const Center(
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : photo == null
                        ? fallback
                        : Image(
                            image: photo,
                            fit: BoxFit.cover,
                            errorBuilder: (_, _, _) => fallback,
                          ),
                  ),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    TextButton.icon(
                      onPressed: busy ? null : onPickAvatar,
                      icon: const StorefrontIcon(
                        'camera',
                        size: 13,
                        color: AppColors.primary,
                      ),
                      label: Text(
                        avatarUrl?.isNotEmpty == true || avatarBytes != null
                            ? 'تغيير الصورة الشخصية'
                            : 'إضافة صورة شخصية',
                        style: _style(
                          12,
                          color: AppColors.primary,
                          weight: FontWeight.w900,
                        ),
                      ),
                    ),
                    if (avatarUrl?.isNotEmpty == true || avatarBytes != null)
                      TextButton(
                        onPressed: busy ? null : onRemoveAvatar,
                        child: Text(
                          'إزالة الصورة',
                          style: _style(12, color: const Color(0xFFEF4444)),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          _field(
            'email',
            'البريد الإلكتروني',
            icon: 'pencil',
            keyboard: TextInputType.emailAddress,
            hint: 'name@mail.com',
          ),
          const SizedBox(height: 10),
          _field('firstName', 'الاسم الأول'),
          const SizedBox(height: 10),
          _field('lastName', 'اسم العائلة'),
          const SizedBox(height: 10),
          _field(
            'phone',
            'رقم الهاتف (إجباري)',
            icon: 'pencil',
            keyboard: TextInputType.phone,
            hint: '010XXXXXXXX',
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFF0FDF4),
              border: Border.all(color: const Color(0xFFDCFCE7)),
              borderRadius: BorderRadius.circular(16),
            ),
            child: Row(
              children: [
                Expanded(
                  child: _checkbox(
                    'هل عليه واتساب؟',
                    hasWhatsApp,
                    editing && !busy ? onWhatsApp : null,
                    color: const Color(0xFF15803D),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  width: 20,
                  height: 20,
                  decoration: const BoxDecoration(
                    color: Color(0xFF25D366),
                    shape: BoxShape.circle,
                  ),
                  child: const Padding(
                    padding: EdgeInsets.all(3),
                    child: StorefrontIcon('whatsapp', color: Colors.white),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          _field(
            'birthDate',
            'تاريخ الميلاد (اختياري)',
            icon: 'calendar',
            hint: 'يوم / شهر / سنة',
            readOnly: true,
            onTap: editing && !busy ? onDate : null,
          ),
          const SizedBox(height: 22),
          Text(
            'النوع (اختياري)',
            key: fieldAnchors['gender'],
            style: _style(13),
          ),
          Wrap(
            spacing: 24,
            children: [_radio('male', 'ذكر'), _radio('female', 'أنثى')],
          ),
          if (errors['gender'] case final error?) _fieldError(error),
          const SizedBox(height: 12),
          _checkbox(
            'استلام العروض والخصومات',
            receiveOffers,
            busy ? null : onOffers,
          ),
          const SizedBox(height: 10),
          _checkbox(
            'الاشتراك في النشرة الإخبارية',
            newsletter,
            busy ? null : onNewsletter,
          ),
          const SizedBox(height: 24),
          OutlinedButton(
            onPressed: busy ? null : onDelete,
            style: OutlinedButton.styleFrom(
              backgroundColor: Colors.white,
              foregroundColor: AppColors.accountInk,
              side: const BorderSide(color: Color(0xFFD1D5DB)),
              shape: const StadiumBorder(),
              minimumSize: const Size.fromHeight(48),
            ),
            child: Text(
              'حذف الحساب',
              style: _style(14, weight: FontWeight.w900),
            ),
          ),
        ],
      ),
    );
  }
}
