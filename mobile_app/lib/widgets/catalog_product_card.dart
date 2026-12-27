import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/product_model.dart';
import '../models/store_model.dart';
import '../providers/cart_provider.dart';
import '../providers/catalog_provider.dart';
import 'app_image.dart';
import 'cart_store_switch.dart';
import 'favorite_button.dart';

class CatalogProductCard extends StatelessWidget {
  const CatalogProductCard({
    super.key,
    required this.product,
    required this.onOpen,
    this.showMerchantLogo = true,
    this.showOfferBadge = false,
    this.imageFit = BoxFit.cover,
  });

  static SliverGridDelegate gridDelegate(BuildContext context) {
    final titleSize = MediaQuery.textScalerOf(
      context,
    ).scale(AppTheme.catalogTitleSize);
    final textGrowth = (titleSize / AppTheme.catalogTitleSize).clamp(
      1.0,
      double.infinity,
    );
    return SliverGridDelegateWithFixedCrossAxisCount(
      crossAxisCount: 2,
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: .83 / (1 + (textGrowth - 1) * .65),
    );
  }

  static final _priceFormat = NumberFormat('#,##0.##', 'en_US');
  static const _actionHeight = 40.0;

  final ProductModel product;
  final VoidCallback onOpen;
  final bool showMerchantLogo;
  final bool showOfferBadge;
  final BoxFit imageFit;

  @override
  Widget build(BuildContext context) {
    final cart = context.watch<CartProvider>();
    final store = context.watch<CatalogProvider>().getStoreById(
      product.storeId,
    );
    final canOrder = product.isAvailable && store?.isOpen == true;
    final discount = showOfferBadge && product.discountPercentage > 0;
    final badge = discount
        ? 'خصم ${product.discountPercentage}٪'
        : product.visibleBadge;
    final textScaler = MediaQuery.textScalerOf(context);
    final titleHeight = textScaler.scale(AppTheme.catalogTitleSize) * 2.5;
    void addProduct() {
      if (product.optionGroups.isNotEmpty) {
        onOpen();
      } else {
        addProductWithStoreSwitch(context, product);
      }
    }

    final matchingItems = cart.items.values
        .where((item) => item.productId == product.id)
        .toList();
    final quantity = matchingItems.fold<int>(
      0,
      (sum, item) => sum + item.quantity,
    );
    final cartItem = matchingItems.isEmpty ? null : matchingItems.first;

    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        onTap: onOpen,
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFFE5E7EB)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: LayoutBuilder(
                  builder: (context, imageBounds) => Stack(
                    children: [
                      Positioned.fill(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: AppImage(
                            urlOrPath: product.effectiveImageUrl,
                            width: imageBounds.maxWidth,
                            fit: imageFit,
                            fallbackIcon: Icons.lunch_dining_rounded,
                          ),
                        ),
                      ),
                      if (badge != null && badge.isNotEmpty)
                        PositionedDirectional(
                          top: 6,
                          end: 6,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: discount
                                  ? AppColors.primaryContainer
                                  : AppColors.primary,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              badge,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                color: discount ? AppColors.navy : Colors.white,
                                fontSize: discount
                                    ? AppTheme.catalogMetadataSize
                                    : 8,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ),
                      if (store != null && !store.isOpen)
                        PositionedDirectional(
                          top: 6,
                          start: 6,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xDD1F2937),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              store.statusLabel,
                              style: GoogleFonts.cairo(
                                color: Colors.white,
                                fontSize: 8,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ),
                      if (showMerchantLogo)
                        PositionedDirectional(
                          bottom: 8,
                          end: 8,
                          child: ProductMerchantLogo(store: store),
                        ),
                      PositionedDirectional(
                        bottom: 0,
                        start: 0,
                        child: FavoriteButton(
                          productId: product.id,
                          diameter: (imageBounds.maxWidth * .18).clamp(
                            22.0,
                            30.0,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 6),
              ConstrainedBox(
                constraints: BoxConstraints(
                  minHeight: titleHeight.ceilToDouble(),
                ),
                child: Text(
                  product.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.cairo(
                    fontSize: AppTheme.catalogTitleSize,
                    height: 1.25,
                    fontWeight: FontWeight.w700,
                    color: AppColors.navyDark,
                  ),
                ),
              ),
              const SizedBox(height: 2),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (product.hasDiscount)
                          Text(
                            '${_priceFormat.format(product.originalPrice)} ج.م',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.cairo(
                              fontSize: AppTheme.catalogMetadataSize,
                              decoration: TextDecoration.lineThrough,
                              color: AppColors.textSecondary,
                              height: 1.2,
                            ),
                          ),
                        ConstrainedBox(
                          constraints: const BoxConstraints(
                            minHeight: _actionHeight,
                          ),
                          child: Align(
                            alignment: AlignmentDirectional.centerStart,
                            child: Text(
                              '${_priceFormat.format(product.price)} ج.م',
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                fontSize: AppTheme.catalogPriceSize,
                                height: 1.25,
                                fontWeight: FontWeight.w800,
                                color: AppColors.primary,
                              ),
                            ),
                          ),
                        ),
                        if (product.listedPriceChoice case final choice?)
                          Text(
                            choice,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.cairo(
                              fontSize: AppTheme.catalogMetadataSize,
                              color: AppColors.textSecondary,
                              height: 1.2,
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (!canOrder)
                    _quantityButton(
                      icon: Icons.lock_outline_rounded,
                      label: store?.statusLabel ?? 'الطلب غير متاح',
                      filled: false,
                    )
                  else if (quantity > 0 && cartItem != null)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        _quantityButton(
                          icon: Icons.remove,
                          label: 'تقليل الكمية',
                          onPressed: () => cart.removeSingleItem(cartItem.id),
                          filled: false,
                          stepper: true,
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 3),
                          child: Text(
                            '$quantity',
                            style: GoogleFonts.cairo(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                        _quantityButton(
                          icon: Icons.add,
                          label: 'زيادة الكمية',
                          onPressed: addProduct,
                          filled: true,
                          stepper: true,
                        ),
                      ],
                    )
                  else
                    _quantityButton(
                      icon: Icons.add,
                      label: 'أضف إلى السلة',
                      onPressed: addProduct,
                      filled: false,
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _quantityButton({
    required IconData icon,
    required String label,
    VoidCallback? onPressed,
    required bool filled,
    bool stepper = false,
  }) {
    return Material(
      type: MaterialType.transparency,
      child: Tooltip(
        message: label,
        child: InkWell(
          onTap: onPressed,
          borderRadius: BorderRadius.circular(8),
          child: SizedBox(
            width: stepper ? 32 : 44,
            height: _actionHeight,
            child: Center(
              child: Ink(
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: filled
                      ? AppColors.primary
                      : AppColors.primaryContainer,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(
                  icon,
                  size: 15,
                  color: filled ? Colors.white : AppColors.primary,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class ProductMerchantLogo extends StatelessWidget {
  const ProductMerchantLogo({
    super.key,
    required this.store,
    this.diameter = 24,
  });

  final StoreModel? store;
  final double diameter;

  @override
  Widget build(BuildContext context) {
    final merchant = store;
    final logo = merchant?.logoUrl?.trim();
    if (merchant == null || logo == null || logo.isEmpty) {
      return const SizedBox.shrink();
    }
    return Tooltip(
      message: merchant.name,
      child: ClipOval(
        child: AppImage(
          urlOrPath: logo,
          width: diameter,
          height: diameter,
          fit: BoxFit.cover,
          fallbackIcon: Icons.storefront_outlined,
        ),
      ),
    );
  }
}
