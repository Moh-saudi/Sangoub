import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/shopping_list_matcher.dart';
import 'package:sangoub_customer_app/core/services/volt_draft_store.dart';
import 'package:sangoub_customer_app/models/product_model.dart';

ProductModel _product(String id, String name, {bool inStock = true}) =>
    ProductModel(
      id: id,
      storeId: 'store-1',
      storeName: 'ماركت',
      name: name,
      description: '',
      price: 10,
      category: 'supermarket',
      inStock: inStock,
    );

void main() {
  group('parse', () {
    test('reads counts in Arabic and Western digits and drops bullets', () {
      expect(ShoppingListMatcher.parse('٣ × مكرونة\n- 2x سكر، زيت'), const [
        ShoppingListLine('مكرونة', 3),
        ShoppingListLine('سكر', 2),
        ShoppingListLine('زيت', 1),
      ]);
    });

    test('keeps weights written after a bar as part of the name', () {
      expect(ShoppingListMatcher.parse('أرز | 2 كيلو'), const [
        ShoppingListLine('أرز | 2 كيلو', 1),
      ]);
    });

    test('format writes lines back as count × name', () {
      expect(
        ShoppingListMatcher.format(const [
          ShoppingListLine('سكر', 2),
          ShoppingListLine('شاي', 1),
        ]),
        '2 × سكر\n1 × شاي',
      );
    });
  });

  group('words', () {
    test('unifies spellings, removes the article and filler', () {
      expect(ShoppingListMatcher.words('عايز علبة المعكرونة'), ['مكرونه']);
      expect(ShoppingListMatcher.words('رز أبيض'), ['ارز', 'ابيض']);
    });
  });

  group('suggestions', () {
    final catalog = [
      _product('a', 'مكرونة ريجينا 400 جم'),
      _product('b', 'مكرونة الملكة', inStock: false),
      _product('c', 'سكر الأسرة'),
      _product('d', 'صلصة مكرونة'),
    ];

    test('ranks orderable products first and ignores unrelated ones', () {
      final found = ShoppingListMatcher.suggestions(
        'معكرونة',
        catalog,
        orderable: (product) => product.isAvailable,
      );
      expect(found.map((product) => product.id), ['a', 'd', 'b']);
    });

    test('keeps the chosen product first', () {
      final found = ShoppingListMatcher.suggestions(
        'مكرونة',
        catalog,
        orderable: (product) => product.isAvailable,
        selectedId: 'd',
      );
      expect(found.first.id, 'd');
    });

    test('returns nothing for a line with no significant words', () {
      expect(
        ShoppingListMatcher.suggestions(
          'لو سمحت',
          catalog,
          orderable: (_) => true,
        ),
        isEmpty,
      );
    });
  });

  group('VoltShoppingDraft', () {
    test('survives a JSON round trip', () {
      const draft = VoltShoppingDraft(
        text: '2 × سكر',
        reviewing: true,
        choices: {0: 'c'},
      );
      final restored = VoltShoppingDraft.fromJson(draft.toJson());
      expect(restored.text, draft.text);
      expect(restored.reviewing, isTrue);
      expect(restored.choices, {0: 'c'});
    });

    test('rejects malformed data', () {
      expect(VoltShoppingDraft.fromJson({'text': 3}).hasContent, isFalse);
      expect(VoltShoppingDraft.fromJson(null).hasContent, isFalse);
    });
  });
}
