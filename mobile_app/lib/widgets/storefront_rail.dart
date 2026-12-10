import 'dart:async';
import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';

class StorefrontRail extends StatefulWidget {
  const StorefrontRail({
    super.key,
    required this.title,
    required this.height,
    required this.buildItems,
    this.onViewAll,
  });

  final String title;
  final double height;
  final Widget Function(BuildContext context, ScrollController controller)
  buildItems;
  final VoidCallback? onViewAll;

  @override
  State<StorefrontRail> createState() => _StorefrontRailState();
}

class _StorefrontRailState extends State<StorefrontRail> {
  late final _controller = ScrollController()..addListener(_updateControls);
  final _movement = ValueNotifier<(bool, bool)>((false, false));

  @override
  void dispose() {
    _controller.dispose();
    _movement.dispose();
    super.dispose();
  }

  bool _updateControls([ScrollMetricsNotification? notification]) {
    if (_controller.hasClients && _controller.position.hasContentDimensions) {
      final position = _controller.position;
      _movement.value = (position.extentBefore > .5, position.extentAfter > .5);
    } else {
      _movement.value = (false, false);
    }
    return false;
  }

  void _scroll(bool forward) {
    if (!_controller.hasClients) return;
    final position = _controller.position;
    final step = position.viewportDimension * (forward ? .8 : -.8);
    final target = (position.pixels + step).clamp(
      position.minScrollExtent,
      position.maxScrollExtent,
    );
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.jumpTo(target);
    } else {
      unawaited(
        _controller.animateTo(
          target,
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOut,
        ),
      );
    }
  }

  Widget _arrow({
    required bool left,
    required bool enabled,
    required bool rtl,
  }) {
    return IconButton(
      tooltip: 'تمرير ${widget.title} ${left ? 'يسارًا' : 'يمينًا'}',
      onPressed: enabled ? () => _scroll(left == rtl) : null,
      style: IconButton.styleFrom(
        minimumSize: const Size.square(48),
        foregroundColor: AppColors.navy,
      ),
      icon: Icon(
        left ? Icons.chevron_left_rounded : Icons.chevron_right_rounded,
        size: 20,
        textDirection: TextDirection.ltr,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final behavior = ScrollConfiguration.of(context);
    final rtl = Directionality.of(context) == TextDirection.rtl;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: LayoutBuilder(
            builder: (context, bounds) => Row(
              children: [
                Expanded(
                  child: Text(
                    widget.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.cairo(
                      fontSize: AppTheme.catalogPriceSize,
                      fontWeight: FontWeight.w800,
                      color: AppColors.navy,
                    ),
                  ),
                ),
                ValueListenableBuilder<(bool, bool)>(
                  valueListenable: _movement,
                  builder: (context, movement, _) {
                    final (back, forward) = movement;
                    if (!back && !forward) return const SizedBox.shrink();
                    return Row(
                      textDirection: TextDirection.ltr,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        _arrow(
                          left: true,
                          enabled: rtl ? forward : back,
                          rtl: rtl,
                        ),
                        _arrow(
                          left: false,
                          enabled: rtl ? back : forward,
                          rtl: rtl,
                        ),
                      ],
                    );
                  },
                ),
                if (widget.onViewAll != null) ...[
                  const SizedBox(width: 8),
                  ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: bounds.maxWidth * .4),
                    child: TextButton(
                      onPressed: widget.onViewAll,
                      style: TextButton.styleFrom(
                        minimumSize: const Size(48, 34),
                        tapTargetSize: MaterialTapTargetSize.padded,
                        visualDensity: VisualDensity.standard,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 4,
                        ),
                        backgroundColor: AppColors.primaryContainer,
                        foregroundColor: AppColors.navy,
                        shape: const StadiumBorder(),
                        textStyle: GoogleFonts.cairo(
                          fontSize: AppTheme.catalogTitleSize,
                          height: 1.25,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      child: const Text(
                        'عرض الكل',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        SizedBox(
          height: widget.height,
          child: NotificationListener<ScrollMetricsNotification>(
            onNotification: _updateControls,
            child: ScrollConfiguration(
              behavior: behavior.copyWith(
                dragDevices: {...behavior.dragDevices, PointerDeviceKind.mouse},
              ),
              child: widget.buildItems(context, _controller),
            ),
          ),
        ),
      ],
    );
  }
}
