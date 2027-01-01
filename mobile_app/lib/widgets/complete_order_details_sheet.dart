import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../core/constants/colors.dart';
import '../models/egyptian_mobile.dart';
import '../models/user_model.dart';
import '../providers/auth_provider.dart';
import '../providers/cart_provider.dart';

/// What the server needs before it accepts an order.
typedef MissingOrderDetails = ({bool name, bool phone, bool address});

final _egyptianMobile = RegExp(r'^01[0125]\d{8}$');

/// The number as the order API expects it: Arabic digits, spaces and the
/// country code are accepted from the customer.
String normalizeOrderPhone(String raw) {
  var digits = latinDigits(raw).replaceAll(RegExp(r'[^\d]'), '');
  if (digits.startsWith('0020')) {
    digits = digits.substring(2);
  }
  if (digits.startsWith('20') && digits.length == 12) {
    digits = '0${digits.substring(2)}';
  }
  return digits;
}

MissingOrderDetails missingOrderDetails(
  UserModel customer,
  CartProvider cart,
) => (
  name: customer.name.trim().isEmpty,
  phone: !_egyptianMobile.hasMatch(normalizeOrderPhone(customer.phone)),
  address: cart.selectedLatitude == null || cart.selectedLongitude == null,
);

extension MissingOrderDetailsState on MissingOrderDetails {
  bool get any => name || phone || address;
}

/// One window for everything a new customer has not registered yet. Returns
/// true once it is all saved.
Future<bool> showCompleteOrderDetailsSheet(
  BuildContext context, {
  required Future<void> Function() pickAddress,
}) async =>
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => _CompleteOrderDetailsSheet(pickAddress: pickAddress),
    ) ??
    false;

class _CompleteOrderDetailsSheet extends StatefulWidget {
  const _CompleteOrderDetailsSheet({required this.pickAddress});

  final Future<void> Function() pickAddress;

  @override
  State<_CompleteOrderDetailsSheet> createState() =>
      _CompleteOrderDetailsSheetState();
}

class _CompleteOrderDetailsSheetState
    extends State<_CompleteOrderDetailsSheet> {
  // What was missing when the window opened, so that a field does not vanish
  // under the customer's finger once it is filled.
  late final MissingOrderDetails _asked;
  late final TextEditingController _name;
  late final TextEditingController _phone;
  String? _nameError;
  String? _phoneError;
  String? _addressError;
  String? _saveError;
  bool _saving = false;
  bool _picking = false;

  @override
  void initState() {
    super.initState();
    final customer = context.read<AuthProvider>().currentUser!;
    _asked = missingOrderDetails(customer, context.read<CartProvider>());
    _name = TextEditingController(text: customer.name);
    _phone = TextEditingController(text: customer.phone);
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  String get _message {
    final parts = [
      if (_asked.name) 'اسمك',
      if (_asked.phone) 'رقم موبايلك',
      if (_asked.address) 'عنوان التوصيل',
    ];
    final list = parts.length < 2
        ? parts.join()
        : '${parts.sublist(0, parts.length - 1).join('، ')} و${parts.last}';
    return 'لا يمكن إرسال الطلب قبل تسجيل $list، ليصل إليك المندوب ويتواصل معك.';
  }

  Future<void> _pick() async {
    if (_picking || _saving) return;
    FocusManager.instance.primaryFocus?.unfocus();
    _picking = true;
    try {
      await widget.pickAddress();
    } finally {
      _picking = false;
    }
    if (mounted) setState(() => _addressError = null);
  }

  Future<void> _submit() async {
    if (_saving) return;
    final auth = context.read<AuthProvider>();
    final cart = context.read<CartProvider>();
    final customer = auth.currentUser;
    if (customer == null) {
      Navigator.of(context).pop(false);
      return;
    }
    final name = _asked.name ? _name.text.trim() : customer.name;
    final phone = _asked.phone
        ? normalizeOrderPhone(_phone.text)
        : customer.phone;
    setState(() {
      _saveError = null;
      _nameError = name.length < 2 ? 'اكتب اسمك.' : null;
      _phoneError = _asked.phone && !_egyptianMobile.hasMatch(phone)
          ? 'أدخل رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01).'
          : null;
      _addressError = missingOrderDetails(customer, cart).address
          ? 'حدد مكان التوصيل على الخريطة.'
          : null;
    });
    if (_nameError != null || _phoneError != null || _addressError != null) {
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _saving = true);
    try {
      if (_asked.name || _asked.phone) {
        await auth.updateCustomerProfile(fullName: name, phone: phone);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _saveError = 'تعذّر حفظ بياناتك. تحقق من الاتصال وحاول مرة أخرى.';
      });
    }
  }

  TextStyle _text(
    double size, [
    FontWeight weight = FontWeight.w500,
    Color color = AppColors.navy,
  ]) => GoogleFonts.cairo(fontSize: size, fontWeight: weight, color: color);

  Widget _label(String text) => Padding(
    padding: const EdgeInsets.only(top: 14, bottom: 6),
    child: Text(text, style: _text(13, FontWeight.w700)),
  );

  InputDecoration _decoration(String hint, IconData icon, String? error) {
    OutlineInputBorder border(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: color, width: width),
        );
    return InputDecoration(
      hintText: hint,
      hintStyle: _text(13, FontWeight.w500, AppColors.textMuted),
      errorText: error,
      errorMaxLines: 2,
      errorStyle: _text(12, FontWeight.w600, const Color(0xFFB91C1C)),
      prefixIcon: Icon(icon, size: 20, color: AppColors.textMuted),
      filled: true,
      fillColor: const Color(0xFFF9FAFB),
      border: border(const Color(0xFFE5E7EB)),
      enabledBorder: border(const Color(0xFFE5E7EB)),
      focusedBorder: border(AppColors.primary, 1.5),
    );
  }

  Widget _addressRow(CartProvider cart) {
    final chosen =
        cart.selectedLatitude != null && cart.selectedLongitude != null;
    return Material(
      color: chosen ? const Color(0xFFECFDF5) : const Color(0xFFFFF7F2),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: chosen
              ? const Color(0xFFA7F3D0)
              : _addressError != null
              ? const Color(0xFFB91C1C)
              : const Color(0xFFFFD9C2),
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        key: const ValueKey('complete-details-address'),
        onTap: _saving ? null : _pick,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Icon(
                chosen ? Icons.check_circle_rounded : Icons.location_on_rounded,
                size: 22,
                color: chosen ? const Color(0xFF059669) : AppColors.primary,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  chosen ? cart.selectedMinistry : 'حدد مكانك على الخريطة',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: _text(13, FontWeight.w700),
                ),
              ),
              const SizedBox(width: 8),
              if (chosen)
                Text(
                  'تغيير',
                  style: _text(12, FontWeight.w800, AppColors.primaryDark),
                )
              else
                const Icon(Icons.map_outlined, color: AppColors.primaryDark),
            ],
          ),
        ),
      ),
    );
  }

  Widget _error(String message) => Padding(
    padding: const EdgeInsets.only(top: 6),
    child: Semantics(
      liveRegion: true,
      child: Text(
        message,
        style: _text(12, FontWeight.w600, const Color(0xFFB91C1C)),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<CartProvider>();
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
                    'أكمل بياناتك لإرسال الطلب',
                    style: _text(17, FontWeight.w800),
                  ),
                ),
                IconButton(
                  tooltip: 'إغلاق',
                  onPressed: _saving
                      ? null
                      : () => Navigator.of(context).pop(false),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            Text(
              _message,
              style: _text(13, FontWeight.w500, AppColors.textSecondary),
            ),
            if (_asked.name) ...[
              _label('الاسم'),
              TextField(
                key: const ValueKey('complete-details-name'),
                controller: _name,
                enabled: !_saving,
                textInputAction: TextInputAction.next,
                style: _text(14),
                onChanged: (_) {
                  if (_nameError != null) setState(() => _nameError = null);
                },
                decoration: _decoration(
                  'اسمك كما يناديك المندوب',
                  Icons.person_outline,
                  _nameError,
                ),
              ),
            ],
            if (_asked.phone) ...[
              _label('رقم الموبايل'),
              TextField(
                key: const ValueKey('complete-details-phone'),
                controller: _phone,
                enabled: !_saving,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                style: _text(14),
                onChanged: (_) {
                  if (_phoneError != null) setState(() => _phoneError = null);
                },
                decoration: _decoration(
                  '01xxxxxxxxx',
                  Icons.phone_outlined,
                  _phoneError,
                ),
              ),
            ],
            if (_asked.address) ...[_label('عنوان التوصيل'), _addressRow(cart)],
            if (_addressError != null && cart.selectedLatitude == null)
              _error(_addressError!),
            if (_saveError != null) _error(_saveError!),
            const SizedBox(height: 18),
            FilledButton(
              key: const ValueKey('complete-details-save'),
              onPressed: _saving ? null : _submit,
              style: FilledButton.styleFrom(
                minimumSize: const Size(double.infinity, 48),
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              child: _saving
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.2,
                        color: Colors.white,
                      ),
                    )
                  : Text(
                      'حفظ والعودة للطلب',
                      style: _text(14, FontWeight.w800, Colors.white),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
