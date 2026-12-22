import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/store_model.dart';
import 'app_image.dart';

class MerchantLogoCard extends StatelessWidget {
  const MerchantLogoCard({super.key, required this.store, required this.onTap});

  final StoreModel store;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final time = store.deliveryTime
        .replaceAll('دقيقة', 'د')
        .replaceAll('دقائق', 'د')
        .trim();
    final (detail, color) = store.isClosed
        ? ('مغلق الآن', AppColors.navyLight)
        : store.isBusy
        ? ('مشغول', const Color(0xFFB45309))
        : (time, AppColors.navyLight);
    return StorefrontLogoTile(
      name: store.name,
      semanticsLabel:
          '${store.name}، ${store.statusLabel}${time.isEmpty || !store.isOpen ? '' : '، التوصيل خلال $time'}',
      image: store.effectiveLogo,
      size: AppTheme.storeLogoSize,
      fallbackIcon: Icons.storefront_outlined,
      onTap: onTap,
      detail: detail.isEmpty ? null : detail,
      detailColor: color,
      detailIcon: store.isOpen ? Icons.schedule_rounded : null,
      dimmed: store.isClosed,
    );
  }

  /// Open stores first, then busy, then closed, keeping the given order
  /// within each group, as delivery apps list merchants.
  static List<StoreModel> byAvailability(List<StoreModel> stores) {
    int rank(StoreModel store) => store.isOpen
        ? 0
        : store.isBusy
        ? 1
        : 2;
    final indexed = stores.indexed.toList()
      ..sort((a, b) {
        final byRank = rank(a.$2).compareTo(rank(b.$2));
        return byRank != 0 ? byRank : a.$1.compareTo(b.$1);
      });
    return [for (final entry in indexed) entry.$2];
  }
}

class StorefrontLogoTile extends StatelessWidget {
  const StorefrontLogoTile({
    super.key,
    required this.name,
    required this.image,
    required this.size,
    required this.fallbackIcon,
    required this.onTap,
    this.semanticsLabel,
    this.selected,
    this.detail,
    this.detailColor = AppColors.navyLight,
    this.detailIcon,
    this.dimmed = false,
    this.circle = false,
  });

  /// Shows the image as a circle filling its frame, for category photos.
  final bool circle;

  /// One short line under the name, such as the delivery time.
  final String? detail;
  final Color detailColor;
  final IconData? detailIcon;

  /// Greys the logo, for a closed store.
  final bool dimmed;

  final String name;
  final String image;
  final double size;
  final IconData fallbackIcon;
  final VoidCallback onTap;
  final String? semanticsLabel;
  final bool? selected;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppTheme.storeLogoRadius);
    return Semantics(
      label: semanticsLabel ?? name,
      button: true,
      selected: selected,
      child: Material(
        color: selected == true
            ? AppColors.primaryContainer
            : Colors.transparent,
        borderRadius: radius,
        child: InkWell(
          onTap: onTap,
          borderRadius: radius,
          child: ExcludeSemantics(
            child: Column(
              children: [
                ClipRRect(
                  borderRadius: circle
                      ? BorderRadius.circular(size / 2)
                      : radius,
                  child: ColoredBox(
                    color: AppColors.surface,
                    child: Opacity(
                      opacity: dimmed ? .45 : 1,
                      child: ColorFiltered(
                        colorFilter: dimmed
                            ? const ColorFilter.matrix([
                                .33, .59, .11, 0, 0, //
                                .33, .59, .11, 0, 0, //
                                .33, .59, .11, 0, 0, //
                                0, 0, 0, 1, 0,
                              ])
                            : const ColorFilter.mode(
                                Colors.transparent,
                                BlendMode.dst,
                              ),
                        child: AppImage(
                          urlOrPath: image,
                          width: size,
                          height: size,
                          fit: circle ? BoxFit.cover : BoxFit.contain,
                          fallbackIcon: fallbackIcon,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: AppTheme.storeLogoLabelGap),
                Text(
                  name,
                  maxLines: detail == null ? 2 : 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: GoogleFonts.cairo(
                    color: AppColors.navy,
                    height: 1.3,
                    fontSize: AppTheme.catalogTitleSize,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (detail != null)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (detailIcon != null) ...[
                        Icon(detailIcon, size: 12, color: detailColor),
                        const SizedBox(width: 3),
                      ],
                      Flexible(
                        child: Text(
                          detail!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.cairo(
                            color: detailColor,
                            height: 1.3,
                            fontSize: AppTheme.catalogMetadataSize,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
