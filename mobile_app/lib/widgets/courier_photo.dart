import 'package:flutter/material.dart';

import 'app_image.dart';

/// The courier's own photo in a circle. The scooter icon takes its place
/// when the courier has no photo or it does not load.
class CourierPhoto extends StatelessWidget {
  const CourierPhoto({
    super.key,
    required this.url,
    required this.color,
    this.size = 44,
    this.icon = Icons.delivery_dining_rounded,
  }) : _pin = false;

  /// On a map: a coloured ring that stands out from the streets, and the icon
  /// on a filled circle when there is no photo.
  const CourierPhoto.pin({
    super.key,
    required this.url,
    required this.color,
    this.size = 44,
    this.icon = Icons.delivery_dining_rounded,
  }) : _pin = true;

  final String? url;
  final Color color;
  final double size;
  final IconData icon;
  final bool _pin;

  @override
  Widget build(BuildContext context) {
    final inner = _pin ? size - 6 : size;
    final placeholder = ColoredBox(
      color: _pin ? color : color.withValues(alpha: 0.12),
      child: Center(
        child: Icon(
          icon,
          size: inner * 0.6,
          color: _pin ? Colors.white : color,
        ),
      ),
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
    if (!_pin) return photo;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color,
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
