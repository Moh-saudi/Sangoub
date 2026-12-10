import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import '../core/constants/storefront_icon_svg.dart';

/// Uses the same Lucide geometry as the customer website.
class StorefrontIcon extends StatelessWidget {
  const StorefrontIcon(
    this.name, {
    super.key,
    this.size = 20,
    this.color = const Color(0xFF111827),
    this.strokeWidth = 2,
  });
  final String name;
  final double size;
  final Color color;
  final double strokeWidth;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SvgPicture.string(
      storefrontIconSvg[name]!.replaceFirst(
        'stroke-width="2"',
        'stroke-width="$strokeWidth"',
      ),
      width: size,
      height: size,
      colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
    ),
  );
}
