import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../design/design.dart';

/// Words, links and small pieces shared by the courier screens. Their look
/// comes from `lib/design`.
const courierSupportPhone = '+201029613338';

String courierMoney(num value) => '${value.toStringAsFixed(2)} ج.م';

/// 96 stays 96, 95.9 shows as 95.90: never rounds money away.
String courierAmount(num value) => value == value.roundToDouble()
    ? value.toStringAsFixed(0)
    : value.toStringAsFixed(2);

String courierShortMoney(num value) => '${courierAmount(value)} ج.م';

/// An order's number that keeps its # in front inside an Arabic line.
String courierOrderNumber(String number) => '\u2066#$number\u2069';

String courierClock(DateTime time) {
  final hour = time.hour % 12 == 0 ? 12 : time.hour % 12;
  final minute = time.minute.toString().padLeft(2, '0');
  return '$hour:$minute ${time.hour < 12 ? 'ص' : 'م'}';
}

String courierDateTime(DateTime time) =>
    '${time.day}/${time.month}/${time.year}، ${courierClock(time)}';

String courierPaymentName(String method) => switch (method) {
  'cash' => 'نقدًا عند التسليم',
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

/// What a colour says about an order or a number.
enum Tone {
  calm(Palette.body, Palette.subtle),
  next(Palette.primaryText, Palette.primarySoft),
  good(Palette.success, Palette.successSoft),
  warn(Palette.warning, Palette.warningSoft),
  bad(Palette.danger, Palette.dangerSoft);

  const Tone(this.color, this.fill);
  final Color color;
  final Color fill;
}

/// A short state beside what it is about.
class CourierBadge extends StatelessWidget {
  const CourierBadge(this.label, {super.key, this.tone = Tone.calm, this.icon});

  final String label;
  final Tone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: Gap.s, vertical: 2),
    decoration: BoxDecoration(color: tone.fill, borderRadius: Corner.small),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (icon != null) ...[
          Icon(icon, size: 16, color: tone.color),
          const SizedBox(width: Gap.xs),
        ],
        Flexible(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: context.type.note(color: tone.color, strong: true),
          ),
        ),
      ],
    ),
  );
}

/// A card with its name inside, and something at the end of the name.
class CourierSection extends StatelessWidget {
  const CourierSection({
    super.key,
    required this.title,
    required this.child,
    this.trailing,
  });

  final String title;
  final Widget child;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => AppCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text(title, style: context.type.title())),
            ?trailing,
          ],
        ),
        const SizedBox(height: Gap.s),
        child,
      ],
    ),
  );
}

/// A label on the right and its value on the left, for money and details.
class CourierRow extends StatelessWidget {
  const CourierRow(
    this.label,
    this.value, {
    super.key,
    this.strong = false,
    this.valueColor = Palette.ink,
  });

  final String label;
  final String value;
  final bool strong;
  final Color valueColor;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: Gap.xs),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Flexible(
          child: Text(
            label,
            style: strong
                ? context.type.title()
                : context.type.body(color: Palette.muted),
          ),
        ),
        const SizedBox(width: Gap.m),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: strong
                ? context.type.title(color: valueColor)
                : context.type.body(color: valueColor, strong: true),
          ),
        ),
      ],
    ),
  );
}

/// A few numbers beside each other, each over what it counts.
class CourierNumbers extends StatelessWidget {
  const CourierNumbers(this.numbers, {super.key});

  final List<(String value, String label)> numbers;

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (index, (value, label)) in numbers.indexed) ...[
          if (index > 0) const VerticalDivider(width: 1, color: Palette.line),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: Gap.xs),
              child: Column(
                children: [
                  Text(
                    value,
                    textAlign: TextAlign.center,
                    style: context.type.page(),
                  ),
                  Text(
                    label,
                    textAlign: TextAlign.center,
                    style: context.type.note(),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    ),
  );
}

/// An icon and a line, such as what to collect from the customer.
class CourierLine extends StatelessWidget {
  const CourierLine({
    super.key,
    required this.icon,
    required this.text,
    required this.tone,
    this.value,
  });

  final IconData icon;
  final String text;
  final String? value;
  final Tone tone;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: Gap.m, vertical: Gap.s),
    decoration: BoxDecoration(color: tone.fill, borderRadius: Corner.medium),
    child: Row(
      children: [
        Icon(icon, size: 20, color: tone.color),
        const SizedBox(width: Gap.s),
        Expanded(
          child: Text(
            text,
            style: context.type.body(color: tone.color, strong: true),
          ),
        ),
        if (value != null) ...[
          const SizedBox(width: Gap.s),
          Text(value!, style: context.type.title(color: tone.color)),
        ],
      ],
    ),
  );
}
