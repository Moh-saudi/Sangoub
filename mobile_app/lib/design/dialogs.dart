import 'package:flutter/material.dart';

import 'buttons.dart';
import 'icons.dart';
import 'scope.dart';
import 'tokens.dart';

/// Opens a dialog that keeps the text sizes of the screen it came from. One
/// that is not [dismissible] stays until it is answered.
Future<T?> showAppDialog<T>(
  BuildContext context, {
  required WidgetBuilder builder,
  bool dismissible = true,
}) {
  final type = context.type;
  return showDialog<T>(
    context: context,
    barrierDismissible: dismissible,
    barrierColor: Palette.shade,
    builder: (_) => DesignScope(
      type: type,
      child: Builder(builder: builder),
    ),
  );
}

/// The one shape of every dialog: a title, what it is about, and its two
/// choices beside each other.
class AppDialog extends StatelessWidget {
  const AppDialog({
    super.key,
    required this.title,
    required this.first,
    this.second,
    this.text,
    this.child,
  });

  final String title;
  final String? text;
  final Widget? child;
  final Widget first;
  final Widget? second;

  @override
  Widget build(BuildContext context) => Dialog(
    backgroundColor: Palette.surface,
    surfaceTintColor: Palette.surface,
    insetPadding: const EdgeInsets.all(Gap.l),
    shape: const RoundedRectangleBorder(borderRadius: Corner.extra),
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 400),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(Gap.l),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: context.type.title()),
            if (text != null) ...[
              const SizedBox(height: Gap.xs),
              Text(text!, style: context.type.body(color: Palette.body)),
            ],
            if (child != null) ...[const SizedBox(height: Gap.m), child!],
            const SizedBox(height: Gap.l),
            AppButtonRow(first: first, second: second),
          ],
        ),
      ),
    ),
  );
}

/// Asks one question and returns whether the answer was yes.
Future<bool> askApp(
  BuildContext context, {
  required String title,
  required String text,
  required String yes,
  String no = 'إلغاء',
  Color color = Palette.primary,
}) async =>
    await showAppDialog<bool>(
      context,
      builder: (context) => AppDialog(
        title: title,
        text: text,
        first: AppButton(
          yes,
          color: color,
          onPressed: () => Navigator.of(context).pop(true),
        ),
        second: AppButton.outlined(
          no,
          onPressed: () => Navigator.of(context).pop(false),
        ),
      ),
    ) ??
    false;

/// Opens a sheet from the bottom, above the keyboard.
Future<T?> showAppSheet<T>(
  BuildContext context, {
  required WidgetBuilder builder,
}) {
  final type = context.type;
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    barrierColor: Palette.shade,
    backgroundColor: Palette.surface,
    constraints: const BoxConstraints(maxWidth: 560),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Corner.xl),
    ),
    builder: (_) => DesignScope(
      type: type,
      child: Builder(builder: builder),
    ),
  );
}

/// The one shape of every sheet: its title with a close button, its content,
/// and its buttons beside each other at the end.
class AppSheet extends StatelessWidget {
  const AppSheet({
    super.key,
    required this.title,
    required this.child,
    required this.first,
    this.second,
    this.onClose,
  });

  final String title;
  final Widget child;
  final Widget first;
  final Widget? second;

  /// Null while the sheet must stay open.
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: EdgeInsets.fromLTRB(
      Gap.l,
      Gap.s,
      Gap.l,
      Gap.l + MediaQuery.viewInsetsOf(context).bottom,
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text(title, style: context.type.title())),
            AppIconButton(
              icon: AppIcons.x,
              tooltip: 'إغلاق',
              onPressed: onClose,
            ),
          ],
        ),
        const SizedBox(height: Gap.s),
        child,
        const SizedBox(height: Gap.l),
        AppButtonRow(first: first, second: second),
      ],
    ),
  );
}

/// A button that is only an icon, never smaller than a finger.
class AppIconButton extends StatelessWidget {
  const AppIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.color = Palette.ink,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final Color color;

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: tooltip,
    constraints: const BoxConstraints(
      minWidth: Tall.normal,
      minHeight: Tall.normal,
    ),
    onPressed: onPressed,
    color: color,
    icon: Icon(icon, size: 24),
  );
}

/// The look of every text field.
InputDecoration appField(
  BuildContext context, {
  required String label,
  IconData? icon,
  String? error,
}) {
  final type = context.type;
  return InputDecoration(
    labelText: label,
    labelStyle: type.body(color: Palette.muted),
    errorText: error,
    errorMaxLines: 3,
    errorStyle: type.note(color: Palette.danger),
    counterText: '',
    prefixIcon: icon == null
        ? null
        : Icon(icon, size: 20, color: Palette.muted),
    filled: true,
    fillColor: Palette.canvas,
    enabledBorder: const OutlineInputBorder(
      borderRadius: Corner.medium,
      borderSide: BorderSide(color: Palette.line),
    ),
    disabledBorder: const OutlineInputBorder(
      borderRadius: Corner.medium,
      borderSide: BorderSide(color: Palette.line),
    ),
    focusedBorder: const OutlineInputBorder(
      borderRadius: Corner.medium,
      borderSide: BorderSide(color: Palette.primary, width: 1.5),
    ),
    errorBorder: const OutlineInputBorder(
      borderRadius: Corner.medium,
      borderSide: BorderSide(color: Palette.danger),
    ),
    focusedErrorBorder: const OutlineInputBorder(
      borderRadius: Corner.medium,
      borderSide: BorderSide(color: Palette.danger, width: 1.5),
    ),
  );
}
