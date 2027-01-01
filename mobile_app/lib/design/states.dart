import 'package:flutter/material.dart';

import 'buttons.dart';
import 'scope.dart';
import 'tokens.dart';

class AppLoading extends StatelessWidget {
  const AppLoading({super.key});

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.all(Gap.xl),
    child: Center(child: CircularProgressIndicator(color: Palette.primary)),
  );
}

/// Nothing to show, or it could not be read: what it means and what to do.
class AppNotice extends StatelessWidget {
  const AppNotice({
    super.key,
    required this.icon,
    required this.title,
    this.text,
    this.color = Palette.muted,
    this.action,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String? text;
  final Color color;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(Gap.xl),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 40, color: color),
        const SizedBox(height: Gap.m),
        Text(title, textAlign: TextAlign.center, style: context.type.title()),
        if (text != null)
          Text(
            text!,
            textAlign: TextAlign.center,
            style: context.type.body(color: Palette.muted),
          ),
        if (action != null) ...[
          const SizedBox(height: Gap.l),
          AppButton.outlined(action!, onPressed: onAction),
        ],
      ],
    ),
  );
}

/// A line that explains or warns inside a page.
class AppNote extends StatelessWidget {
  const AppNote(
    this.text, {
    super.key,
    this.color = Palette.body,
    this.fill = Palette.subtle,
    this.strong = false,
  });

  const AppNote.warning(this.text, {super.key, this.strong = true})
    : color = Palette.warning,
      fill = Palette.warningSoft;

  const AppNote.problem(this.text, {super.key, this.strong = false})
    : color = Palette.danger,
      fill = Palette.dangerSoft;

  final String text;
  final Color color;
  final Color fill;
  final bool strong;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: Gap.m, vertical: Gap.s),
    decoration: BoxDecoration(color: fill, borderRadius: Corner.medium),
    child: Text(
      text,
      style: context.type.body(color: color, strong: strong),
    ),
  );
}
