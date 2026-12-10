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
    return LayoutBuilder(
      builder: (context, bounds) {
        final availableWidth = bounds.maxWidth - 32;
        final cardWidth = offers.length == 1
            ? availableWidth.clamp(0.0, 340.0)
            : (availableWidth * .82).clamp(0.0, 270.0);
        final stackPrices =
            scaler.scale(AppTheme.catalogTitleSize) > 17 || cardWidth < 206;
        final height =
            (scaler.scale(AppTheme.catalogTitleSize) * 3.75 +
                    (stackPrices
                        ? scaler.scale(AppTheme.catalogMetadataSize) * 1.25
                        : 0) +
                    24)
                .clamp(72.0, double.infinity);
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
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final product = offers[index];
                return SizedBox(
                  width: cardWidth,
                  child: _OfferPreviewCard(
                    offer: product,
                    logo: ProductMerchantLogo(
                      store: catalog.getStoreById(product.storeId),
                      diameter: 20,
                    ),
                    stackPrices: stackPrices,
                    onTap: () => onOpenProduct(product),
                  ),
                );
              },
            ),
          ),
        );
      },
    );
  }
}

class _OfferPreviewCard extends StatelessWidget {
  const _OfferPreviewCard({
    required this.offer,
    required this.logo,
    required this.stackPrices,
    required this.onTap,
  });

  final ProductModel offer;
  final ProductMerchantLogo logo;
  final bool stackPrices;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final originalPrice = formatCheckoutMoney(offer.originalPrice!);
    final price = formatCheckoutMoney(offer.price);
    final current = Text(
      price,
      semanticsLabel: 'السعر الحالي $price',
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: GoogleFonts.cairo(
        fontSize: AppTheme.catalogTitleSize,
        fontWeight: FontWeight.w800,
        color: AppColors.navy,
        height: 1.25,
      ),
    );
    final previous = Text(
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
    );
    return Material(
      color: AppColors.primaryContainer,
      borderRadius: BorderRadius.circular(14),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Row(
            children: [
              Stack(
                children: [
                  AppImage(
                    urlOrPath: offer.effectiveImageUrl,
                    width: 56,
                    height: 56,
                    borderRadius: BorderRadius.circular(8),
                    fallbackIcon: Icons.local_offer_outlined,
                  ),
                  PositionedDirectional(bottom: 2, end: 2, child: logo),
                ],
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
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
                    const SizedBox(height: 4),
                    if (stackPrices) ...[
                      current,
                      previous,
                    ] else
                      Row(
                        children: [
                          Flexible(child: current),
                          const SizedBox(width: 8),
                          Flexible(child: previous),
                        ],
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
