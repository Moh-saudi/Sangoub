import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/catalog_category_tree.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/store_model.dart';

ProductModel product(String id, {String category = 'عام', List? path}) =>
    ProductModel.fromMap({
      'id': id,
      'store_id': 's1',
      'name': 'منتج $id',
      'price': 10,
      'category': category,
      'category_path': ?path,
    });

void main() {
  test('builds main categories and subcategories with counts', () {
    final products = [
      product('1', path: ['سناكس', 'شوكولاتة']),
      product('2', path: ['سناكس', 'شوكولاتة']),
      product('3', path: ['سناكس', 'بسكويت']),
      product('4', path: ['قهوة']),
      product('5', category: 'مكسرات'),
    ];
    final tree = CatalogCategoryTree.fromProducts(products);

    expect(tree.total, 5);
    expect(tree.childrenOf([]).map((c) => (c.name, c.count)), [
      ('سناكس', 3),
      ('قهوة', 1),
      ('مكسرات', 1),
    ]);
    expect(tree.childrenOf(['سناكس']).map((c) => c.name), [
      'شوكولاتة',
      'بسكويت',
    ]);
    expect(tree.childrenOf(['قهوة']), isEmpty);
    expect(tree.countOf(['سناكس', 'بسكويت']), 1);
    expect(tree.validPrefix(['سناكس', 'محذوف', 'x']), ['سناكس']);
  });

  test('a product is inside every start of its path', () {
    final item = product('1', path: ['سناكس', 'شوكولاتة', 'داكنة']);
    expect(CatalogCategoryTree.contains(item, []), isTrue);
    expect(CatalogCategoryTree.contains(item, ['سناكس']), isTrue);
    expect(CatalogCategoryTree.contains(item, ['سناكس', 'شوكولاتة']), isTrue);
    expect(CatalogCategoryTree.contains(item, ['سناكس', 'بسكويت']), isFalse);
    expect(
      CatalogCategoryTree.contains(product('2', category: 'قهوة'), ['قهوة']),
      isTrue,
    );
  });

  test('server tree rows are added up per level', () {
    final tree = CatalogCategoryTree([
      (['أطعمة', 'ألبان', 'جبن'], 4),
      (['أطعمة', 'ألبان'], 2),
      (['تنظيف'], 3),
    ]);
    expect(tree.total, 9);
    expect(tree.countOf(['أطعمة']), 6);
    expect(tree.countOf(['أطعمة', 'ألبان']), 6);
    expect(tree.childrenOf(['أطعمة', 'ألبان']).single.count, 4);
  });

  test('models read the category path and the on-demand flag', () {
    final item = product('1', path: [' سناكس ', '', 'شوكولاتة']);
    expect(item.categoryPath, ['سناكس', 'شوكولاتة']);
    expect(item.withStoreName('متجر').categoryPath, item.categoryPath);
    expect(product('2', category: 'قهوة').categoryTrail, ['قهوة']);
    expect(
      StoreModel.fromMap({
        'id': 's',
        'name': 'هايبر',
        'catalog_on_demand': true,
      }).catalogOnDemand,
      isTrue,
    );
    expect(StoreModel.fromMap({'id': 's', 'name': 'x'}).catalogOnDemand, false);
  });
}
