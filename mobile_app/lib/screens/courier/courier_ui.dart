import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/constants/colors.dart';

/// Colours and small pieces shared by the courier screens. They follow the
/// web courier portal: navy header, Sangoub orange for the next action,
/// green for what is done.
class CourierColors {
  static const ink = Color(0xFF0F172A);
  static const body = Color(0xFF334155);
  static const muted = Color(0xFF64748B);
  static const line = Color(0xFFE2E8F0);
  static const canvas = Color(0xFFF5F6FA);
  static const green = Color(0xFF059669);
  static const greenSoft = Color(0xFFECFDF5);
  static const amber = Color(0xFFB45309);
  static const amberSoft = Color(0xFFFFFBEB);
  static const blue = Color(0xFF1D4ED8);
  static const blueSoft = Color(0xFFEFF6FF);
  static const red = Color(0xFFB91C1C);
  static const orange = AppColors.primary;
  static const orangeSoft = Color(0xFFFFF2EB);
  static const navy = AppColors.navy;
}

const courierSupportPhone = '+201029613338';

TextStyle courierText(
  double size, {
  FontWeight weight = FontWeight.w500,
  Color color = CourierColors.ink,
  double? height,
}) => GoogleFonts.cairo(
  fontSize: size,
  fontWeight: weight,
  color: color,
  height: height,
);

String courierMoney(num value) => '${value.toStringAsFixed(2)} ج.م';

/// 96 stays 96, 95.9 shows as 95.90: never rounds money away.
String courierAmount(num value) =>
    value == value.roundToDouble() ? value.toStringAsFixed(0) : value.toStringAsFixed(2);

String courierShortMoney(num value) => '${courierAmount(value)} ج.م';

String courierClock(DateTime time) {
  final hour = time.hour % 12 == 0 ? 12 : time.hour % 12;
  final minute = time.minute.toString().padLeft(2, '0');
  return '$hour:$minute ${time.hour < 12 ? 'ص' : 'م'}';
}

String courierDateTime(DateTime time) =>
    '${time.day}/${time.month}/${time.year} - ${courierClock(time)}';

String courierElapsed(DateTime? since) {
  if (since == null) return '';
  final minutes = DateTime.now().difference(since).inMinutes;
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return 'منذ $minutes د';
  return 'منذ ${minutes ~/ 60} س';
}

String courierPaymentName(String method) => switch (method) {
  'cash' => 'كاش عند التسليم',
  'card' || 'geidea' => 'بطاقة بنكية',
  'instapay' => 'إنستاباي',
  'vodafone_cash' || 'wallet' => 'محفظة إلكترونية',
  _ => method.isEmpty ? 'غير محدد' : method,
};

/// Opens directions in the phone's maps app.
Future<void> openCourierDirections({
  double? latitude,
  double? longitude,
  String address = '',
}) {
  final destination = latitude != null && longitude != null
      ? '$latitude,$longitude'
      : [address, 'مصر'].where((part) => part.trim().isNotEmpty).join('، ');
  return launchUrl(
    Uri.https('www.google.com', '/maps/dir/', {
      'api': '1',
      'destination': destination,
    }),
    mode: LaunchMode.externalApplication,
  );
}

Future<void> courierOpenWhatsApp(String internationalNumber, [String? text]) =>
    launchUrl(
      Uri.https('wa.me', '/${internationalNumber.replaceAll('+', '')}', {
        'text': ?text,
      }),
      mode: LaunchMode.externalApplication,
    );

/// A white rounded panel with an optional titled header.
class CourierPanel extends StatelessWidget {
  const CourierPanel({
    super.key,
    required this.child,
    this.title,
    this.icon,
    this.trailing,
    this.padding = const EdgeInsets.all(16),
    this.color = Colors.white,
    this.borderColor = CourierColors.line,
  });

  final Widget child;
  final String? title;
  final IconData? icon;
  final Widget? trailing;
  final EdgeInsets padding;
  final Color color;
  final Color borderColor;

  @override
  Widget build(BuildContext context) => Container(
    padding: padding,
    decoration: BoxDecoration(
      color: color,
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: borderColor),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (title != null) ...[
          Row(
            children: [
              if (icon != null) ...[
                Icon(icon, size: 18, color: CourierColors.orange),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: Text(
                  title!,
                  style: courierText(14, weight: FontWeight.w800),
                ),
              ),
              ?trailing,
            ],
          ),
          const Divider(height: 22, color: CourierColors.line),
        ],
        child,
      ],
    ),
  );
}

class CourierBadge extends StatelessWidget {
  const CourierBadge(this.label, {super.key, required this.color, required this.background});

  final String label;
  final Color color;
  final Color background;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    decoration: BoxDecoration(
      color: background,
      borderRadius: BorderRadius.circular(99),
    ),
    child: Text(label, style: courierText(12, weight: FontWeight.w800, color: color)),
  );
}

/// A centred message for empty lists and errors.
class CourierEmpty extends StatelessWidget {
  const CourierEmpty({
    super.key,
    required this.icon,
    required this.title,
    required this.text,
    this.action,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => CourierPanel(
    padding: const EdgeInsets.fromLTRB(20, 28, 20, 24),
    child: Column(
      children: [
        Container(
          width: 60,
          height: 60,
          decoration: BoxDecoration(
            color: CourierColors.orangeSoft,
            borderRadius: BorderRadius.circular(20),
          ),
          child: Icon(icon, color: CourierColors.orange, size: 30),
        ),
        const SizedBox(height: 14),
        Text(title, textAlign: TextAlign.center, style: courierText(16, weight: FontWeight.w800)),
        const SizedBox(height: 6),
        Text(
          text,
          textAlign: TextAlign.center,
          style: courierText(13, color: CourierColors.muted, height: 1.6),
        ),
        if (action != null && onAction != null) ...[
          const SizedBox(height: 14),
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: CourierColors.orange),
            onPressed: onAction,
            icon: const Icon(Icons.refresh_rounded, size: 18),
            label: Text(action!, style: courierText(13, weight: FontWeight.w800, color: Colors.white)),
          ),
        ],
      ],
    ),
  );
}

/// A label on the right and its value on the left, for money and details.
class CourierRow extends StatelessWidget {
  const CourierRow(this.label, this.value, {super.key, this.strong = false, this.valueColor});

  final String label;
  final String value;
  final bool strong;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: courierText(
            strong ? 15 : 13,
            weight: strong ? FontWeight.w800 : FontWeight.w500,
            color: strong ? CourierColors.ink : CourierColors.muted,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            value,
            textAlign: TextAlign.left,
            style: courierText(
              strong ? 15 : 13,
              weight: FontWeight.w800,
              color: valueColor ?? CourierColors.ink,
            ),
          ),
        ),
      ],
    ),
  );
}

ButtonStyle courierPrimaryButton([Color color = CourierColors.orange]) =>
    FilledButton.styleFrom(
      backgroundColor: color,
      foregroundColor: Colors.white,
      disabledBackgroundColor: color.withValues(alpha: 0.35),
      disabledForegroundColor: Colors.white,
      minimumSize: const Size.fromHeight(54),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      textStyle: GoogleFonts.cairo(fontSize: 15, fontWeight: FontWeight.w800),
    );

ButtonStyle courierSecondaryButton() => OutlinedButton.styleFrom(
  foregroundColor: CourierColors.ink,
  minimumSize: const Size.fromHeight(46),
  side: const BorderSide(color: CourierColors.line),
  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
  textStyle: GoogleFonts.cairo(fontSize: 13, fontWeight: FontWeight.w800),
);

enum CourierToastKind { success, error, info }

/// A short message that pops up over the screen and leaves by itself:
/// two seconds for good news, longer for a problem the courier must read.
/// Its lifetime is an animation, not a timer, so nothing is left pending.
void showCourierToast(
  OverlayState? overlay,
  String message, {
  CourierToastKind kind = CourierToastKind.success,
}) {
  if (overlay == null || !overlay.mounted || message.trim().isEmpty) return;
  late final OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => _CourierToast(
      message: message,
      kind: kind,
      onDone: () {
        if (entry.mounted) entry.remove();
      },
    ),
  );
  overlay.insert(entry);
}

/// The overlay to show a message on, taken before any await.
OverlayState? courierOverlay(BuildContext context) =>
    Overlay.maybeOf(context, rootOverlay: true);

class _CourierToast extends StatefulWidget {
  const _CourierToast({required this.message, required this.kind, required this.onDone});
  final String message;
  final CourierToastKind kind;
  final VoidCallback onDone;

  @override
  State<_CourierToast> createState() => _CourierToastState();
}

class _CourierToastState extends State<_CourierToast> with SingleTickerProviderStateMixin {
  late final AnimationController _life = AnimationController(
    vsync: this,
    duration: Duration(milliseconds: widget.kind == CourierToastKind.error ? 3500 : 2000),
  );

  @override
  void initState() {
    super.initState();
    _life.forward().whenComplete(widget.onDone);
  }

  @override
  void dispose() {
    _life.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final (icon, color, soft) = switch (widget.kind) {
      CourierToastKind.success => (Icons.check_circle_rounded, CourierColors.green, CourierColors.greenSoft),
      CourierToastKind.error => (Icons.error_rounded, CourierColors.red, const Color(0xFFFEF2F2)),
      CourierToastKind.info => (Icons.info_rounded, CourierColors.blue, CourierColors.blueSoft),
    };
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: _life,
        builder: (context, child) {
          final t = _life.value;
          final shown = t < 0.12 ? t / 0.12 : (t > 0.88 ? (1 - t) / 0.12 : 1.0);
          return Opacity(
            opacity: shown.clamp(0.0, 1.0),
            child: Transform.scale(scale: 0.92 + 0.08 * shown.clamp(0.0, 1.0), child: child),
          );
        },
        child: SafeArea(
          child: Align(
            alignment: const Alignment(0, -0.15),
            child: Directionality(
              textDirection: TextDirection.rtl,
              child: Material(
                color: Colors.transparent,
                child: Container(
                  margin: const EdgeInsets.symmetric(horizontal: 32),
                  padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
                  constraints: const BoxConstraints(maxWidth: 360),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(22),
                    border: Border.all(color: color.withValues(alpha: 0.25)),
                    boxShadow: [
                      BoxShadow(color: CourierColors.ink.withValues(alpha: 0.18), blurRadius: 32, offset: const Offset(0, 12)),
                    ],
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 52,
                        height: 52,
                        decoration: BoxDecoration(color: soft, shape: BoxShape.circle),
                        child: Icon(icon, color: color, size: 30),
                      ),
                      const SizedBox(height: 10),
                      Text(
                        widget.message,
                        textAlign: TextAlign.center,
                        style: courierText(14.5, weight: FontWeight.w800, height: 1.5),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
