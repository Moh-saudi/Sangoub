import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../providers/auth_provider.dart';

/// Shown when a merchant account signs in to the app. Stores have no mobile
/// app: their dashboard is on the website. The screen opens it in the
/// browser straight away, and stays as a way back if the browser is closed.
class MerchantAccountScreen extends StatefulWidget {
  const MerchantAccountScreen({super.key, this.opener});

  /// Opens a link outside the app. Tests pass their own.
  final Future<bool> Function(Uri url)? opener;

  static final dashboardUrl = Uri.parse('https://sangoub.el7lm.com/merchant');

  @override
  State<MerchantAccountScreen> createState() => _MerchantAccountScreenState();
}

class _MerchantAccountScreenState extends State<MerchantAccountScreen> {
  static const _ink = Color(0xFF111827);
  static const _muted = Color(0xFF6B7280);
  static const _orange = Color(0xFFFF5900);

  bool _signingOut = false;
  String? _problem;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _openDashboard();
    });
  }

  TextStyle _text(
    double size, {
    Color color = _ink,
    FontWeight weight = FontWeight.w700,
  }) => GoogleFonts.cairo(
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: 1.5,
  );

  Future<void> _openDashboard() async {
    setState(() => _problem = null);
    var opened = false;
    try {
      final url = MerchantAccountScreen.dashboardUrl;
      opened =
          await (widget.opener?.call(url) ??
              launchUrl(url, mode: LaunchMode.externalApplication));
    } catch (_) {
      opened = false;
    }
    if (!opened && mounted) {
      setState(
        () => _problem =
            'تعذر فتح المتصفح. افتح sangoub.el7lm.com/merchant بنفسك.',
      );
    }
  }

  Future<void> _signOut() async {
    setState(() => _signingOut = true);
    try {
      await context.read<AuthProvider>().signOut();
    } finally {
      if (mounted) setState(() => _signingOut = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AuthProvider>().currentUser;
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    width: 64,
                    height: 64,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(
                      color: Color(0xFFFFF1E8),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.storefront_rounded,
                      color: _orange,
                      size: 32,
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    'هذا حساب متجر',
                    textAlign: TextAlign.center,
                    style: _text(22, weight: FontWeight.w800),
                  ),
                  if (user != null && user.email.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      user.email,
                      textAlign: TextAlign.center,
                      textDirection: TextDirection.ltr,
                      style: _text(14, color: _muted, weight: FontWeight.w600),
                    ),
                  ],
                  const SizedBox(height: 14),
                  Text(
                    'حساب المتجر يعمل من المتصفح، وليس من التطبيق. فتحنا لك لوحة المتجر في المتصفح. إن لم تُفتح، اضغط الزر.',
                    textAlign: TextAlign.center,
                    style: _text(14, color: _muted, weight: FontWeight.w600),
                  ),
                  const SizedBox(height: 28),
                  SizedBox(
                    height: 52,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: _orange,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      onPressed: _openDashboard,
                      child: Text(
                        'فتح لوحة المتجر',
                        style: _text(
                          15,
                          color: Colors.white,
                          weight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
                  if (_problem != null) ...[
                    const SizedBox(height: 10),
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        _problem!,
                        textAlign: TextAlign.center,
                        style: _text(
                          12,
                          color: const Color(0xFFBE123C),
                          weight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  SizedBox(
                    height: 52,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(color: Color(0xFFE5E7EB)),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      onPressed: _signingOut ? null : _signOut,
                      child: _signingOut
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : Text(
                              'تسجيل الخروج والدخول بحساب عميل',
                              style: _text(14, weight: FontWeight.w700),
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
