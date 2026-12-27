import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/constants/colors.dart';
import '../core/theme/app_theme.dart';
import '../models/order_model.dart';
import '../models/product_model.dart';
import 'app_image.dart';
import 'checkout_totals.dart';
import 'storefront_rail.dart';

/// "Order again": products from the customer's delivered orders, newest first,
/// that are still on sale. Hidden when there is nothing to show.
class CustomerReorderRail extends StatelessWidget {
  const CustomerReorderRail({
    super.key,
    required this.products,
    required this.onOpenProduct,
  });

  final List<ProductModel> products;
  final ValueChanged<ProductModel> onOpenProduct;

  static const maxItems = 10;

  /// Picks the products to show from [orders]. [lookup] resolves a product id
  /// in the live catalog, so removed or unavailable products are skipped.
  static List<ProductModel> pick(
    Iterable<OrderModel> orders,
    ProductModel? Function(String id) lookup,
  ) {
    final delivered =
        orders.where((order) => order.status == OrderStatus.delivered).toList()
          ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
    final seen = <String>{};
    final result = <ProductModel>[];
    for (final order in delivered) {
      for (final item in order.items) {
        if (item.productId.isEmpty || !seen.add(item.productId)) continue;
        final product = lookup(item.productId);
        if (product == null || !product.isAvailable) continue;
        result.add(product);
        if (result.length == maxItems) return result;
      }
    }
    return result;
  }

  @override
  Widget build(BuildContext context) {
    if (products.isEmpty) return const SizedBox.shrink();
    final scaler = MediaQuery.textScalerOf(context);
    const cardWidth = 120.0;
    final height =
        cardWidth + 8 + scaler.scale(AppTheme.catalogTitleSize) * 1.25 * 3 + 6;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: StorefrontRail(
        title: 'اطلب مرة أخرى',
        height: height,
        buildItems: (context, _) => ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          itemCount: products.length,
          separatorBuilder: (_, _) => const SizedBox(width: 10),
          itemBuilder: (context, index) {
            final product = products[index];
            final choice = product.listedPriceChoice;
            final price = choice == null
                ? formatCheckoutMoney(product.price)
                : '${formatCheckoutMoney(product.price)} · $choice';
            return SizedBox(
              width: cardWidth,
              child: InkWell(
                onTap: () => onOpenProduct(product),
                borderRadius: BorderRadius.circular(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Container(
                      height: cardWidth,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFFEEF0F3)),
                      ),
                      // The photo fills the tile and takes its rounded
                      // corners, instead of a small square inside a frame.
                      clipBehavior: Clip.antiAlias,
                      child: AppImage(
                        urlOrPath: product.effectiveImageUrl,
                        width: cardWidth,
                        height: cardWidth,
                        fit: BoxFit.cover,
                        fallbackIcon: Icons.shopping_bag_outlined,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      product.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.cairo(
                        fontSize: AppTheme.catalogTitleSize,
                        fontWeight: FontWeight.w600,
                        color: AppColors.navy,
                        height: 1.25,
                      ),
                    ),
                    Text(
                      price,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.cairo(
                        fontSize: AppTheme.catalogTitleSize,
                        fontWeight: FontWeight.w800,
                        color: AppColors.navy,
                        height: 1.25,
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
