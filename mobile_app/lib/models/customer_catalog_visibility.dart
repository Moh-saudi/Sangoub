import 'product_model.dart';
import 'store_model.dart';

/// Same admin visibility rules as StoreContext; closed stores remain browsable.
class CustomerCatalogVisibility {
  const CustomerCatalogVisibility({
    this.disabledCategories = const [],
    this.disabledStoreTypes = const [],
    this.archivedStoreIds = const [],
    this.newAppStoreIds = const [],
  });
  final List<String> disabledCategories, disabledStoreTypes, archivedStoreIds;

  /// Stores kept in [archivedStoreIds] only so that app versions released
  /// before paged catalogs (which would show them empty) keep hiding them.
  /// This version can show them.
  final List<String> newAppStoreIds;
  String _normalize(String value) =>
      value.trim().toLowerCase().replaceAll(RegExp('[أإآ]'), 'ا');
  bool store(StoreModel store) {
    if (store.archived ||
        (archivedStoreIds.contains(store.id) &&
            !newAppStoreIds.contains(store.id))) {
      return false;
    }
    return !disabledStoreTypes.any(
      (type) =>
          type.toUpperCase() == 'PHARM' &&
          (store.type.toLowerCase().contains('صيدل') ||
              store.category.toLowerCase().contains('pharm') ||
              store.name.contains('صيدل')),
    );
  }
  bool product(ProductModel product) {
    final category = _normalize(product.category),
        id = _normalize(product.categoryId);
    if (disabledCategories.any((value) {
      final term = _normalize(value);
      return term.isNotEmpty &&
          ((category.isNotEmpty &&
                  (category.contains(term) || term.contains(category))) ||
              id.contains(term));
    })) {
      return false;
    }
    final pharmacyDisabled =
        disabledStoreTypes.any((value) => value.toUpperCase() == 'PHARM') ||
        disabledCategories.any(
          (value) => ['صيدل', 'pharm', 'ادوي'].any(_normalize(value).contains),
        );
    return !pharmacyDisabled ||
        !['صيدل', 'دواء', 'ادوي', 'علاج', 'طبي', 'pharm'].any(
          (term) =>
              category.contains(term) ||
              _normalize(product.name).contains(term),
        );
  }
}
