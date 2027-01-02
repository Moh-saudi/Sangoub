import 'package:flutter/material.dart';

import 'scope.dart';
import 'tokens.dart';

/// One section of the app in the dock. [count] is what waits there.
typedef DockItem = ({IconData icon, String label, int count});

/// The sections of the app, under the thumb on every page, in the shape the
/// customer's pages have. [selected] is the section the open page belongs to.
class AppDock extends StatelessWidget {
  const AppDock({
    super.key,
    required this.items,
    required this.selected,
    required this.onSelect,
    required this.keyName,
  });

  final List<DockItem> items;
  final int selected;
  final ValueChanged<int> onSelect;

  /// Names the sections for tests: `keyName-0` is the first.
  final String keyName;

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    minimum: const EdgeInsets.fromLTRB(Gap.m, 0, Gap.m, Gap.s),
    child: Align(
      heightFactor: 1,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 512),
        margin: const EdgeInsets.only(top: Gap.s),
        decoration: const BoxDecoration(
          borderRadius: Corner.extra,
          boxShadow: [
            BoxShadow(
              color: Palette.line,
              blurRadius: 16,
              offset: Offset(0, 4),
            ),
          ],
        ),
        child: Material(
          color: Palette.surface,
          shape: const RoundedRectangleBorder(
            borderRadius: Corner.extra,
            side: BorderSide(color: Palette.line),
          ),
          child: Padding(
            padding: const EdgeInsets.all(Gap.xs),
            child: Row(
              children: [
                for (final (index, item) in items.indexed)
                  Expanded(child: _section(context, index, item)),
              ],
            ),
          ),
        ),
      ),
    ),
  );

  Widget _section(BuildContext context, int index, DockItem item) {
    final on = index == selected;
    final ink = on ? Palette.primaryText : Palette.muted;
    return Semantics(
      button: true,
      selected: on,
      child: InkWell(
        key: ValueKey('$keyName-$index'),
        borderRadius: Corner.large,
        onTap: () => onSelect(index),
        child: AnimatedContainer(
          duration: context.motion(160),
          constraints: const BoxConstraints(minHeight: Tall.main),
          padding: const EdgeInsets.symmetric(vertical: Gap.xs),
          decoration: BoxDecoration(
            color: on ? Palette.primarySoft : Palette.surface,
            borderRadius: Corner.large,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AppCount(
                item.count,
                child: Icon(item.icon, size: 22, color: ink),
              ),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  item.label,
                  maxLines: 1,
                  style: context.type.note(color: ink, strong: on),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A small red number on a corner of [child]; nothing for zero.
class AppCount extends StatelessWidget {
  const AppCount(this.count, {super.key, required this.child});
  final int count;
  final Widget child;

  @override
  Widget build(BuildContext context) => Badge(
    isLabelVisible: count > 0,
    backgroundColor: Palette.danger,
    // Off the drawing, so both can be read.
    offset: const Offset(10, -5),
    label: Text(
      count > 99 ? '99+' : '$count',
      style: context.type
          .note(color: Palette.surface, strong: true)
          .copyWith(height: 1.2),
    ),
    child: child,
  );
}
