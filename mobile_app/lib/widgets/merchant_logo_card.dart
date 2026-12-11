import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/store_model.dart';
import 'app_image.dart';
import 'store_delivery_label.dart';

class MerchantLogoCard extends StatelessWidget {
  const MerchantLogoCard({super.key, required this.store, required this.onTap});

  final StoreModel store;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => StorefrontLogoTile(
    name: store.name,
    semanticsLabel: '${store.name}، ${store.statusLabel}',
    image: store.effectiveLogo,
    size: AppTheme.storeLogoSize,
    fallbackIcon: Icons.storefront_outlined,
    onTap: onTap,
  );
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
  });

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
                  borderRadius: radius,
                  child: ColoredBox(
                    color: AppColors.surface,
                    child: AppImage(
                      urlOrPath: image,
                      width: size,
                      height: size,
                      fit: BoxFit.contain,
                      fallbackIcon: fallbackIcon,
                    ),
                  ),
                ),
                const SizedBox(height: AppTheme.storeLogoLabelGap),
                Text(
                  name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: GoogleFonts.cairo(
                    color: AppColors.navy,
                    height: 1.3,
                    fontSize: AppTheme.catalogTitleSize,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The home-page store card, matching the web storefront's merchant card:
/// logo, store type, name, rating and open state on top; delivery time,
/// delivery price for the customer's area and a browse link below.
class StoreRailCard extends StatelessWidget {
  const StoreRailCard({super.key, required this.store, required this.onTap});

  final StoreModel store;
  final VoidCallback onTap;

  static const width = 264.0;
  static const _logo = 62.0;
  static const _pad = 11.0;

  /// The rail height for the current text scale.
  static double height(TextScaler scaler) {
    final meta = scaler.scale(AppTheme.catalogMetadataSize);
    final details = meta * 1.3 * 2 + scaler.scale(13) * 1.35 + 9;
    final top = details > _logo ? details : _logo;
    return (_pad * 2 + top + 16 + meta * 1.5).ceilToDouble() + 2;
  }

  @override
  Widget build(BuildContext context) {
    final delivery = watchStoreDeliveryLabel(context, store);
    final time = store.deliveryTime.replaceAll(' للأدوار', '').trim();
    final closed = !store.isOpen && !store.isBusy;
    final (Color statusInk, Color statusFill) = store.isOpen
        ? (const Color(0xFF047857), const Color(0xFFECFDF5))
        : store.isBusy
        ? (const Color(0xFFB45309), const Color(0xFFFFFBEB))
        : (const Color(0xFF475569), const Color(0xFFF1F5F9));
    final meta = GoogleFonts.cairo(
      fontSize: AppTheme.catalogMetadataSize,
      height: 1.3,
      fontWeight: FontWeight.w600,
      color: AppColors.accountMuted,
    );
    final radius = BorderRadius.circular(16);
    return Semantics(
      button: true,
      label: [
        store.name,
        store.statusLabel,
        if (time.isNotEmpty) time,
        ?delivery,
      ].join('، '),
      child: Material(
        color: AppColors.surface,
        borderRadius: radius,
        child: InkWell(
          onTap: onTap,
          borderRadius: radius,
          child: Ink(
            decoration: BoxDecoration(
              borderRadius: radius,
              border: Border.all(color: const Color(0xFFE5E7EB)),
            ),
            padding: const EdgeInsets.all(_pad),
            child: ExcludeSemantics(
              child: Column(
                children: [
                  Row(
                    children: [
                      Container(
                        width: _logo,
                        height: _logo,
                        padding: const EdgeInsets.all(3),
                        decoration: BoxDecoration(
                          color: AppColors.accountBackground,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: AppColors.accountDivider),
                        ),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(9),
                          child: Opacity(
                            opacity: closed ? .55 : 1,
                            child: AppImage(
                              urlOrPath: store.effectiveLogo,
                              fit: BoxFit.cover,
                              fallbackIcon: Icons.storefront_outlined,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (store.type.trim().isNotEmpty)
                              Text(
                                store.type,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: meta.copyWith(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            Text(
                              store.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                fontSize: 13,
                                height: 1.35,
                                fontWeight: FontWeight.w800,
                                color: AppColors.accountInk,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Row(
                              children: [
                                if (store.rating > 0) ...[
                                  const Icon(
                                    Icons.star_rounded,
                                    size: 14,
                                    color: Color(0xFFFBBF24),
                                  ),
                                  const SizedBox(width: 2),
                                  Text(
                                    store.rating.toStringAsFixed(
                                      store.rating % 1 == 0 ? 0 : 1,
                                    ),
                                    style: meta.copyWith(
                                      color: const Color(0xFF374151),
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                ],
                                Flexible(
                                  child: DecoratedBox(
                                    decoration: BoxDecoration(
                                      color: statusFill,
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 1,
                                      ),
                                      child: Text(
                                        store.statusLabel,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: meta.copyWith(
                                          color: statusInk,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const Spacer(),
                  const Divider(height: 1, color: AppColors.accountDivider),
                  const SizedBox(height: 7),
                  Row(
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            if (time.isNotEmpty) ...[
                              const Icon(
                                Icons.schedule_rounded,
                                size: 13,
                                color: AppColors.primary,
                              ),
                              const SizedBox(width: 3),
                              Flexible(
                                child: Text(
                                  time,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: meta,
                                ),
                              ),
                              const SizedBox(width: 8),
                            ],
                            if (delivery != null) ...[
                              const Icon(
                                Icons.delivery_dining_rounded,
                                size: 14,
                                color: AppColors.primary,
                              ),
                              const SizedBox(width: 3),
                              Flexible(
                                child: Text(
                                  delivery,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: meta,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        'تصفح المتجر',
                        style: meta.copyWith(
                          color: AppColors.primary,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const Icon(
                        Icons.chevron_left_rounded,
                        size: 15,
                        color: AppColors.primary,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
