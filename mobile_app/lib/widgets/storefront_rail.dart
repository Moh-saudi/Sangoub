import 'dart:ui' show PointerDeviceKind;

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';

/// The one section header used on the storefront: the title on the start
/// side and a small "view all" link on the end side, as in delivery apps.
/// Rails are swiped, so there are no arrow buttons.
class StorefrontSectionHeader extends StatelessWidget {
  const StorefrontSectionHeader({
    super.key,
    required this.title,
    this.onViewAll,
    this.leading,
  });

  final String title;
  final VoidCallback? onViewAll;
  final Widget? leading;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.fromSTEB(16, 4, 8, 4),
    child: Row(
      children: [
        if (leading != null) ...[leading!, const SizedBox(width: 6)],
        Expanded(
          child: Semantics(
            header: true,
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.cairo(
                fontSize: 17,
                fontWeight: FontWeight.w800,
                color: AppColors.navy,
                height: 1.3,
              ),
            ),
          ),
        ),
        if (onViewAll != null)
          TextButton(
            onPressed: onViewAll,
            style: TextButton.styleFrom(
              foregroundColor: AppColors.primary,
              minimumSize: const Size(48, 40),
              padding: const EdgeInsets.symmetric(horizontal: 8),
              textStyle: GoogleFonts.cairo(
                fontSize: 13,
                fontWeight: FontWeight.w800,
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('عرض الكل'),
                const SizedBox(width: 2),
                Icon(
                  Directionality.of(context) == TextDirection.rtl
                      ? Icons.chevron_left_rounded
                      : Icons.chevron_right_rounded,
                  size: 18,
                ),
              ],
            ),
          ),
      ],
    ),
  );
}

class StorefrontRail extends StatelessWidget {
  const StorefrontRail({
    super.key,
    required this.title,
    required this.height,
    required this.buildItems,
    this.onViewAll,
  });

  final String title;
  final double height;
  final Widget Function(BuildContext context, ScrollController? controller)
  buildItems;
  final VoidCallback? onViewAll;

  @override
  Widget build(BuildContext context) {
    final behavior = ScrollConfiguration.of(context);
    return Column(
      children: [
        StorefrontSectionHeader(title: title, onViewAll: onViewAll),
        SizedBox(
          height: height,
          child: ScrollConfiguration(
            behavior: behavior.copyWith(
              dragDevices: {...behavior.dragDevices, PointerDeviceKind.mouse},
            ),
            child: buildItems(context, null),
          ),
        ),
      ],
    );
  }
}
