import 'package:flutter/material.dart';

import 'scope.dart';
import 'tokens.dart';

enum ButtonLook { filled, outlined, quiet }

/// Every button of the app. [main] is the step the screen is there for.
class AppButton extends StatelessWidget {
  const AppButton(
    this.label, {
    super.key,
    required this.onPressed,
    this.color = Palette.primary,
    this.icon,
    this.main = false,
    this.busy = false,
  }) : look = ButtonLook.filled;

  const AppButton.outlined(
    this.label, {
    super.key,
    required this.onPressed,
    this.color = Palette.ink,
    this.icon,
    this.main = false,
    this.busy = false,
  }) : look = ButtonLook.outlined;

  const AppButton.quiet(
    this.label, {
    super.key,
    required this.onPressed,
    this.color = Palette.primaryText,
    this.icon,
    this.main = false,
    this.busy = false,
  }) : look = ButtonLook.quiet;

  final String label;
  final VoidCallback? onPressed;

  /// The fill of a filled button; the text of the others.
  final Color color;
  final IconData? icon;
  final bool main;

  /// Shows that the step is running, and takes no second press.
  final bool busy;
  final ButtonLook look;

  @override
  Widget build(BuildContext context) {
    final filled = look == ButtonLook.filled;
    final pressed = busy ? null : onPressed;
    final ink = onPressed == null
        ? Palette.muted
        : filled
        ? Palette.surface
        : color;
    final size = Size(Tall.normal, main ? Tall.main : Tall.normal);
    const shape = RoundedRectangleBorder(borderRadius: Corner.medium);
    const padding = EdgeInsets.symmetric(horizontal: Gap.m, vertical: Gap.s);
    final child = busy
        ? SizedBox.square(
            dimension: 22,
            child: CircularProgressIndicator(strokeWidth: 2.5, color: ink),
          )
        : Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (icon != null) ...[
                Icon(icon, size: 20, color: ink),
                const SizedBox(width: Gap.s),
              ],
              Flexible(
                child: Text(
                  label,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: context.type.button(color: ink),
                ),
              ),
            ],
          );
    return switch (look) {
      ButtonLook.filled => FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: color,
          disabledBackgroundColor: busy
              ? color.withValues(alpha: 0.7)
              : Palette.line,
          minimumSize: size,
          padding: padding,
          shape: shape,
        ),
        onPressed: pressed,
        child: child,
      ),
      ButtonLook.outlined => OutlinedButton(
        style: OutlinedButton.styleFrom(
          backgroundColor: Palette.surface,
          foregroundColor: color,
          side: const BorderSide(color: Palette.line),
          minimumSize: size,
          padding: padding,
          shape: shape,
        ),
        onPressed: pressed,
        child: child,
      ),
      ButtonLook.quiet => TextButton(
        style: TextButton.styleFrom(
          foregroundColor: color,
          minimumSize: size,
          padding: padding,
          shape: shape,
        ),
        onPressed: pressed,
        child: child,
      ),
    };
  }
}

/// Buttons beside each other, equally tall, the main one first. Choices are
/// never stacked.
class AppButtonRow extends StatelessWidget {
  const AppButtonRow({
    super.key,
    required this.first,
    this.second,
    this.firstShare = 1,
  });

  final Widget first;
  final Widget? second;

  /// How much wider the first is than the second.
  final double firstShare;

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(flex: (firstShare * 10).round(), child: first),
        if (second != null) ...[
          const SizedBox(width: Gap.s),
          Expanded(flex: 10, child: second!),
        ],
      ],
    ),
  );
}
