import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../core/constants/colors.dart';
import '../models/product_model.dart';
import '../providers/cart_provider.dart';
import '../providers/catalog_provider.dart';

Future<bool> addProductWithStoreSwitch(
  BuildContext context,
  ProductModel product, {
  int quantity = 1,
  Map<String, String>? options,
  String? notes,
}) async {
  final cart = context.read<CartProvider>();
  final catalog = context.read<CatalogProvider>();
  if (!product.isAvailable || !catalog.canOrderFromStore(product.storeId)) {
    return false;
  }
  final currentStoreId = cart.storeId;
  if (currentStoreId != null && !_sameStore(currentStoreId, product.storeId)) {
    final currentStore = catalog.getStoreById(currentStoreId);
    final newStore = catalog.getStoreById(product.storeId);
    final shouldReplace = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(
          'تغيير المتجر في السلة؟',
          style: GoogleFonts.cairo(
            fontWeight: FontWeight.w900,
            color: AppColors.navy,
          ),
        ),
        content: Text(
          'سلتك تحتوي أصنافًا من ${currentStore?.name ?? 'متجر آخر'}. '
          'هل تريد إفراغها وإضافة المنتج من ${newStore?.name ?? product.storeName}؟',
          style: GoogleFonts.cairo(fontSize: 13),
          textAlign: TextAlign.right,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: Text('إبقاء السلة', style: GoogleFonts.cairo()),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.primary),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: Text(
              'إفراغ واستبدال',
              style: GoogleFonts.cairo(color: Colors.white),
            ),
          ),
        ],
      ),
    );
    if (shouldReplace != true ||
        !context.mounted ||
        !catalog.canOrderFromStore(product.storeId)) {
      return false;
    }
    cart.clearCart();
  }

  return cart.addProduct(
    product,
    quantity: quantity,
    options: options,
    notes: notes,
  );
}

bool _sameStore(String first, String second) {
  if (first == second) return true;
  const sangoubMarketIds = {
    'a0000000-0000-0000-0000-000000000001',
    '54a6c2f6-6c29-4177-ac65-32fadddea83d',
  };
  return sangoubMarketIds.contains(first) && sangoubMarketIds.contains(second);
}
