import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/shopping_list_matcher.dart';
import 'package:sangoub_customer_app/core/services/volt_draft_store.dart';
import 'package:sangoub_customer_app/core/services/volt_list_reader.dart';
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
      expect(ShoppingListMatcher.words('ساندوتش فول'), ['سندوتش', 'فول']);
      expect(ShoppingListMatcher.words('ساندويتش فلافل'), ['سندوتش', 'طعميه']);
    });

    test('matches common Egyptian food spelling variants', () {
      final menu = [
        _product('ful', 'سندوتش فول مدمس'),
        _product('taamiya', 'سندوتش طعمية'),
        _product('bread', 'خبز فينو طازج'),
        _product('milk', 'حليب كامل الدسم 1 لتر'),
        _product('shawarma', 'شاورما دجاج سوري'),
      ];
      List<String> ids(String line) => ShoppingListMatcher.suggestions(
        line,
        menu,
        orderable: (_) => true,
      ).map((product) => product.id).toList();

      expect(ids('ساندوتش فول'), contains('ful'));
      expect(ids('5 × ساندوتش فول'.split('×').last), contains('ful'));
      expect(ids('ساندويتش فلافل'), contains('taamiya'));
      expect(ids('عيش فينو'), ['bread']);
      expect(ids('لبن'), ['milk']);
      expect(ids('شاورمة فراخ'), ['shawarma']);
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

    test('the asked-for item has to lead the product name', () {
      final shelf = [
        _product('meter', 'جهاز قياس سكر الدم أكيوتشيك'),
        _product('strips', 'شرائط قياس السكر'),
        _product('sugar', 'سكر الأسرة 1 كيلو'),
        _product('rice', 'أرز مصري المطبخ درجة أولى'),
        _product('tissue', 'مناديل ورق تواليت فاين'),
      ];
      List<String> ids(String line) => ShoppingListMatcher.suggestions(
        line,
        shelf,
        orderable: (_) => true,
      ).map((product) => product.id).toList();

      expect(ids('سكر | 1 كيلو'), ['sugar']);
      expect(ids('رز المطبخ'), ['rice']);
      expect(ids('ورق تواليت'), ['tissue']);
      // Every word of a longer line still finds the product.
      expect(ids('قياس سكر'), containsAll(['meter', 'strips']));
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

  group('autoPick', () {
    ProductModel product(String id, String store, double price) => ProductModel(
      id: id,
      storeId: store,
      storeName: store,
      name: id,
      description: '',
      price: price,
      category: 'supermarket',
    );
    bool same(String a, String b) => a == b;

    final riceA = product('rice-a', 'a', 30);
    final riceB = product('rice-b', 'b', 25);
    final sugarA = product('sugar-a', 'a', 20);
    final oilB = product('oil-b', 'b', 60);
    final teaB = product('tea-b', 'b', 15);
    final candidates = [
      [riceB, riceA],
      [sugarA],
      [oilB],
      [teaB],
    ];

    test('chooses the store that covers the most lines', () {
      final plan = ShoppingListMatcher.autoPick(
        candidates: candidates,
        choices: const {},
        orderable: (_) => true,
        sameStore: same,
      );
      expect(plan.storeId, 'b');
      expect(plan.picks.keys, [0, 2, 3]);
      expect(plan.picks[0], riceB);
    });

    test('a tie goes to the cheaper store', () {
      final plan = ShoppingListMatcher.autoPick(
        candidates: [
          [riceA, riceB],
        ],
        choices: const {},
        orderable: (_) => true,
        sameStore: same,
      );
      expect(plan.storeId, 'b');
    });

    test('the cart store and the customer choice win', () {
      final locked = ShoppingListMatcher.autoPick(
        candidates: candidates,
        choices: const {},
        orderable: (_) => true,
        sameStore: same,
        lockedStoreId: 'a',
      );
      expect(locked.storeId, 'a');
      expect(locked.picks, {0: riceA, 1: sugarA});

      final chosen = ShoppingListMatcher.autoPick(
        candidates: candidates,
        choices: const {1: 'sugar-a'},
        orderable: (_) => true,
        sameStore: same,
      );
      expect(chosen.storeId, 'a');
    });

    test('skipped lines and unorderable products are left out', () {
      final plan = ShoppingListMatcher.autoPick(
        candidates: candidates,
        choices: const {0: ShoppingListMatcher.skipped},
        orderable: (item) => item != teaB,
        sameStore: same,
      );
      // One line each is left: a tie that the cheaper store takes.
      expect(plan.storeId, 'a');
      expect(plan.picks, {1: sugarA});
    });

    test('nothing orderable means no store', () {
      final plan = ShoppingListMatcher.autoPick(
        candidates: candidates,
        choices: const {},
        orderable: (_) => false,
        sameStore: same,
      );
      expect(plan.storeId, isNull);
      expect(plan.picks, isEmpty);
    });
  });

  test('spoken PCM gets a playable WAV header', () {
    final wav = VoltListReader.pcmToWav(
      Uint8List.fromList(List.filled(480, 0)),
      sampleRate: 24000,
    );
    expect(wav.length, 44 + 480);
    expect(String.fromCharCodes(wav.sublist(0, 4)), 'RIFF');
    expect(String.fromCharCodes(wav.sublist(8, 12)), 'WAVE');
    final header = ByteData.sublistView(wav);
    expect(header.getUint32(24, Endian.little), 24000);
    expect(header.getUint32(40, Endian.little), 480);
  });
}
