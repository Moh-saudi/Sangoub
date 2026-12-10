import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../widgets/delivery_location_dialog.dart';
import '../client/client_home_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    this.onAuthenticated,
    this.checkoutRequired = false,
  });

  /// Called after Supabase has authenticated the customer and loaded their profile.
  /// Checkout uses this callback to return to the preserved cart/checkout route.
  final Future<void> Function()? onAuthenticated;
  final bool checkoutRequired;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _loginFormKey = GlobalKey<FormState>();
  final _registerFormKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _addressController = TextEditingController();
  final _floorController = TextEditingController();
  final _roomController = TextEditingController();
  DeliveryLocation? _pickedLocation;
  ({String email, DeliveryLocation location})? _pendingRegistration;

  bool _registerMode = false;
  bool _obscurePassword = true;
  bool _completing = false;
  String? _notice;
  bool _noticeIsError = false;

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _nameController.dispose();
    _phoneController.dispose();
    _addressController.dispose();
    _floorController.dispose();
    _roomController.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    if (!(_loginFormKey.currentState?.validate() ?? false)) return;
    final auth = context.read<AuthProvider>();
    try {
      await auth.signInWithEmailAndPassword(
        email: _emailController.text,
        password: _passwordController.text,
      );
      await _completeAuthentication();
    } catch (error) {
      if (!mounted) return;
      _showNotice(auth.errorMessage ?? error.toString(), isError: true);
    }
  }

  Future<void> _register() async {
    final auth = context.read<AuthProvider>();
    if (auth.isLoading ||
        !(_registerFormKey.currentState?.validate() ?? false)) {
      return;
    }
    final email = _emailController.text.trim();
    final address = _addressController.text.trim();
    final location =
        _pickedLocation ??
        (address: address, details: '', lat: null, lng: null);
    _pendingRegistration = (email: email, location: location);
    try {
      final signedIn = await auth.signUpWithEmailAndPassword(
        email: email,
        password: _passwordController.text,
        fullName: _nameController.text,
        phone: _normalizePhone(_phoneController.text),
        address: address,
        floor: _floorController.text.trim(),
        room: _roomController.text.trim(),
      );
      if (!mounted) return;
      if (signedIn) {
        await _completeAuthentication();
      } else {
        _passwordController.clear();
        setState(() {
          _registerMode = false;
          _noticeIsError = false;
          _notice =
              'تحقق من بريدك الإلكتروني لإكمال إنشاء الحساب، ثم ارجع لتسجيل الدخول.';
        });
      }
    } catch (error) {
      if (!mounted) return;
      _pendingRegistration = null;
      _showNotice(auth.errorMessage ?? error.toString(), isError: true);
    }
  }

  Future<void> _signInWithGoogle() async {
    final auth = context.read<AuthProvider>();
    _showNotice(
      widget.checkoutRequired
          ? 'سنفتح صفحة Google الآمنة، ثم نعيدك لإتمام الطلب تلقائيًا.'
          : 'سنفتح صفحة Google الآمنة، ثم نعيدك إلى التطبيق تلقائيًا.',
    );
    try {
      await auth.signInWithGoogle();
    } catch (error) {
      if (!mounted) return;
      _showNotice(auth.errorMessage ?? error.toString(), isError: true);
    }
  }

  Future<void> _completeAuthentication() async {
    if (_completing) return;
    final auth = context.read<AuthProvider>();
    final customer = auth.currentUser;
    if (!auth.isAuthenticated || customer == null) return;

    _completing = true;
    final registration = _pendingRegistration;
    if (registration != null &&
        registration.email.toLowerCase() ==
            customer.email.trim().toLowerCase()) {
      final location = registration.location;
      context.read<CartProvider>().setDeliveryLocation(
        address: location.address,
        details: location.details,
        latitude: location.lat,
        longitude: location.lng,
      );
    }
    if (widget.onAuthenticated != null) {
      await widget.onAuthenticated!();
      return;
    }
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => const ClientHomeScreen()),
      (route) => false,
    );
  }

  void _selectRegistration(bool register) {
    if (register && _addressController.text.isEmpty) {
      final cart = context.read<CartProvider>();
      _addressController.text = cart.selectedMinistry;
      if (cart.selectedAddressLine.isNotEmpty) {
        _pickedLocation = (
          address: cart.selectedAddressLine,
          details: cart.selectedBuildingDetails,
          lat: cart.selectedLatitude,
          lng: cart.selectedLongitude,
        );
      }
    }
    setState(() {
      _registerMode = register;
      _notice = null;
    });
  }

  Future<void> _pickRegistrationAddress() async {
    final previous = _pickedLocation;
    final result = await showDeliveryLocationDialog(
      context,
      address: previous?.address ?? _addressController.text,
      details: previous?.details ?? '',
      lat: previous?.lat,
      lng: previous?.lng,
    );
    if (!mounted || result == null) return;
    _pickedLocation = result;
    _addressController.text =
        result.details.isEmpty || result.address.contains(result.details)
        ? result.address
        : '${result.address} (${result.details})';
  }

  void _maybeCompleteOAuth(AuthProvider auth) {
    if (_completing ||
        !auth.isAuthenticated ||
        auth.currentUser == null ||
        auth.isLoading) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _completeAuthentication();
    });
  }

  Future<void> _showPasswordReset() async {
    final email = _emailController.text.trim();
    final controller = TextEditingController(text: email);
    final formKey = GlobalKey<FormState>();
    final shouldSend = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('استعادة كلمة المرور'),
        content: Form(
          key: formKey,
          child: TextFormField(
            controller: controller,
            keyboardType: TextInputType.emailAddress,
            textDirection: TextDirection.ltr,
            decoration: const InputDecoration(labelText: 'البريد الإلكتروني'),
            validator: _validateEmail,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('رجوع'),
          ),
          FilledButton(
            onPressed: () {
              if (formKey.currentState?.validate() ?? false) {
                Navigator.pop(dialogContext, true);
              }
            },
            child: const Text('إرسال الرابط'),
          ),
        ],
      ),
    );

    if (shouldSend != true || !mounted) {
      controller.dispose();
      return;
    }
    try {
      await context.read<AuthProvider>().sendPasswordResetEmail(
        controller.text,
      );
      if (mounted) _showNotice('أرسلنا رابط استعادة كلمة المرور إلى بريدك.');
    } catch (error) {
      if (mounted) {
        _showNotice(
          context.read<AuthProvider>().errorMessage ?? error.toString(),
          isError: true,
        );
      }
    } finally {
      controller.dispose();
    }
  }

  void _showNotice(String text, {bool isError = false}) {
    if (!mounted) return;
    setState(() {
      _notice = text.replaceFirst('Exception: ', '');
      _noticeIsError = isError;
    });
  }

  static String? _validateEmail(String? value) {
    final email = value?.trim() ?? '';
    if (email.isEmpty) return 'أدخل البريد الإلكتروني.';
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      return 'تحقق من صيغة البريد الإلكتروني.';
    }
    return null;
  }

  static String _normalizePhone(String value) => value
      .replaceAll(RegExp(r'[\s-]'), '')
      .replaceAllMapped(RegExp('[٠-٩۰-۹]'), (match) {
        final digit = match[0]!.codeUnitAt(0);
        return (digit - (digit >= 0x6F0 ? 0x6F0 : 0x660)).toString();
      });

  String? _validatePhone(String? value) {
    final phone = _normalizePhone(value ?? '');
    if (phone.isEmpty) return 'أدخل رقم الهاتف لاستخدامه في الطلب.';
    if (!RegExp(r'^(\+20|0)?1[0125][0-9]{8}$').hasMatch(phone)) {
      return 'أدخل رقم هاتف مصريًا صحيحًا.';
    }
    return null;
  }

  InputDecoration _inputDecoration(String label, IconData icon) =>
      InputDecoration(
        labelText: label,
        prefixIcon: Icon(icon, color: AppColors.primary),
        filled: true,
        fillColor: const Color(0xFFF9FAFB),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 14,
          vertical: 14,
        ),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: Color(0xFFE5E7EB)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final showGoogleSignIn = defaultTargetPlatform != TargetPlatform.iOS;
    return Consumer<AuthProvider>(
      builder: (context, auth, _) {
        _maybeCompleteOAuth(auth);
        return Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.background,
            leading: IconButton(
              tooltip: 'رجوع',
              onPressed: () => Navigator.of(context).maybePop(),
              icon: const Icon(Icons.arrow_back_rounded),
            ),
          ),
          body: SafeArea(
            top: false,
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 480),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
                  child: Form(
                    key: _registerMode ? _registerFormKey : _loginFormKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Container(
                          width: 72,
                          height: 72,
                          margin: const EdgeInsets.only(bottom: 16),
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(22),
                            border: Border.all(color: const Color(0xFFE5E7EB)),
                          ),
                          child: Image.asset(
                            'assets/images/app_icon.png',
                            fit: BoxFit.contain,
                          ),
                        ),
                        Text(
                          _registerMode
                              ? 'أنشئ حساب سنجوب'
                              : 'مرحبًا بك في سنجوب',
                          style: GoogleFonts.cairo(
                            fontSize: 24,
                            fontWeight: FontWeight.w900,
                            color: AppColors.navy,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          widget.checkoutRequired
                              ? 'سجّل الدخول أو أنشئ حسابًا للمتابعة وإتمام طلبك.'
                              : 'تصفّح المتاجر، وسجّل الدخول عند إتمام الشراء.',
                          style: GoogleFonts.cairo(
                            fontSize: 13,
                            color: AppColors.textSecondary,
                            height: 1.5,
                          ),
                        ),
                        const SizedBox(height: 22),
                        SegmentedButton<bool>(
                          segments: const [
                            ButtonSegment(
                              value: false,
                              label: Text('تسجيل الدخول'),
                            ),
                            ButtonSegment(
                              value: true,
                              label: Text('حساب جديد'),
                            ),
                          ],
                          selected: {_registerMode},
                          onSelectionChanged: auth.isLoading
                              ? null
                              : (value) => _selectRegistration(value.first),
                          showSelectedIcon: false,
                        ),
                        if (_notice != null || auth.errorMessage != null) ...[
                          const SizedBox(height: 14),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color:
                                  (_noticeIsError || auth.errorMessage != null)
                                  ? const Color(0xFFFEF2F2)
                                  : const Color(0xFFF0FDF4),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color:
                                    (_noticeIsError ||
                                        auth.errorMessage != null)
                                    ? const Color(0xFFFECACA)
                                    : const Color(0xFFBBF7D0),
                              ),
                            ),
                            child: Text(
                              auth.errorMessage ?? _notice!,
                              style: GoogleFonts.cairo(
                                color:
                                    (_noticeIsError ||
                                        auth.errorMessage != null)
                                    ? const Color(0xFFB91C1C)
                                    : const Color(0xFF166534),
                                fontSize: 12,
                              ),
                            ),
                          ),
                        ],
                        if (_registerMode) ...[
                          const SizedBox(height: 18),
                          TextFormField(
                            controller: _nameController,
                            textInputAction: TextInputAction.next,
                            textCapitalization: TextCapitalization.words,
                            decoration: _inputDecoration(
                              'الاسم بالكامل',
                              Icons.person_outline_rounded,
                            ),
                            validator: (value) =>
                                (value?.trim().isNotEmpty ?? false)
                                ? null
                                : 'أدخل اسمك.',
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _phoneController,
                            keyboardType: TextInputType.phone,
                            textDirection: TextDirection.ltr,
                            textInputAction: TextInputAction.next,
                            decoration: _inputDecoration(
                              'رقم الهاتف',
                              Icons.phone_outlined,
                            ),
                            validator: _validatePhone,
                          ),
                        ],
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _emailController,
                          keyboardType: TextInputType.emailAddress,
                          textDirection: TextDirection.ltr,
                          autofillHints: const [AutofillHints.email],
                          textInputAction: TextInputAction.next,
                          decoration: _inputDecoration(
                            'البريد الإلكتروني',
                            Icons.email_outlined,
                          ),
                          validator: _validateEmail,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _passwordController,
                          obscureText: _obscurePassword,
                          textDirection: TextDirection.ltr,
                          autofillHints: _registerMode
                              ? const [AutofillHints.newPassword]
                              : const [AutofillHints.password],
                          textInputAction: _registerMode
                              ? TextInputAction.next
                              : TextInputAction.done,
                          onFieldSubmitted: (_) =>
                              _registerMode ? null : _signIn(),
                          decoration:
                              _inputDecoration(
                                'كلمة المرور',
                                Icons.lock_outline_rounded,
                              ).copyWith(
                                suffixIcon: IconButton(
                                  tooltip: _obscurePassword
                                      ? 'إظهار كلمة المرور'
                                      : 'إخفاء كلمة المرور',
                                  onPressed: () => setState(
                                    () => _obscurePassword = !_obscurePassword,
                                  ),
                                  icon: Icon(
                                    _obscurePassword
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                  ),
                                ),
                              ),
                          validator: (value) {
                            if (value == null || value.isEmpty) {
                              return 'أدخل كلمة المرور.';
                            }
                            if (_registerMode && value.length < 6) {
                              return 'كلمة المرور 6 خانات على الأقل.';
                            }
                            return null;
                          },
                        ),
                        if (_registerMode) ...[
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _addressController,
                            textInputAction: TextInputAction.next,
                            maxLines: 2,
                            decoration:
                                _inputDecoration(
                                  'عنوان التوصيل',
                                  Icons.location_on_outlined,
                                ).copyWith(
                                  hintText: 'اسم الشارع والحي والمدينة',
                                  suffixIcon: IconButton(
                                    tooltip: 'اختيار العنوان من الخريطة',
                                    onPressed: auth.isLoading
                                        ? null
                                        : _pickRegistrationAddress,
                                    icon: const Icon(Icons.map_outlined),
                                  ),
                                ),
                            onChanged: (_) => _pickedLocation = null,
                            validator: (value) {
                              final address = value?.trim() ?? '';
                              if (address.length < 5) {
                                return 'أدخل اسم الشارع والحي للتوصيل.';
                              }
                              if (address.length > 500) {
                                return 'اختصر عنوان التوصيل إلى 500 حرف.';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _floorController,
                            textInputAction: TextInputAction.next,
                            maxLength: 60,
                            decoration: _inputDecoration(
                              'رقم الدور (اختياري)',
                              Icons.layers_outlined,
                            ).copyWith(counterText: ''),
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _roomController,
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => _register(),
                            maxLength: 80,
                            decoration: _inputDecoration(
                              'رقم الشقة أو المكتب (اختياري)',
                              Icons.door_front_door_outlined,
                            ).copyWith(counterText: ''),
                          ),
                        ],
                        if (!_registerMode)
                          Align(
                            alignment: Alignment.centerLeft,
                            child: TextButton(
                              onPressed: auth.isLoading
                                  ? null
                                  : _showPasswordReset,
                              child: const Text('نسيت كلمة المرور؟'),
                            ),
                          ),
                        const SizedBox(height: 8),
                        SizedBox(
                          height: 52,
                          child: FilledButton(
                            onPressed: auth.isLoading
                                ? null
                                : (_registerMode ? _register : _signIn),
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.primary,
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            child: auth.isLoading
                                ? const SizedBox.square(
                                    dimension: 22,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2.4,
                                      color: Colors.white,
                                    ),
                                  )
                                : Text(
                                    _registerMode
                                        ? 'إنشاء الحساب'
                                        : 'تسجيل الدخول',
                                  ),
                          ),
                        ),
                        if (showGoogleSignIn) ...[
                          const SizedBox(height: 18),
                          Row(
                            children: [
                              const Expanded(child: Divider()),
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                ),
                                child: Text(
                                  'أو',
                                  style: GoogleFonts.cairo(
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                              ),
                              const Expanded(child: Divider()),
                            ],
                          ),
                          const SizedBox(height: 14),
                          SizedBox(
                            height: 50,
                            child: OutlinedButton.icon(
                              onPressed: auth.isLoading
                                  ? null
                                  : _signInWithGoogle,
                              icon: Image.asset(
                                'assets/images/google_logo.png',
                                width: 21,
                                height: 21,
                              ),
                              label: const Text('المتابعة باستخدام Google'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: AppColors.navy,
                                backgroundColor: Colors.white,
                                side: const BorderSide(
                                  color: Color(0xFFE5E7EB),
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(14),
                                ),
                              ),
                            ),
                          ),
                        ],
                        if (widget.checkoutRequired) ...[
                          const SizedBox(height: 12),
                          Text(
                            'لن تُحذف سلتك عند الرجوع من تسجيل الدخول.',
                            textAlign: TextAlign.center,
                            style: GoogleFonts.cairo(
                              fontSize: 11,
                              color: AppColors.textSecondary,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
