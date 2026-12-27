import 'dart:async';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/theme/app_theme.dart';
import '../../models/product_model.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/favorites_provider.dart';
import '../../widgets/app_image.dart';
import '../../widgets/checkout_totals.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/favorite_button.dart';
import 'product_details_screen.dart';
import '../../widgets/customer_skeleton.dart';

class FavoritesScreen extends StatelessWidget {
  const FavoritesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final favorites = context.watch<FavoritesProvider>();
    final catalog = context.watch<CatalogProvider>();
    // Favourites from large stores are not in the catalog loaded at start.
    if (!catalog.isLoading) {
      unawaited(catalog.ensureProducts(favorites.productIds));
    }
    final products = favorites.productIds
        .map(catalog.getProductById)
        .where((product) => product != null)
        .cast<ProductModel>()
        .toList();

    return CustomerPageFrame(
      title: 'المفضلة',
      child:
          products.isEmpty &&
              (!favorites.isLoaded ||
                  (favorites.productIds.isNotEmpty && catalog.isLoading))
          ? const CustomerSkeleton(
              layout: CustomerSkeletonLayout.products,
              label: 'جارٍ تحميل المفضلة…',
            )
          : products.isEmpty &&
                favorites.productIds.isNotEmpty &&
                catalog.errorMessage != null
          ? Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('تعذّر تحميل المفضلة'),
                  TextButton(
                    onPressed: catalog.refresh,
                    child: const Text('إعادة المحاولة'),
                  ),
                ],
              ),
            )
          : products.isEmpty
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.favorite_border_rounded,
                      size: 36,
                      color: AppColors.textMuted,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      favorites.productIds.isEmpty
                          ? 'لم تحفظ منتجات في المفضلة بعد'
                          : 'الأصناف المحفوظة غير متاحة حاليًا',
                      textAlign: TextAlign.center,
                      style: GoogleFonts.cairo(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: AppColors.navy,
                      ),
                    ),
                  ],
                ),
              ),
            )
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: products.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final product = products[index];
                final store = catalog.getStoreById(product.storeId);
                return Material(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: () => showProductDetailsModal(context, product),
                    child: Padding(
                      padding: const EdgeInsets.all(10),
                      child: Row(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(12),
                            child: AppImage(
                              urlOrPath: product.image,
                              width: 76,
                              height: 76,
                              fit: BoxFit.cover,
                              fallbackIcon: Icons.shopping_bag_outlined,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  product.name,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.cairo(
                                    fontSize: AppTheme.catalogTitleSize,
                                    height: 1.25,
                                    fontWeight: FontWeight.w800,
                                    color: AppColors.navy,
                                  ),
                                ),
                                Text(
                                  product.storeName,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.cairo(
                                    fontSize: AppTheme.catalogMetadataSize,
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                                Text(
                                  formatCheckoutMoney(product.price),
                                  style: GoogleFonts.cairo(
                                    fontSize: AppTheme.catalogPriceSize,
                                    fontWeight: FontWeight.w900,
                                    color: AppColors.primary,
                                  ),
                                ),
                                if (product.listedPriceChoice
                                    case final choice?)
                                  Text(
                                    choice,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: GoogleFonts.cairo(
                                      fontSize: AppTheme.catalogMetadataSize,
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                if (store != null && !store.isOpen)
                                  Text(
                                    store.statusLabel,
                                    style: GoogleFonts.cairo(
                                      fontSize: AppTheme.catalogMetadataSize,
                                      color: store.isBusy
                                          ? const Color(0xFF9A6700)
                                          : AppColors.textMuted,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          FavoriteButton(productId: product.id, diameter: 26),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
    );
  }
}
