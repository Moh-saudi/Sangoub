import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/customer_catalog_visibility.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';

ProductModel product({
  String name = 'قهوة',
  String category = 'مشروبات',
  String categoryId = '',
}) => ProductModel(
  id: 'isolated-product',
  storeId: 'isolated-store',
  storeName: '',
  name: name,
  description: '',
  price: 1,
  category: category,
  categoryId: categoryId,
);
void main() {
  test(
    'closed and busy stores stay visible; disabled pharmacy setting applies from admin',
    () {
      const policy = CustomerCatalogVisibility(disabledStoreTypes: ['PHARM']);
      for (final state in ['closed', 'busy', 'open']) {
        expect(
          policy.store(StoreModel(id: 'isolated', name: 'متجر', status: state)),
          true,
        );
        expect(
          policy.store(
            StoreModel(id: 'isolated', name: 'صيدلية', status: state),
          ),
          false,
        );
      }
    },
  );
  test('disabled categories match Arabic normalization and category codes', () {
    const policy = CustomerCatalogVisibility(
      disabledCategories: ['أغذية الحمية', 'CAT-DRINKS'],
    );
    expect(policy.product(product(category: 'اغذية الحمية')), false);
    expect(policy.product(product(categoryId: 'CAT-DRINKS')), false);
    expect(policy.product(product(category: 'مخبوزات')), true);
  });
  test(
    'empty config terms never hide the full catalog; medical fallback follows web',
    () {
      expect(
        const CustomerCatalogVisibility(
          disabledCategories: [''],
        ).product(product()),
        true,
      );
      const policy = CustomerCatalogVisibility(disabledStoreTypes: ['PHARM']);
      expect(policy.product(product(name: 'دواء', category: 'عام')), false);
      expect(policy.product(product()), true);
    },
  );
  test('category id survives Supabase mapping and store name enrichment', () {
    final mapped = ProductModel.fromMap({
      'id': 'isolated',
      'name': 'x',
      'category_id': 'CAT-DRINKS',
    });
    expect(mapped.categoryId, 'CAT-DRINKS');
    expect(mapped.withStoreName('متجر').categoryId, 'CAT-DRINKS');
  });
  test('archived stores and stores listed in archivedStoreIds are hidden from customers', () {
    const policy = CustomerCatalogVisibility(
      archivedStoreIds: ['store-archived-by-config'],
    );
    expect(
      policy.store(
        const StoreModel(id: 'store-archived-flag', name: 'متجر قديم', status: 'closed', archived: true),
      ),
      false,
    );
    expect(
      policy.store(
        const StoreModel(id: 'store-archived-by-config', name: 'متجر مخفي', status: 'closed'),
      ),
      false,
    );
    expect(
      policy.store(
        const StoreModel(id: 'store-active', name: 'متجر نشط', status: 'closed'),
      ),
      true,
    );
  });
  test('a store kept archived for old app versions shows in this one', () {
    const policy = CustomerCatalogVisibility(
      archivedStoreIds: ['big', 'gone'],
      newAppStoreIds: ['big'],
    );
    expect(policy.store(StoreModel(id: 'big', name: 'هايبر')), true);
    expect(policy.store(StoreModel(id: 'gone', name: 'متجر')), false);
    expect(
      policy.store(StoreModel(id: 'big', name: 'هايبر', archived: true)),
      false,
    );
  });
}
