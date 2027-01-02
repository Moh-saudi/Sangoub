import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'lists.dart';
import 'scope.dart';
import 'swipe.dart';
import 'tokens.dart';

/// A map with a sheet over it that is pushed down to see more of the map, or
/// up to read more of the list. What is in the middle of the map stays in the
/// middle of the part that shows. [title] is in sight even with the sheet down.
class AppMapSheet extends StatefulWidget {
  const AppMapSheet({
    super.key,
    required this.map,
    required this.title,
    required this.children,
    this.full = false,
  });

  final Widget map;
  final String title;
  final List<Widget> children;

  /// Gives the whole page to the list, while the keyboard is open.
  final bool full;

  @override
  State<AppMapSheet> createState() => _AppMapSheetState();
}

class _AppMapSheetState extends State<AppMapSheet> {
  static const _half = 0.55;
  static const _most = 0.92;

  final _sheet = DraggableScrollableController();
  final _size = ValueNotifier(_half);

  @override
  void dispose() {
    _sheet.dispose();
    _size.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(AppMapSheet old) {
    super.didUpdateWidget(old);
    if (old.full == widget.full) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _sheet.isAttached) {
        _sheet.jumpTo(widget.full ? 1 : _half);
      }
    });
  }

  void _toggle(double least) {
    if (!_sheet.isAttached) return;
    final to = _sheet.size > (least + _half) / 2 ? least : _half;
    final time = context.motion();
    if (time == Duration.zero) {
      _sheet.jumpTo(to);
    } else {
      _sheet.animateTo(to, duration: time, curve: Curves.easeOutCubic);
    }
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final head = 30 + MediaQuery.textScalerOf(context).scale(28);
      final least = (head / box.maxHeight).clamp(0.1, _half - 0.1);
      return Stack(
        children: [
          ValueListenableBuilder(
            valueListenable: _size,
            builder: (_, size, map) => Positioned(
              top: 0,
              left: 0,
              right: 0,
              // Up to the sheet, and under its round corners. It stops
              // shrinking once the sheet is a list more than a map.
              height: box.maxHeight * (1 - math.min(size, 0.7)) + Corner.xl.y,
              child: map!,
            ),
            child: AppSwipeShield(child: widget.map),
          ),
          NotificationListener<DraggableScrollableNotification>(
            onNotification: (notice) {
              _size.value = notice.extent;
              return false;
            },
            child: DraggableScrollableSheet(
              controller: _sheet,
              initialChildSize: _half,
              minChildSize: least,
              maxChildSize: widget.full ? 1 : _most,
              snap: true,
              snapSizes: const [_half],
              builder: (context, scroll) => Material(
                key: const ValueKey('app-map-sheet'),
                color: Palette.canvas,
                clipBehavior: Clip.antiAlias,
                shape: const RoundedRectangleBorder(
                  borderRadius: BorderRadius.vertical(top: Corner.xl),
                  side: BorderSide(color: Palette.line),
                ),
                child: CustomScrollView(
                  controller: scroll,
                  slivers: [
                    PinnedHeaderSliver(child: _handle(context, least)),
                    SliverPadding(
                      padding: appListPadding(
                        context,
                      ).copyWith(top: 0, left: 0, right: 0),
                      sliver: SliverList.list(children: widget.children),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      );
    },
  );

  Widget _handle(BuildContext context, double least) => Semantics(
    button: true,
    hint: 'كبّر الخريطة أو القائمة',
    child: Material(
      color: Palette.canvas,
      child: InkWell(
        key: const ValueKey('app-map-sheet-handle'),
        onTap: () => _toggle(least),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(Gap.l, Gap.m, Gap.l, Gap.xs),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 44,
                  height: 5,
                  decoration: const BoxDecoration(
                    color: Palette.muted,
                    borderRadius: Corner.small,
                  ),
                ),
              ),
              const SizedBox(height: Gap.s),
              Text(
                widget.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: context.type.title(),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}
