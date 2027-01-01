import 'package:flutter/material.dart';

import 'app_image.dart';

/// The courier's own photo in a circle. The Sangoub courier takes its place
/// when he has no photo or it does not load.
class CourierPhoto extends StatelessWidget {
  const CourierPhoto({super.key, required this.url, this.size = 44})
    : ring = null;

  /// On a map: a coloured ring that stands out from the streets.
  const CourierPhoto.pin({
    super.key,
    required this.url,
    required Color color,
    this.size = 44,
  }) : ring = color;

  static const defaultAsset = 'assets/images/courier_default.webp';

  final String? url;
  final double size;

  /// The map pin's ring; null outside a map.
  final Color? ring;

  @override
  Widget build(BuildContext context) {
    final inner = ring == null ? size : size - 6;
    final placeholder = Image.asset(
      defaultAsset,
      width: inner,
      height: inner,
      fit: BoxFit.cover,
      excludeFromSemantics: true,
    );
    final address = url;
    final photo = SizedBox.square(
      dimension: inner,
      child: ClipOval(
        child: address == null || address.isEmpty
            ? placeholder
            : AppImage(
                urlOrPath: address,
                width: inner,
                height: inner,
                fallback: placeholder,
              ),
      ),
    );
    if (ring == null) return photo;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: ring,
        shape: BoxShape.circle,
        boxShadow: const [
          BoxShadow(
            color: Color(0x33000000),
            blurRadius: 6,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: photo,
    );
  }
}
