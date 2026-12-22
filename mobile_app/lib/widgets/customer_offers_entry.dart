import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/product_model.dart';
import '../providers/catalog_provider.dart';
import 'app_image.dart';
import 'catalog_product_card.dart';
import 'checkout_totals.dart';
import 'storefront_rail.dart';

class CustomerOffersEntry extends StatelessWidget {
  const CustomerOffersEntry({
    super.key,
    required this.title,
    required this.offers,
    required this.onOpen,
    required this.onOpenProduct,
  });

  final String title;
  final List<ProductModel> offers;
  final VoidCallback onOpen;
  final ValueChanged<ProductModel> onOpenProduct;

  @override
  Widget build(BuildContext context) {
    if (offers.isEmpty) return const SizedBox.shrink();
    final scaler = MediaQuery.textScalerOf(context);
    final catalog = context.watch<CatalogProvider>();
    const cardWidth = 136.0;
    final textHeight =
        scaler.scale(AppTheme.catalogTitleSize) * 1.25 * 2 +
        scaler.scale(AppTheme.catalogTitleSize) * 1.25 +
        scaler.scale(AppTheme.catalogMetadataSize) * 1.25;
    final height = cardWidth + 12 + textHeight + 8;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: StorefrontRail(
        title: title,
        height: height,
        onViewAll: onOpen,
        buildItems: (context, controller) => ListView.separated(
          controller: controller,
          scrollDirection: Axis.horizontal,
          scrollCacheExtent: const ScrollCacheExtent.pixels(64),
          padding: const EdgeInsets.symmetric(horizontal: 16),
          itemCount: offers.length,
          separatorBuilder: (_, _) => const SizedBox(width: 10),
          itemBuilder: (context, index) {
            final product = offers[index];
            return SizedBox(
              width: cardWidth,
              child: _OfferPreviewCard(
                offer: product,
                closed: !catalog.canOrderFromStore(product.storeId),
                logo: ProductMerchantLogo(
                  store: catalog.getStoreById(product.storeId),
                  diameter: 22,
                ),
                onTap: () => onOpenProduct(product),
              ),
            );
          },
        ),
      ),
    );
  }
}

/// A vertical offer card as in delivery apps: a large product image with the
/// discount badge, then the name, the new price and the struck old price.
class _OfferPreviewCard extends StatelessWidget {
  const _OfferPreviewCard({
    required this.offer,
    required this.logo,
    required this.onTap,
    this.closed = false,
  });

  /// The store is closed: the offer is shown but cannot be ordered now.
  final bool closed;
  final ProductModel offer;
  final ProductMerchantLogo logo;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final originalPrice = formatCheckoutMoney(offer.originalPrice!);
    final price = formatCheckoutMoney(offer.price);
    final percent = offer.discountPercentage;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AspectRatio(
            aspectRatio: 1,
            child: Container(
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFEEF0F3)),
              ),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Padding(
                    padding: const EdgeInsets.all(10),
                    child: AppImage(
                      urlOrPath: offer.effectiveImageUrl,
                      width: 116,
                      fit: BoxFit.contain,
                      fallbackIcon: Icons.local_offer_outlined,
                    ),
                  ),
                  if (percent > 0)
                    PositionedDirectional(
                      top: 8,
                      start: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE11D48),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          '-$percent%',
                          textDirection: TextDirection.ltr,
                          semanticsLabel: 'خصم $percent بالمئة',
                          style: GoogleFonts.cairo(
                            fontSize: 11,
                            fontWeight: FontWeight.w900,
                            color: Colors.white,
                            height: 1.3,
                          ),
                        ),
                      ),
                    ),
                  PositionedDirectional(bottom: 6, end: 6, child: logo),
                  if (closed)
                    PositionedDirectional(
                      top: 8,
                      end: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xCC111827),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          'مغلق حالياً',
                          style: GoogleFonts.cairo(
                            fontSize: 10,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                            height: 1.4,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            offer.name,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.cairo(
              fontSize: AppTheme.catalogTitleSize,
              fontWeight: FontWeight.w600,
              color: AppColors.navy,
              height: 1.25,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            price,
            semanticsLabel: 'السعر الحالي $price',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.cairo(
              fontSize: AppTheme.catalogTitleSize,
              fontWeight: FontWeight.w800,
              color: const Color(0xFFE11D48),
              height: 1.25,
            ),
          ),
          Text(
            originalPrice,
            semanticsLabel: 'السعر السابق $originalPrice',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: GoogleFonts.cairo(
              fontSize: AppTheme.catalogMetadataSize,
              color: AppColors.navyLight,
              decoration: TextDecoration.lineThrough,
              height: 1.25,
            ),
          ),
        ],
      ),
    );
  }
}
