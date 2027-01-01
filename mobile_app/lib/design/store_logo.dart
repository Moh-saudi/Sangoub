import 'package:flutter/material.dart';

import '../widgets/app_image.dart';
import 'tokens.dart';

/// The store's own picture. A store without one shows a shop front.
class StoreLogo extends StatelessWidget {
  const StoreLogo({super.key, required this.url, this.size = 44}) : pin = false;

  /// On a map: round, with an orange ring that stands out from the streets.
  const StoreLogo.pin({super.key, required this.url, this.size = 48})
    : pin = true;

  final String? url;
  final double size;
  final bool pin;

  @override
  Widget build(BuildContext context) {
    final inner = pin ? size - 6 : size;
    final address = url?.trim() ?? '';
    final empty = ColoredBox(
      color: Palette.primarySoft,
      child: Center(
        child: Icon(
          Icons.storefront_rounded,
          size: inner * 0.56,
          color: Palette.primary,
        ),
      ),
    );
    final picture = SizedBox.square(
      dimension: inner,
      child: address.isEmpty
          ? empty
          : ColoredBox(
              color: Palette.surface,
              child: AppImage(
                urlOrPath: address,
                width: inner,
                height: inner,
                fallback: empty,
              ),
            ),
    );
    return Semantics(
      label: 'صورة المحل',
      image: true,
      child: pin
          ? Container(
              width: size,
              height: size,
              alignment: Alignment.center,
              decoration: const BoxDecoration(
                color: Palette.primary,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: Palette.shade, blurRadius: 6)],
              ),
              child: ClipOval(child: picture),
            )
          : DecoratedBox(
              position: DecorationPosition.foreground,
              decoration: BoxDecoration(
                border: Border.all(color: Palette.line),
                borderRadius: Corner.medium,
              ),
              child: ClipRRect(borderRadius: Corner.medium, child: picture),
            ),
    );
  }
}
