import 'product_model.dart';

class CustomerProductFilter {
  static bool offer(ProductModel product, {required bool storeClosed}) =>
      !storeClosed &&
      product.offerIsActiveAt(DateTime.now()) &&
      (product.hasDiscount ||
          (product.badge?.contains('عرض') ?? false) ||
          (product.badge?.contains('خصم') ?? false) ||
          product.offerTitle.isNotEmpty);
  static bool fast(ProductModel product) =>
      ['فطور', 'سندوتشات', 'مشروبات'].contains(product.category);

  static List<ProductModel> related(
    ProductModel product,
    Iterable<ProductModel> catalog,
  ) {
    const limit = 8;
    final categoryId = product.categoryId.trim();
    final category = product.category.trim().toLowerCase();
    final sameStore = <ProductModel>[];
    final otherStores = <ProductModel>[];

    for (final item in catalog) {
      if (item.id == product.id || !item.isAvailable) continue;
      final itemCategoryId = item.categoryId.trim();
      final sameCategory = categoryId.isNotEmpty && itemCategoryId.isNotEmpty
          ? categoryId == itemCategoryId
          : category.isNotEmpty &&
                category != 'عام' &&
                category == item.category.trim().toLowerCase();
      if (!sameCategory) continue;
      if (item.storeId == product.storeId) {
        sameStore.add(item);
        if (sameStore.length == limit) return sameStore;
      } else if (otherStores.length < limit) {
        otherStores.add(item);
      }
    }

    return [...sameStore, ...otherStores.take(limit - sameStore.length)];
  }

  static int compareOfferPlacement(
    ProductModel a,
    ProductModel b, {
    bool forStore = false,
  }) {
    int rank(ProductModel product) {
      final placement = product.offerPlacement;
      final pinned =
          placement == 'both_top' ||
          placement == (forStore ? 'store_top' : 'global_top20');
      return pinned ? product.offerPriority ?? 21 : 22;
    }

    return rank(a).compareTo(rank(b));
  }

  static int compareOffers(
    ProductModel a,
    ProductModel b, {
    bool forStore = false,
  }) {
    final placement = compareOfferPlacement(a, b, forStore: forStore);
    if (placement != 0) return placement;
    double percentage(ProductModel p) => p.hasDiscount && p.originalPrice! > 0
        ? (p.originalPrice! - p.price) / p.originalPrice!
        : 0;
    final discount = percentage(b).compareTo(percentage(a));
    return discount != 0
        ? discount
        : ((b.originalPrice ?? b.price) - b.price).compareTo(
            (a.originalPrice ?? a.price) - a.price,
          );
  }

  static bool search(ProductModel product, String query, {String? storeName}) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return true;
    if ([
      product.name,
      product.description,
      product.category,
      product.categoryId,
      product.brand,
      if (product.offerIsActiveAt(DateTime.now())) ...[
        product.offerTitle,
        product.badge ?? '',
      ],
      storeName ?? product.storeName,
    ].any((value) => value.toLowerCase().contains(q))) {
      return true;
    }
    return ['عرض', 'عروض', 'تخفيض', 'خصم', 'وفر'].any(q.contains) &&
        offer(product, storeClosed: false);
  }
}
