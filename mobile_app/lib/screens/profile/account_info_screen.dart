import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/cloudflare_r2_service.dart';
import '../../core/services/customer_profile_service.dart';
import '../../models/customer_profile_draft.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/customer_shell_controller.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/customer_profile_form.dart';
import '../auth/customer_auth_gate.dart';
import '../../widgets/customer_skeleton.dart';

class AccountInfoScreen extends StatefulWidget {
  const AccountInfoScreen({super.key, this.service});
  final CustomerProfileService? service;
  @override
  State<AccountInfoScreen> createState() => _AccountInfoScreenState();
}

class _AccountInfoScreenState extends State<AccountInfoScreen> {
  late final _service = widget.service ?? CustomerProfileService();
  final _fields = {
    for (final key in ['email', 'firstName', 'lastName', 'phone', 'birthDate'])
      key: TextEditingController(),
  };
  late final _anchors = {
    for (final name in [..._fields.keys, 'gender']) name: GlobalKey(),
  };
  Map<String, String> _errors = {};
  String? _owner, _avatar;
  String _birthDate = '', _gender = '';
  Uint8List? _avatarBytes;
  bool _editing = false, _busy = false, _uploading = false;
  bool _whatsApp = true, _offers = true, _newsletter = true;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final auth = context.watch<AuthProvider>();
    final identity = auth.authenticatedUserId == null
        ? null
        : _service.identity;
    final account = auth.currentUser;
    if (identity?.id != _owner) {
      _owner = identity?.id;
      _avatarBytes = null;
      _avatar = null;
      _editing = false;
      _busy = false;
      _uploading = false;
      _errors = {};
      for (final field in _fields.values) {
        field.clear();
      }
    }
    if (identity != null &&
        account?.id == identity.id &&
        !_editing &&
        !_busy &&
        !_uploading) {
      _apply(CustomerProfileDraft.fromAccount(account!, identity));
    }
  }

  void _apply(CustomerProfileDraft draft) {
    _fields['email']!.text = draft.email;
    _fields['firstName']!.text = draft.firstName;
    _fields['lastName']!.text = draft.lastName;
    _fields['phone']!.text = draft.phone;
    _birthDate = draft.birthDate;
    final date = DateTime.tryParse(_birthDate);
    _fields['birthDate']!.text = date == null ? '' : _displayDate(date);
    _gender = draft.gender;
    _avatar = draft.avatarUrl;
    _whatsApp = draft.hasWhatsApp;
    _offers = draft.receiveOffers;
    _newsletter = draft.subscribeNewsletter;
  }

  bool _owns(String? owner) =>
      mounted &&
      owner != null &&
      _owner == owner &&
      _service.identity?.id == owner;
  void _message(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }

  String _displayDate(DateTime date) =>
      '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';

  void _cancelEdit() {
    if (_busy || _uploading) return;
    final auth = context.read<AuthProvider>();
    final account = auth.currentUser;
    final identity = _service.identity;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      if (identity != null && account?.id == identity.id) {
        _apply(CustomerProfileDraft.fromAccount(account!, identity));
      }
      _editing = false;
      _avatarBytes = null;
      _errors = {};
    });
  }

  void _clearFieldError(String field) {
    if (_errors.containsKey(field)) setState(() => _errors.remove(field));
  }

  CustomerProfileDraft get _draft => CustomerProfileDraft(
    firstName: _fields['firstName']!.text,
    lastName: _fields['lastName']!.text,
    email: _fields['email']!.text,
    phone: _fields['phone']!.text,
    avatarUrl: _avatar,
    birthDate: _birthDate,
    gender: _gender,
    hasWhatsApp: _whatsApp,
    receiveOffers: _offers,
    subscribeNewsletter: _newsletter,
  );

  Future<void> _save() async {
    if (_busy || _uploading) return;
    FocusManager.instance.primaryFocus?.unfocus();
    final draft = _draft;
    final errors = draft.fieldErrors(DateTime.now());
    setState(() => _errors = errors);
    if (errors.isNotEmpty) {
      final firstKey = _anchors.keys.firstWhere(errors.containsKey);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        final field = _anchors[firstKey]?.currentContext;
        if (field != null) {
          Scrollable.ensureVisible(
            field,
            duration: const Duration(milliseconds: 200),
            alignment: .15,
          );
        }
      });
      return;
    }
    final owner = _owner;
    final auth = context.read<AuthProvider>();
    setState(() => _busy = true);
    try {
      final result = await _service.save(draft);
      if (!_owns(owner)) return;
      await auth.reloadUserSession();
      if (!_owns(owner)) return;
      final account = auth.currentUser;
      if (account != null) {
        _apply(CustomerProfileDraft.fromAccount(account, _service.identity!));
      }
      setState(() {
        _editing = false;
        _avatarBytes = null;
      });
      _message(
        result.pendingEmail == null
            ? 'تم حفظ بيانات الحساب'
            : 'تم حفظ البيانات. أكّد البريد الجديد من الرابط المرسل إليه.',
      );
    } catch (error) {
      if (_owns(owner)) {
        _message(
          error is ArgumentError
              ? '${error.message}'
              : 'تعذّر إكمال الحفظ. حاول مرة أخرى.',
        );
      }
    } finally {
      if (_owns(owner)) setState(() => _busy = false);
    }
  }

  Future<void> _pickAvatar() async {
    if (_busy || _uploading || _owner == null) return;
    final owner = _owner!;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('اختيار من الصور'),
              onTap: () => Navigator.pop(sheet, ImageSource.gallery),
            ),
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined),
              title: const Text('التقاط صورة'),
              onTap: () => Navigator.pop(sheet, ImageSource.camera),
            ),
          ],
        ),
      ),
    );
    if (source == null || !_owns(owner)) return;
    try {
      final picked = await ImagePicker().pickImage(
        source: source,
        maxWidth: 600,
        maxHeight: 600,
        imageQuality: 85,
      );
      if (picked == null || !_owns(owner)) return;
      final bytes = await picked.readAsBytes();
      if (!_owns(owner)) return;
      setState(() => _uploading = true);
      final url = await CloudflareR2Service.uploadUserAvatar(
        imageBytes: bytes,
        userId: owner,
        contentType:
            picked.mimeType ??
            (picked.name.toLowerCase().endsWith('.png')
                ? 'image/png'
                : 'image/jpeg'),
        persistProfile: false,
      );
      if (!_owns(owner)) return;
      setState(() {
        _avatar = url;
        _avatarBytes = bytes;
        _editing = true;
      });
    } catch (_) {
      if (_owns(owner)) _message('تعذر رفع الصورة. أعد المحاولة.');
    } finally {
      if (_owns(owner)) setState(() => _uploading = false);
    }
  }

  Future<void> _pickDate() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final owner = _owner;
    final now = DateTime.now();
    final existing = DateTime.tryParse(_birthDate);
    final date = await showDatePicker(
      context: context,
      locale: const Locale('ar', 'EG'),
      initialDate:
          existing != null && !existing.isAfter(now) && existing.year >= 1900
          ? existing
          : DateTime(now.year - 18),
      firstDate: DateTime(1900),
      lastDate: now,
      helpText: 'تاريخ الميلاد (اختياري)',
      cancelText: 'إلغاء',
      confirmText: 'حفظ',
    );
    if (date == null || !_owns(owner)) return;
    setState(() {
      _birthDate =
          '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
      _fields['birthDate']!.text = _displayDate(date);
      _errors.remove('birthDate');
    });
  }

  Future<void> _delete() async {
    if (_busy || _uploading || _owner == null) return;
    final owner = _owner!;
    final auth = context.read<AuthProvider>();
    final shell = context.read<CustomerShellController>();
    final cart = context.read<CartProvider>();
    final agreed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('حذف الحساب'),
        content: const Text(
          'سيتم حذف حسابك نهائياً ولن تتمكن من الدخول به مجدداً. لا يمكن التراجع عن هذا الإجراء. هل تريد المتابعة؟',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('إلغاء'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text(
              'حذف الحساب نهائياً',
              style: TextStyle(color: Colors.red),
            ),
          ),
        ],
      ),
    );
    if (agreed != true || !_owns(owner)) return;
    setState(() => _busy = true);
    try {
      await ApiService().deleteOwnAccount(owner);
      if (!_owns(owner)) return;
      await auth.signOut();
      if (!mounted ||
          (auth.authenticatedUserId != null &&
              auth.authenticatedUserId != owner)) {
        return;
      }
      cart.clearCustomerSession();
      _message('تم حذف حسابك.');
      shell.select(context, 3);
    } catch (error) {
      if (_owns(owner)) {
        _message(
          error is CustomerAccountDeletionException
              ? error.message
              : 'لم يكتمل حذف الحساب. تحقق من الاتصال أو تواصل مع الدعم.',
        );
      }
    } finally {
      if (_owns(owner)) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final ready = _owner != null && auth.currentUser?.id == _owner;
    return CustomerPageFrame(
      title: 'بيانات الحساب',
      onBack: _editing || _busy || _uploading ? _cancelEdit : null,
      backLabel: _editing ? 'إلغاء التعديل' : 'رجوع',
      action: ready
          ? TextButton(
              onPressed: _busy || _uploading
                  ? null
                  : () {
                      if (_editing) {
                        _save();
                      } else {
                        setState(() => _editing = true);
                      }
                    },
              style: TextButton.styleFrom(
                backgroundColor: _editing ? AppColors.primary : Colors.white,
                foregroundColor: _editing ? Colors.white : AppColors.accountInk,
                side: const BorderSide(color: Color(0xFFE5E7EB)),
                shape: const StadiumBorder(),
              ),
              child: Text(
                _busy
                    ? 'جارٍ الحفظ…'
                    : _editing
                    ? 'حفظ'
                    : 'تعديل',
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
            )
          : null,
      child: ready
          ? CustomerProfileForm(
              controllers: _fields,
              fieldAnchors: _anchors,
              errors: _errors,
              onFieldChanged: _clearFieldError,
              editing: _editing,
              busy: _busy || _uploading,
              uploading: _uploading,
              initial: auth.currentUser!.name.trim().isEmpty
                  ? 'س'
                  : auth.currentUser!.name.trim().substring(0, 1),
              avatarUrl: _avatar,
              avatarBytes: _avatarBytes,
              gender: _gender,
              hasWhatsApp: _whatsApp,
              receiveOffers: _offers,
              newsletter: _newsletter,
              onPickAvatar: _pickAvatar,
              onRemoveAvatar: () => setState(() {
                _avatar = null;
                _avatarBytes = null;
                _editing = true;
              }),
              onDate: _pickDate,
              onClearDate: () => setState(() {
                _birthDate = '';
                _fields['birthDate']!.clear();
                _errors.remove('birthDate');
              }),
              onGender: (value) => setState(() {
                _gender = value;
                _errors.remove('gender');
              }),
              onWhatsApp: (value) => setState(() => _whatsApp = value),
              onOffers: (value) => setState(() {
                _offers = value;
                _editing = true;
              }),
              onNewsletter: (value) => setState(() {
                _newsletter = value;
                _editing = true;
              }),
              onDelete: _delete,
            )
          : auth.isLoading
          ? const CustomerSkeleton(
              layout: CustomerSkeletonLayout.profile,
              label: 'جارٍ تحميل بيانات الحساب…',
            )
          : Center(
              child: auth.isAuthenticated
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Text('تعذّر تحميل بيانات الحساب'),
                        TextButton(
                          onPressed: auth.reloadUserSession,
                          child: const Text('إعادة المحاولة'),
                        ),
                      ],
                    )
                  : TextButton(
                      onPressed: () => ensureCustomerSignIn(context),
                      child: const Text('تسجيل الدخول لعرض بيانات الحساب'),
                    ),
            ),
    );
  }

  @override
  void dispose() {
    for (final field in _fields.values) {
      field.dispose();
    }
    super.dispose();
  }
}
