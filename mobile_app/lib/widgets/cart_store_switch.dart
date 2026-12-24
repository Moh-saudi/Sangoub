import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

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
  if (currentStoreId != null &&
      !CartProvider.sameStore(currentStoreId, product.storeId)) {
    final currentStore = catalog.getStoreById(currentStoreId);
    final newStore = catalog.getStoreById(product.storeId);
    final shouldReplace = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('تغيير المتجر في السلة؟'),
        content: Text(
          'سلتك تحتوي أصنافًا من ${currentStore?.name ?? 'متجر آخر'}. '
          'هل تريد إفراغها وإضافة المنتج من ${newStore?.name ?? product.storeName}؟',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('إبقاء السلة'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('إفراغ واستبدال'),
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
