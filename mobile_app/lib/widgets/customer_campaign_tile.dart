import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import 'app_image.dart';

class CustomerCampaignTile extends StatelessWidget {
  const CustomerCampaignTile({super.key, required this.campaign});
  final Map<String, dynamic> campaign;
  static const double bannerAspectRatio = 2.0;

  static double heightFor(TextScaler scaler) =>
      120 + (scaler.scale(12) - 12).clamp(0, 24) * 6;

  /// Fixed 2:1 slider height for the rendered slot width, with a floor for
  /// large accessibility text scales so overlay text never overflows.
  static double sliderHeightFor(double availableWidth, TextScaler scaler) {
    final cardWidth = (availableWidth * .92 - 8).clamp(200.0, 520.0);
    final proportional = (cardWidth / bannerAspectRatio).clamp(120.0, 260.0);
    final minHeight = heightFor(scaler);
    return proportional < minHeight ? minHeight : proportional;
  }
  @override
  Widget build(BuildContext context) {
    final image = '${campaign['imageUrl'] ?? campaign['image'] ?? ''}';
    final title = '${campaign['title'] ?? ''}',
        subtitle = '${campaign['subtitle'] ?? campaign['desc'] ?? ''}';
    final tag = '${campaign['tag'] ?? ''}',
        button = '${campaign['btnText'] ?? ''}';
    final overlay =
        campaign['hideOverlay'] != true &&
        [title, subtitle, tag, button].any((value) => value.trim().isNotEmpty);
    Color hex(String value, Color fallback) {
      final text = value.replaceFirst('#', '');
      final rgb = text.length == 6 ? int.tryParse(text, radix: 16) : null;
      return rgb == null ? fallback : Color(0xFF000000 | rgb);
    }

    final badgeColor = hex(
      '${campaign['badgeColor'] ?? ''}',
      AppColors.primary,
    );
    final gradient = RegExp(r'#[0-9a-fA-F]{6}')
        .allMatches('${campaign['bgGradient'] ?? ''}')
        .map((match) => hex(match.group(0)!, const Color(0xFF131921)))
        .toList();
    TextStyle text(double size) => GoogleFonts.cairo(
      fontSize: size,
      height: 1.4,
      fontWeight: FontWeight.w900,
      color: Colors.white,
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: const Color(0xFF131921),
          gradient: gradient.length >= 2
              ? LinearGradient(colors: gradient)
              : null,
        ),
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (image.isNotEmpty)
              AppImage(
                key: const Key('campaign-image'),
                urlOrPath: image,
                fit: BoxFit.cover,
              ),
            if (overlay)
              Align(
                alignment: Alignment.centerRight,
                child: FractionallySizedBox(
                  widthFactor: .78,
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(14, 10, 28, 10),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.centerRight,
                        end: Alignment.centerLeft,
                        colors: [
                          Color(0xE60F172A),
                          Color(0x8C0F172A),
                          Color(0x1A000000),
                        ],
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        if (tag.isNotEmpty)
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 1,
                            ),
                            decoration: BoxDecoration(
                              color: badgeColor,
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Text(
                              tag,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: text(8),
                            ),
                          ),
                        if (tag.isNotEmpty) const SizedBox(height: 4),
                        if (title.isNotEmpty)
                          Text(
                            title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: text(11),
                          ),
                        if (subtitle.isNotEmpty)
                          Text(
                            subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: text(9).copyWith(
                              color: const Color(0xFFE5E7EB),
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        if (button.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.primary,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '$button ←',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: text(9),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
