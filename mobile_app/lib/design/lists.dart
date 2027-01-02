import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'icons.dart';
import 'scope.dart';
import 'tokens.dart';

/// Keeps a list readable on a tablet instead of stretching it.
EdgeInsets appListPadding(BuildContext context) {
  final spare = (MediaQuery.sizeOf(context).width - 640) / 2;
  final side = math.max(Gap.l, spare);
  return EdgeInsets.fromLTRB(side, Gap.l, side, Gap.xl);
}

/// A white card with a thin edge.
class AppCard extends StatelessWidget {
  const AppCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(Gap.l),
  });

  final Widget child;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Material(
    color: Palette.surface,
    clipBehavior: Clip.antiAlias,
    shape: const RoundedRectangleBorder(
      borderRadius: Corner.large,
      side: BorderSide(color: Palette.line),
    ),
    child: Padding(padding: padding, child: child),
  );
}

/// Rows that belong together, under their name.
class AppGroup extends StatelessWidget {
  const AppGroup({super.key, required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: Gap.l),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(Gap.xs, 0, Gap.xs, Gap.xs),
          child: Text(title, style: context.type.note(strong: true)),
        ),
        AppCard(
          padding: EdgeInsets.zero,
          child: Column(children: children),
        ),
      ],
    ),
  );
}

class AppRow extends StatelessWidget {
  const AppRow({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.onTap,
    this.iconColor = Palette.muted,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Color iconColor;
  final FutureOr<void> Function()? onTap;

  @override
  Widget build(BuildContext context) => ListTile(
    leading: Icon(icon, color: iconColor),
    title: Text(title, style: context.type.body()),
    subtitle: subtitle == null
        ? null
        : Text(subtitle!, style: context.type.note()),
    trailing: onTap == null
        ? null
        : const Icon(AppIcons.chevronRight, color: Palette.muted),
    onTap: onTap == null ? null : () => onTap!(),
  );
}

class AppSwitchRow extends StatelessWidget {
  const AppSwitchRow({
    super.key,
    required this.title,
    required this.value,
    required this.onChanged,
    this.icon,
    this.iconColor = Palette.muted,
    this.subtitle,
  });

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Color iconColor;
  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) => SwitchListTile(
    value: value,
    activeThumbColor: Palette.primary,
    onChanged: onChanged,
    secondary: icon == null ? null : Icon(icon, color: iconColor),
    title: Text(title, style: context.type.body()),
    subtitle: subtitle == null
        ? null
        : Text(subtitle!, style: context.type.note()),
  );
}
