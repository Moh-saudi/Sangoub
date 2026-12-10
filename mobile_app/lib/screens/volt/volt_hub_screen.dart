import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/constants/colors.dart';
import '../../core/services/sangoub_support.dart';
import 'volt_courier_screen.dart';
import 'volt_shopping_screen.dart';

const _ink = Color(0xFF0F172A);
const _inkRaised = Color(0xFF1E293B);
const _onInkMuted = Color(0xFFCBD5E1);

/// "سنجوب فولت": the customer picks a grouped shopping list or a courier
/// trip. Mirrors the welcome menu of the web `VoltAssistant`.
class VoltHubScreen extends StatelessWidget {
  const VoltHubScreen({super.key});

  static Future<void> open(BuildContext context) => Navigator.of(
    context,
  ).push(MaterialPageRoute<void>(builder: (_) => const VoltHubScreen()));

  void _go(BuildContext context, Widget screen) => Navigator.of(
    context,
  ).push(MaterialPageRoute<void>(builder: (_) => screen));

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: _ink,
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'سنجوب فولت',
                            style: GoogleFonts.cairo(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: Colors.white,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'إغلاق فولت',
                          onPressed: () => Navigator.of(context).maybePop(),
                          style: IconButton.styleFrom(
                            backgroundColor: Colors.white.withValues(alpha: .1),
                            foregroundColor: Colors.white,
                            minimumSize: const Size(44, 44),
                          ),
                          icon: const Icon(Icons.close_rounded),
                        ),
                      ],
                    ),
                    Expanded(
                      child: SingleChildScrollView(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 24),
                          child: Column(
                            children: [
                              Image.asset(
                                'assets/images/volt_scooter.webp',
                                width: 136,
                                height: 136,
                                fit: BoxFit.contain,
                                excludeFromSemantics: true,
                              ),
                              const SizedBox(height: 12),
                              Text(
                                'سنجوب يساعدك إزاي؟',
                                textAlign: TextAlign.center,
                                style: GoogleFonts.cairo(
                                  fontSize: 24,
                                  fontWeight: FontWeight.w900,
                                  color: Colors.white,
                                  height: 1.35,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'أرسل قائمة مشترياتك مرة واحدة، أو اطلب أقرب مندوب يوصّل غرضًا داخل منطقتك.',
                                textAlign: TextAlign.center,
                                style: GoogleFonts.cairo(
                                  fontSize: 13,
                                  color: _onInkMuted,
                                  height: 1.7,
                                ),
                              ),
                              const SizedBox(height: 24),
                              _Choice(
                                key: const ValueKey('volt-hub-shopping'),
                                icon: Icons.checklist_rtl_rounded,
                                title: 'طلب مجمّع',
                                body:
                                    'اكتب قائمتك أو صوّرها أو سجّلها بصوتك، واختر الأصناف من المتاجر.',
                                onTap: () =>
                                    _go(context, const VoltShoppingScreen()),
                              ),
                              const SizedBox(height: 12),
                              _Choice(
                                key: const ValueKey('volt-hub-courier'),
                                icon: Icons.delivery_dining_rounded,
                                title: 'اطلب مندوب سنجوب',
                                body:
                                    'حدد مكان الاستلام والتسليم، وأقرب مندوب يرسل لك السعر.',
                                emphasized: true,
                                onTap: () =>
                                    _go(context, const VoltCourierScreen()),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: () => openSangoubSupport(
                          'مرحبًا سنجوب، محتاج مساعدة في طلب.',
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          backgroundColor: Colors.white.withValues(alpha: .06),
                          side: BorderSide(
                            color: Colors.white.withValues(alpha: .16),
                          ),
                          minimumSize: const Size.fromHeight(52),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                          textStyle: GoogleFonts.cairo(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        icon: const Icon(
                          Icons.chat_rounded,
                          color: Color(0xFF25D366),
                          size: 20,
                        ),
                        label: const Text('كلّم سنجوب على واتساب'),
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
  }
}

class _Choice extends StatelessWidget {
  const _Choice({
    super.key,
    required this.icon,
    required this.title,
    required this.body,
    required this.onTap,
    this.emphasized = false,
  });

  final IconData icon;
  final String title;
  final String body;
  final VoidCallback onTap;
  final bool emphasized;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: emphasized ? AppColors.primary.withValues(alpha: .16) : _inkRaised,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: emphasized
              ? AppColors.primary.withValues(alpha: .6)
              : Colors.white.withValues(alpha: .12),
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: emphasized
                      ? AppColors.primary
                      : const Color(0xFFFFF0E7),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(
                  icon,
                  color: emphasized ? Colors.white : AppColors.primary,
                  size: 22,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: GoogleFonts.cairo(
                        fontSize: 15,
                        fontWeight: FontWeight.w900,
                        color: Colors.white,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      body,
                      style: GoogleFonts.cairo(
                        fontSize: 12,
                        color: _onInkMuted,
                        height: 1.6,
                      ),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_left_rounded, color: _onInkMuted),
            ],
          ),
        ),
      ),
    );
  }
}
