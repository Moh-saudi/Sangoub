import 'package:flutter/material.dart';

import '../core/theme/app_theme.dart';
import 'tokens.dart';

/// Turns the unified design on for everything inside: text shows in its real
/// size and grows a little with the phone's own setting.
class DesignScope extends StatelessWidget {
  const DesignScope({super.key, required this.type, required this.child});

  final AppType type;
  final Widget child;

  /// Cards, buttons and icons keep their size, so text may not outgrow them
  /// on a phone set to large text.
  static const maxTextScale = 1.15;

  static AppType typeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<_TypeScope>()?.type ??
      AppType.shop;

  @override
  Widget build(BuildContext context) => MediaQuery(
    data: MediaQuery.of(context).copyWith(
      textScaler: AppTheme.systemTextScaler(
        context,
      ).clamp(minScaleFactor: 1, maxScaleFactor: maxTextScale),
    ),
    child: _TypeScope(
      type: type,
      child: Directionality(textDirection: TextDirection.rtl, child: child),
    ),
  );
}

class _TypeScope extends InheritedWidget {
  const _TypeScope({required this.type, required super.child});
  final AppType type;

  @override
  bool updateShouldNotify(_TypeScope old) => old.type != type;
}

extension DesignContext on BuildContext {
  /// The text roles of the part of the app this widget is in.
  AppType get type => DesignScope.typeOf(this);

  /// How long something takes to move; nothing moves for those who asked
  /// their phone for less motion.
  Duration motion([int milliseconds = 220]) =>
      MediaQuery.disableAnimationsOf(this)
      ? Duration.zero
      : Duration(milliseconds: milliseconds);
}
