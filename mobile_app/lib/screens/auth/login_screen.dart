import 'package:flutter/gestures.dart' show TapGestureRecognizer;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show AuthException;

import '../../core/services/auth_email_status_service.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../widgets/delivery_location_dialog.dart';
import '../../widgets/storefront_icon.dart';
import '../client/client_home_screen.dart';
import '../profile/customer_legal_screen.dart';

enum _NoticeKind { success, info, error }

enum _ResetOutcome { sent, register }

class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    this.onAuthenticated,
    this.checkoutRequired = false,
    this.emailStatusService,
  });

  /// Called after Supabase has authenticated the customer and loaded their profile.
  /// Checkout uses this callback to return to the preserved cart/checkout route.
  final Future<void> Function()? onAuthenticated;
  final bool checkoutRequired;

  /// Checks whether an email has an account before a reset link is sent.
  final AuthEmailStatusService? emailStatusService;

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
  bool _acceptedTerms = false;
  String? _notice;
  _NoticeKind _noticeKind = _NoticeKind.success;
  bool _appleReady = false;
  final _termsTap = TapGestureRecognizer();
  final _privacyTap = TapGestureRecognizer();

  @override
  void initState() {
    super.initState();
    _checkApple();
  }

  Future<void> _checkApple() async {
    try {
      final ready = await context.read<AuthProvider>().isAppleEnabled();
      if (mounted && ready) setState(() => _appleReady = true);
    } catch (_) {}
  }

  @override
  void dispose() {
    _termsTap.dispose();
    _privacyTap.dispose();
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
      _showNotice(auth.errorMessage ?? _plain(error), kind: _NoticeKind.error);
    }
  }

  Future<void> _register() async {
    final auth = context.read<AuthProvider>();
    if (auth.isLoading ||
        !(_registerFormKey.currentState?.validate() ?? false)) {
      return;
    }
    if (!_acceptedTerms) {
      _showNotice(
        'وافق على الشروط والأحكام وسياسة الخصوصية لإنشاء الحساب.',
        kind: _NoticeKind.error,
      );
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
          _noticeKind = _NoticeKind.success;
          _notice =
              'تحقق من بريدك الإلكتروني لإكمال إنشاء الحساب، ثم ارجع لتسجيل الدخول.';
        });
      }
    } catch (error) {
      if (!mounted) return;
      _pendingRegistration = null;
      _showNotice(auth.errorMessage ?? _plain(error), kind: _NoticeKind.error);
    }
  }

  Future<void> _signInWithProvider(bool apple) async {
    final auth = context.read<AuthProvider>();
    setState(() => _notice = null);
    try {
      await (apple ? auth.signInWithApple() : auth.signInWithGoogle());
      if (!mounted) return;
      _showNotice(
        widget.checkoutRequired
            ? 'أكمل الدخول في الصفحة التي فُتحت، وسنعيدك لإتمام طلبك تلقائيًا.'
            : 'أكمل الدخول في الصفحة التي فُتحت، وسنعيدك إلى التطبيق تلقائيًا.',
        kind: _NoticeKind.info,
      );
    } catch (error) {
      if (!mounted) return;
      final message = auth.errorMessage ?? _plain(error);
      _showNotice(
        message,
        kind: message == AuthProvider.appleUnavailable
            ? _NoticeKind.info
            : _NoticeKind.error,
      );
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
    final result = await showDialog<({_ResetOutcome outcome, String email})>(
      context: context,
      builder: (_) => _PasswordResetDialog(
        initialEmail: _emailController.text.trim(),
        statusService: widget.emailStatusService ?? AuthEmailStatusService(),
        auth: context.read<AuthProvider>(),
        text: _text,
        validateEmail: _validateEmail,
        plain: _plain,
      ),
    );
    if (!mounted || result == null) return;
    switch (result.outcome) {
      case _ResetOutcome.sent:
        _showNotice(
          'تم إرسال رسالة إلى بريدك\n\u2066${result.email}\u2069\n'
          'افتح الرسالة واضغط الزر لاختيار كلمة مرور جديدة. '
          'إن لم تجدها خلال دقائق، افحص البريد غير المرغوب.',
        );
      case _ResetOutcome.register:
        _emailController.text = result.email;
        _selectRegistration(true);
    }
  }

  static String _plain(Object error) => error is AuthException
      ? error.message
      : 'حدث خطأ غير متوقع. حاول مرة أخرى.';

  void _showNotice(String text, {_NoticeKind kind = _NoticeKind.success}) {
    if (!mounted) return;
    setState(() {
      _notice = text.replaceFirst('Exception: ', '');
      _noticeKind = kind;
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

  static const _ink = Color(0xFF111827);
  static const _label = Color(0xFF374151);
  static const _muted = Color(0xFF6B7280);
  static const _faint = Color(0xFF9CA3AF);
  static const _line = Color(0xFFE5E7EB);
  static const _orange = Color(0xFFFF5900);

  TextStyle _text(
    double size, {
    Color color = _ink,
    FontWeight weight = FontWeight.w700,
  }) => GoogleFonts.cairo(
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: 1.4,
  );

  InputDecoration _decoration(String hint, String? icon) => InputDecoration(
    hintText: hint,
    hintStyle: _text(13, color: _faint, weight: FontWeight.w600),
    isDense: true,
    filled: true,
    fillColor: const Color(0xFFF9FAFB),
    contentPadding: EdgeInsetsDirectional.fromSTEB(
      icon == null ? 12 : 0,
      11,
      12,
      11,
    ),
    prefixIcon: icon == null
        ? null
        : Padding(
            padding: const EdgeInsetsDirectional.only(start: 12, end: 8),
            child: StorefrontIcon(icon, size: 16, color: _faint),
          ),
    prefixIconConstraints: const BoxConstraints(minWidth: 36, minHeight: 20),
    errorStyle: _text(
      11,
      color: const Color(0xFFDC2626),
      weight: FontWeight.w600,
    ),
    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: _line),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: _orange),
    ),
    errorBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: Color(0xFFFCA5A5)),
    ),
  );

  /// A label above the input, as on the website form.
  Widget _field({
    required String label,
    required TextEditingController controller,
    String hint = '',
    String? icon,
    bool muted = false,
    TextInputType? keyboardType,
    TextDirection? textDirection,
    TextInputAction? action,
    Iterable<String>? autofill,
    bool obscure = false,
    Widget? suffix,
    int? maxLength,
    ValueChanged<String>? onChanged,
    ValueChanged<String>? onSubmitted,
    FormFieldValidator<String>? validator,
  }) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text(
        '$label:',
        style: _text(
          12,
          color: muted ? _muted : _label,
          weight: muted ? FontWeight.w700 : FontWeight.w900,
        ),
      ),
      const SizedBox(height: 5),
      TextFormField(
        key: ValueKey('auth-field-$label'),
        controller: controller,
        keyboardType: keyboardType,
        textDirection: textDirection,
        textInputAction: action,
        autofillHints: autofill,
        obscureText: obscure,
        maxLength: maxLength,
        onChanged: onChanged,
        onFieldSubmitted: onSubmitted,
        validator: validator,
        style: _text(13.5),
        decoration: _decoration(hint, icon).copyWith(
          counterText: '',
          suffixIcon: suffix,
          suffixIconConstraints: const BoxConstraints(
            minWidth: 40,
            minHeight: 36,
          ),
        ),
      ),
    ],
  );

  Widget _header() => Row(
    children: [
      Container(
        width: 48,
        height: 48,
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          color: const Color(0xFFFFF2EC),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFFFD4C2)),
        ),
        child: Image.asset(
          'assets/images/mascot_delivery.png',
          fit: BoxFit.contain,
          semanticLabel: 'سنجوب',
        ),
      ),
      const SizedBox(width: 12),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _registerMode
                  ? 'فتح حساب جديد في سنجوب'
                  : 'تسجيل الدخول إلى سنجوب',
              style: _text(16, weight: FontWeight.w900),
            ),
            Text(
              widget.checkoutRequired
                  ? 'سجّل الدخول أو أنشئ حسابًا لإتمام طلبك'
                  : 'حساب موحد للتوصيل السريع لجميع الطلبات',
              style: _text(11.5, color: _muted, weight: FontWeight.w500),
            ),
          ],
        ),
      ),
    ],
  );

  Widget _tabs(AuthProvider auth) {
    Widget tab(String label, bool register) {
      final selected = _registerMode == register;
      return Expanded(
        child: Semantics(
          button: true,
          selected: selected,
          child: GestureDetector(
            onTap: auth.isLoading || selected
                ? null
                : () => _selectRegistration(register),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 160),
              height: 40,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: selected ? Colors.white : Colors.transparent,
                borderRadius: BorderRadius.circular(12),
                boxShadow: selected
                    ? const [
                        BoxShadow(
                          color: Color(0x14000000),
                          blurRadius: 2,
                          offset: Offset(0, 1),
                        ),
                      ]
                    : null,
              ),
              child: Text(
                label,
                style: _text(
                  13,
                  color: selected ? _orange : _muted,
                  weight: FontWeight.w900,
                ),
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: const Color(0xFFF3F4F6),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        children: [tab('تسجيل الدخول', false), tab('إنشاء حساب جديد', true)],
      ),
    );
  }

  Widget _noticeBox(String text, _NoticeKind kind) {
    final (background, border, foreground, icon) = switch (kind) {
      _NoticeKind.error => (
        const Color(0xFFFEF2F2),
        const Color(0xFFFECACA),
        const Color(0xFFDC2626),
        'circle-alert',
      ),
      _NoticeKind.info => (
        const Color(0xFFFFF7ED),
        const Color(0xFFFED7AA),
        const Color(0xFFC2410C),
        'info',
      ),
      _NoticeKind.success => (
        const Color(0xFFF0FDF4),
        const Color(0xFFBBF7D0),
        const Color(0xFF15803D),
        'check',
      ),
    };
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: background,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: border),
        ),
        child: Row(
          children: [
            StorefrontIcon(icon, size: 16, color: foreground),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [Text(text, style: _text(12, color: foreground))],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _socialButton({
    required String label,
    required String semantics,
    required Widget icon,
    required VoidCallback? onPressed,
    bool dark = false,
    bool soon = false,
  }) {
    final background = soon
        ? const Color(0xFFF3F4F6)
        : (dark ? Colors.black : Colors.white);
    final foreground = soon ? _faint : (dark ? Colors.white : _label);
    return Semantics(
      label: soon ? '$semantics، قريبًا' : semantics,
      button: true,
      enabled: !soon && onPressed != null,
      excludeSemantics: true,
      child: SizedBox(
        height: 48,
        child: OutlinedButton(
          onPressed: soon ? null : onPressed,
          style: OutlinedButton.styleFrom(
            backgroundColor: background,
            disabledBackgroundColor: background,
            foregroundColor: foreground,
            disabledForegroundColor: foreground,
            side: BorderSide(
              color: soon
                  ? const Color(0xFFE5E7EB)
                  : (dark ? Colors.black : const Color(0xFFD1D5DB)),
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              icon,
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  label,
                  style: _text(14, color: foreground, weight: FontWeight.w900),
                ),
              ),
              if (soon) ...[
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 1,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    'قريبًا',
                    style: _text(10, color: _muted, weight: FontWeight.w800),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  void _openLegal(String tab) => Navigator.of(context).push<void>(
    MaterialPageRoute(builder: (_) => CustomerLegalScreen(initialTab: tab)),
  );

  List<InlineSpan> _legalLinks(TextStyle link) => [
    TextSpan(
      text: 'الشروط والأحكام',
      style: link,
      recognizer: _termsTap..onTap = () => _openLegal('terms'),
    ),
    const TextSpan(text: ' و'),
    TextSpan(
      text: 'سياسة الخصوصية',
      style: link,
      recognizer: _privacyTap..onTap = () => _openLegal('privacy'),
    ),
  ];

  Widget _termsCheckbox() {
    final link = _text(
      12,
      color: _orange,
      weight: FontWeight.w800,
    ).copyWith(decoration: TextDecoration.underline, decorationColor: _orange);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox.square(
          dimension: 28,
          child: Checkbox(
            key: const ValueKey('auth-accept-terms'),
            value: _acceptedTerms,
            activeColor: _orange,
            side: const BorderSide(color: Color(0xFFD1D5DB), width: 1.5),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(5),
            ),
            onChanged: (value) =>
                setState(() => _acceptedTerms = value ?? false),
          ),
        ),
        const SizedBox(width: 6),
        Expanded(
          child: GestureDetector(
            onTap: () => setState(() => _acceptedTerms = !_acceptedTerms),
            child: Padding(
              padding: const EdgeInsets.only(top: 3),
              child: Text.rich(
                TextSpan(text: 'قرأت وأوافق على ', children: _legalLinks(link)),
                style: _text(12, color: _label),
              ),
            ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Consumer<AuthProvider>(
      builder: (context, auth, _) {
        _maybeCompleteOAuth(auth);
        final notice = auth.errorMessage ?? _notice;
        final kind = auth.errorMessage != null
            ? (auth.errorMessage == AuthProvider.appleUnavailable
                  ? _NoticeKind.info
                  : _NoticeKind.error)
            : _noticeKind;
        final busy = auth.isLoading;
        final footnoteLink = _text(
          11,
          color: _muted,
          weight: FontWeight.w800,
        ).copyWith(decoration: TextDecoration.underline);
        return Scaffold(
          backgroundColor: Colors.white,
          appBar: AppBar(
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            leading: IconButton(
              tooltip: 'رجوع',
              onPressed: () => Navigator.of(context).maybePop(),
              icon: const Icon(Icons.arrow_back_rounded),
            ),
          ),
          bottomNavigationBar: SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 6, 24, 10),
              child: Text.rich(
                TextSpan(
                  text: 'بالمتابعة فأنت توافق على ',
                  children: _legalLinks(footnoteLink),
                ),
                textAlign: TextAlign.center,
                style: _text(11, color: _muted, weight: FontWeight.w500),
              ),
            ),
          ),
          body: SafeArea(
            top: false,
            bottom: false,
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 448),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
                  child: Form(
                    key: _registerMode ? _registerFormKey : _loginFormKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _header(),
                        const SizedBox(height: 16),
                        _tabs(auth),
                        if (notice != null) ...[
                          const SizedBox(height: 14),
                          _noticeBox(notice, kind),
                        ],
                        const SizedBox(height: 14),
                        Row(
                          children: [
                            Expanded(
                              child: _socialButton(
                                label: 'Google',
                                semantics: 'المتابعة باستخدام حساب Google',
                                icon: Image.asset(
                                  'assets/images/google_logo.png',
                                  width: 18,
                                  height: 18,
                                ),
                                onPressed: busy
                                    ? null
                                    : () => _signInWithProvider(false),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: _socialButton(
                                label: 'Apple',
                                semantics: 'المتابعة باستخدام Apple',
                                icon: Icon(
                                  Icons.apple,
                                  size: 21,
                                  color: _appleReady ? Colors.white : _faint,
                                ),
                                dark: true,
                                soon: !_appleReady,
                                onPressed: busy
                                    ? null
                                    : () => _signInWithProvider(true),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        Row(
                          children: [
                            const Expanded(child: Divider(color: _line)),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                              ),
                              child: Text(
                                'أو بالبريد وكلمة المرور',
                                style: _text(11, color: _faint),
                              ),
                            ),
                            const Expanded(child: Divider(color: _line)),
                          ],
                        ),
                        const SizedBox(height: 12),
                        if (_registerMode) ...[
                          _field(
                            label: 'الاسم بالكامل',
                            controller: _nameController,
                            hint: 'مثال: محمد مصطفى',
                            icon: 'user',
                            action: TextInputAction.next,
                            validator: (value) =>
                                (value?.trim().isNotEmpty ?? false)
                                ? null
                                : 'أدخل اسمك.',
                          ),
                          const SizedBox(height: 12),
                          _field(
                            label:
                                'رقم الهاتف / الواتساب (للتواصل وتأكيد الطلب)',
                            controller: _phoneController,
                            hint: '01012345678',
                            icon: 'phone',
                            keyboardType: TextInputType.phone,
                            action: TextInputAction.next,
                            validator: _validatePhone,
                          ),
                          const SizedBox(height: 12),
                        ],
                        _field(
                          label: 'البريد الإلكتروني',
                          controller: _emailController,
                          hint: 'name@example.com',
                          icon: 'mail',
                          keyboardType: TextInputType.emailAddress,
                          textDirection: TextDirection.ltr,
                          autofill: const [AutofillHints.email],
                          action: TextInputAction.next,
                          validator: _validateEmail,
                        ),
                        const SizedBox(height: 12),
                        _field(
                          label: 'كلمة المرور',
                          controller: _passwordController,
                          hint: '••••••••',
                          icon: 'lock',
                          obscure: _obscurePassword,
                          textDirection: TextDirection.ltr,
                          autofill: _registerMode
                              ? const [AutofillHints.newPassword]
                              : const [AutofillHints.password],
                          action: _registerMode
                              ? TextInputAction.next
                              : TextInputAction.done,
                          onSubmitted: (_) => _registerMode ? null : _signIn(),
                          suffix: IconButton(
                            tooltip: _obscurePassword
                                ? 'إظهار كلمة المرور'
                                : 'إخفاء كلمة المرور',
                            iconSize: 18,
                            color: _faint,
                            onPressed: () => setState(
                              () => _obscurePassword = !_obscurePassword,
                            ),
                            icon: Icon(
                              _obscurePassword
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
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
                          _field(
                            label: 'مكان التوصيل والشارع',
                            controller: _addressController,
                            hint: 'اسم الشارع / الحي / المدينة / المبنى',
                            icon: 'map-pin',
                            action: TextInputAction.next,
                            onChanged: (_) => _pickedLocation = null,
                            suffix: IconButton(
                              tooltip: 'اختيار العنوان من الخريطة',
                              iconSize: 18,
                              color: _orange,
                              onPressed: busy ? null : _pickRegistrationAddress,
                              icon: const Icon(Icons.map_outlined),
                            ),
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
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: _field(
                                  label: 'رقم الدور (اختياري)',
                                  controller: _floorController,
                                  hint: 'مثال: الدور 4',
                                  muted: true,
                                  maxLength: 60,
                                  action: TextInputAction.next,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: _field(
                                  label: 'رقم الشقة/المكتب',
                                  controller: _roomController,
                                  hint: 'مثال: 402',
                                  muted: true,
                                  maxLength: 80,
                                  action: TextInputAction.done,
                                  onSubmitted: (_) => _register(),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          _termsCheckbox(),
                        ],
                        if (!_registerMode)
                          Align(
                            alignment: AlignmentDirectional.centerEnd,
                            child: TextButton(
                              onPressed: busy ? null : _showPasswordReset,
                              style: TextButton.styleFrom(
                                foregroundColor: _orange,
                                textStyle: _text(12, weight: FontWeight.w800),
                              ),
                              child: const Text('نسيت كلمة المرور؟'),
                            ),
                          ),
                        const SizedBox(height: 8),
                        SizedBox(
                          height: 48,
                          child: FilledButton(
                            onPressed: busy
                                ? null
                                : (_registerMode ? _register : _signIn),
                            style: FilledButton.styleFrom(
                              backgroundColor: _orange,
                              foregroundColor: Colors.white,
                              disabledBackgroundColor: const Color(0xFFFFB38A),
                              textStyle: _text(14, weight: FontWeight.w900),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: busy
                                ? const SizedBox.square(
                                    dimension: 20,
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
                        const SizedBox(height: 6),
                        Center(
                          child: TextButton(
                            onPressed: busy
                                ? null
                                : () => _selectRegistration(!_registerMode),
                            child: Text.rich(
                              TextSpan(
                                text: _registerMode
                                    ? 'لديك حساب بالفعل؟ '
                                    : 'ليس لديك حساب بعد؟ ',
                                style: _text(12, color: _muted),
                                children: [
                                  TextSpan(
                                    text: _registerMode
                                        ? 'تسجيل الدخول'
                                        : 'إنشاء حساب جديد',
                                    style:
                                        _text(
                                          12,
                                          color: _orange,
                                          weight: FontWeight.w900,
                                        ).copyWith(
                                          decoration: TextDecoration.underline,
                                          decorationColor: _orange,
                                        ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        if (widget.checkoutRequired)
                          Text(
                            'لن تُحذف سلتك عند الرجوع من تسجيل الدخول.',
                            textAlign: TextAlign.center,
                            style: _text(
                              11,
                              color: _muted,
                              weight: FontWeight.w500,
                            ),
                          ),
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

/// Asks for the email, checks that it has an account, then sends the link.
/// It owns its text field, so the field lives until the dialog has closed.
class _PasswordResetDialog extends StatefulWidget {
  const _PasswordResetDialog({
    required this.initialEmail,
    required this.statusService,
    required this.auth,
    required this.text,
    required this.validateEmail,
    required this.plain,
  });

  final String initialEmail;
  final AuthEmailStatusService statusService;
  final AuthProvider auth;
  final TextStyle Function(double size, {Color color, FontWeight weight}) text;
  final String? Function(String?) validateEmail;
  final String Function(Object) plain;

  @override
  State<_PasswordResetDialog> createState() => _PasswordResetDialogState();
}

class _PasswordResetDialogState extends State<_PasswordResetDialog> {
  static const _muted = Color(0xFF6B7280);
  static const _orange = Color(0xFFFF5900);
  static const _error = Color(0xFFBE123C);

  late final _controller = TextEditingController(text: widget.initialEmail);
  final _formKey = GlobalKey<FormState>();
  bool _sending = false;
  bool _unregistered = false;
  String? _problem;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _close(_ResetOutcome outcome) => Navigator.pop(context, (
    outcome: outcome,
    email: _controller.text.trim(),
  ));

  Future<void> _submit() async {
    if (_sending || !(_formKey.currentState?.validate() ?? false)) return;
    final email = _controller.text.trim();
    setState(() {
      _sending = true;
      _problem = null;
      _unregistered = false;
    });
    try {
      final status = await widget.statusService.check(email);
      if (!mounted) return;
      if (status == EmailStatus.unregistered) {
        setState(() {
          _sending = false;
          _unregistered = true;
        });
        return;
      }
      await widget.auth.sendPasswordResetEmail(email);
      if (mounted) _close(_ResetOutcome.sent);
    } on EmailStatusLimitException catch (error) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _problem = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _problem = widget.auth.errorMessage ?? widget.plain(error);
      });
    }
  }

  Widget _errorLine(String message) => Padding(
    padding: const EdgeInsets.only(top: 8),
    child: Semantics(
      liveRegion: true,
      child: Text(
        message,
        style: widget.text(12, color: _error, weight: FontWeight.w600),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final hasProblem = _unregistered || _problem != null;
    return AlertDialog(
      title: Text('استعادة كلمة المرور', style: widget.text(17)),
      content: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'اكتب بريدك، وسنرسل لك رابطًا لاختيار كلمة مرور جديدة.',
              style: widget.text(12, color: _muted, weight: FontWeight.w600),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _controller,
              enabled: !_sending,
              autofocus: widget.initialEmail.isEmpty,
              keyboardType: TextInputType.emailAddress,
              textDirection: TextDirection.ltr,
              textInputAction: TextInputAction.send,
              onFieldSubmitted: (_) => _submit(),
              onChanged: (_) {
                if (hasProblem) {
                  setState(() {
                    _problem = null;
                    _unregistered = false;
                  });
                }
              },
              decoration: InputDecoration(
                labelText: 'البريد الإلكتروني',
                enabledBorder: hasProblem
                    ? OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: const BorderSide(color: Color(0xFFE11D48)),
                      )
                    : null,
              ),
              validator: widget.validateEmail,
            ),
            if (_unregistered) ...[
              _errorLine(
                'لا يوجد حساب بهذا البريد. راجع كتابته، أو أنشئ حسابًا جديدًا.',
              ),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton(
                  style: TextButton.styleFrom(
                    minimumSize: const Size(44, 44),
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    foregroundColor: _orange,
                  ),
                  onPressed: () => _close(_ResetOutcome.register),
                  child: Text(
                    'إنشاء حساب جديد',
                    style: widget.text(
                      13,
                      color: _orange,
                      weight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
            ],
            if (_problem != null) _errorLine(_problem!),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _sending ? null : () => Navigator.pop(context),
          child: const Text('رجوع'),
        ),
        FilledButton(
          onPressed: _sending ? null : _submit,
          child: _sending
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : const Text('إرسال الرابط'),
        ),
      ],
    );
  }
}
