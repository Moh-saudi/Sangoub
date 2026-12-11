import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/providers/catalog_provider.dart';

ProductModel _product(String id, String storeId, String category) =>
    ProductModel(
      id: id,
      storeId: storeId,
      storeName: '',
      name: id,
      description: '',
      price: 10,
      category: category,
    );

class _Catalog extends CatalogProvider {
  @override
  Future<void> refresh() async {}

  @override
  List<StoreModel> get stores => [
    StoreModel(
      id: 'mart',
      name: 'سنجوب إكسبريس',
      type: 'مخزن وسوبرماركت مركزي',
      category: 'supermarket',
      status: 'open',
    ),
    StoreModel(
      id: 'hyper',
      name: 'هايبروان',
      type: 'سوبرماركت ومستلزمات البيت',
      category: 'supermarket',
      status: 'open',
    ),
    StoreModel(
      id: 'pharma',
      name: 'صيدلية',
      type: 'صيدلية وعناية طبية',
      category: 'pharmacy',
      status: 'open',
    ),
  ];

  @override
  List<ProductModel> get products => [
    _product('milk', 'mart', 'الألبان والبيض'),
    _product('bread', 'hyper', 'المخبوزات والخبز'),
    _product('panadol', 'pharma', 'أدوية وصيدلية'),
  ];
}

List<String> _ids(CatalogProvider catalog) =>
    catalog.filteredProducts.map((product) => product.id).toList();

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('the market banner target shows every supermarket product', () {
    final catalog = _Catalog()..setCategory('سوبرماركت');
    expect(_ids(catalog), ['milk', 'bread']);
  });

  test('a real product category still filters by category', () {
    final catalog = _Catalog()..setCategory('المخبوزات والخبز');
    expect(_ids(catalog), ['bread']);
  });

  test('store category codes and pharmacy labels work too', () {
    expect(_ids(_Catalog()..setCategory('supermarket')), ['milk', 'bread']);
    expect(_ids(_Catalog()..setCategory('صيدلية')), ['panadol']);
  });

  test('no selection or the all label shows everything', () {
    expect(_ids(_Catalog()..setCategory(null)), hasLength(3));
    expect(_ids(_Catalog()..setCategory('الكل')), hasLength(3));
  });

  test('an unknown label matches nothing instead of everything', () {
    expect(_ids(_Catalog()..setCategory('غير موجود')), isEmpty);
  });
}
