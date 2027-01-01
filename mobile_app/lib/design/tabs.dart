import 'package:flutter/material.dart';

import 'scope.dart';
import 'tokens.dart';

/// The pages that are swiped between, named above them. A count says how
/// many wait in each, and the open one is always in sight.
class AppTabs extends StatefulWidget {
  const AppTabs({
    super.key,
    required this.tabs,
    required this.selected,
    required this.onSelect,
  });

  final List<(String label, int? count)> tabs;
  final int selected;
  final ValueChanged<int> onSelect;

  @override
  State<AppTabs> createState() => _AppTabsState();
}

class _AppTabsState extends State<AppTabs> {
  late final _keys = [for (final _ in widget.tabs) GlobalKey()];

  @override
  void didUpdateWidget(AppTabs old) {
    super.didUpdateWidget(old);
    if (old.selected == widget.selected) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final tab = _keys[widget.selected].currentContext;
      if (!mounted || tab == null) return;
      Scrollable.ensureVisible(tab, alignment: 0.5, duration: context.motion());
    });
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    padding: const EdgeInsets.symmetric(horizontal: Gap.m),
    child: Row(
      children: [
        for (final (index, (label, count)) in widget.tabs.indexed)
          _tab(context, index, label, count),
      ],
    ),
  );

  Widget _tab(BuildContext context, int index, String label, int? count) {
    final on = index == widget.selected;
    return Semantics(
      key: _keys[index],
      selected: on,
      button: true,
      child: InkWell(
        key: ValueKey('app-tab-$index'),
        borderRadius: Corner.medium,
        onTap: () => widget.onSelect(index),
        child: Container(
          constraints: const BoxConstraints(minHeight: Tall.normal),
          padding: const EdgeInsets.symmetric(horizontal: Gap.xs),
          alignment: Alignment.center,
          child: AnimatedContainer(
            duration: context.motion(160),
            padding: const EdgeInsets.symmetric(
              horizontal: Gap.m,
              vertical: Gap.xs,
            ),
            decoration: BoxDecoration(
              color: on ? Palette.primarySoft : Palette.surface,
              borderRadius: Corner.small,
            ),
            child: Text(
              count == null || count == 0 ? label : '$label $count',
              style: context.type.note(
                color: on ? Palette.primaryText : Palette.body,
                strong: on,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
