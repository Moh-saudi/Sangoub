import '../../models/product_model.dart';

/// One line of a customer's shopping list: `3 × مكرونة` or `أرز | 2 كيلو`.
class ShoppingListLine {
  const ShoppingListLine(this.name, this.quantity);

  final String name;
  final int quantity;

  /// The line as the customer reads it back, e.g. `2 × سكر`.
  String get label => quantity > 1 ? '$quantity × $name' : name;

  @override
  bool operator ==(Object other) =>
      other is ShoppingListLine &&
      other.name == name &&
      other.quantity == quantity;

  @override
  int get hashCode => Object.hash(name, quantity);
}

/// Grouped-order matching shared with the web `VoltShoppingList`: the same
/// parsing, spelling aliases and ranking, so a list finds the same products
/// on the web and in the app.
class ShoppingListMatcher {
  const ShoppingListMatcher._();

  static const _easternDigits = '٠١٢٣٤٥٦٧٨٩';
  static const _persianDigits = '۰۱۲۳۴۵۶۷۸۹';

  static const groceryAliases = <String, String>{
    'معكرونه': 'مكرونه',
    'مكرونا': 'مكرونه',
    'مكارونه': 'مكرونه',
    'شعريه': 'شعيريه',
    'شعيره': 'شعيريه',
    'اسباجتي': 'اسباجيتي',
    'سباجيتي': 'اسباجيتي',
    'اسبجتي': 'اسباجيتي',
    'رز': 'ارز',
    'rice': 'ارز',
    'pasta': 'مكرونه',
    'vermicelli': 'شعيريه',
    'spaghetti': 'اسباجيتي',
    'ساندوتش': 'سندوتش',
    'ساندويتش': 'سندوتش',
    'سندويتش': 'سندوتش',
    'ساندويش': 'سندوتش',
    'سندويش': 'سندوتش',
    'سندونتش': 'سندوتش',
    'ساندوتشات': 'سندوتش',
    'سندوتشات': 'سندوتش',
    'ساندويتشات': 'سندوتش',
    'سندويتشات': 'سندوتش',
    'sandwich': 'سندوتش',
    'فلافل': 'طعميه',
    'falafel': 'طعميه',
    'بتنجان': 'باذنجان',
    'بذنجان': 'باذنجان',
    'شاورمه': 'شاورما',
    'جبن': 'جبنه',
    'شيكولاته': 'شوكولاته',
    'شكولاته': 'شوكولاته',
    'فراخ': 'دجاج',
    'لحم': 'لحمه',
    'عيش': 'خبز',
    'حليب': 'لبن',
  };

  static const _fillerWords = {
    'علبه', 'كيس', 'كيلو', 'جرام', 'عبوه', 'عايز', 'عايزه', 'محتاج', //
    'محتاجه', 'ممكن', 'هات', 'عندكم', 'عندك', 'لو', 'سمحت',
  };

  /// Lower-cases, unifies alef/ta-marbuta/ya forms, drops diacritics and
  /// turns Arabic-Indic digits into ASCII ones.
  static String normalize(String text) {
    final buffer = StringBuffer();
    for (final rune in text.toLowerCase().trim().runes) {
      final char = String.fromCharCode(rune);
      if (rune >= 0x064B && rune <= 0x065F) continue;
      final eastern = _easternDigits.indexOf(char);
      final persian = _persianDigits.indexOf(char);
      if (eastern >= 0) {
        buffer.write(eastern);
      } else if (persian >= 0) {
        buffer.write(persian);
      } else if ('أإآ'.contains(char)) {
        buffer.write('ا');
      } else if (char == 'ة') {
        buffer.write('ه');
      } else if (char == 'ى') {
        buffer.write('ي');
      } else {
        buffer.write(char);
      }
    }
    return buffer.toString();
  }

  static final _word = RegExp(r'[a-zء-ي]+');
  static final _article = RegExp(r'^ال(?=.{2})');

  /// Significant words of a product or list line, with the article, units and
  /// request filler removed and common spellings unified.
  static List<String> words(String text) => _word
      .allMatches(normalize(text).replaceAll('ـ', ''))
      .map((match) => match.group(0)!.replaceFirst(_article, ''))
      .where((word) => !_fillerWords.contains(word))
      .map((word) => groceryAliases[word] ?? word)
      .toList();

  static final _countedLine = RegExp(r'^([\d٠-٩۰-۹]+)\s*[×xX]\s*(.+)$');

  static ShoppingListLine parseLine(String text) {
    final line = text.trim().replaceFirst(RegExp(r'^[-•*]\s*'), '');
    final match = _countedLine.firstMatch(line);
    if (match == null) return ShoppingListLine(line, 1);
    return ShoppingListLine(
      match.group(2)!.trim(),
      int.tryParse(normalize(match.group(1)!)) ?? 0,
    );
  }

  /// Splits a typed, dictated or photographed list into lines.
  static List<ShoppingListLine> parse(String text) => text
      .split(RegExp(r'[\n,،]+'))
      .map(parseLine)
      .where((line) => line.name.isNotEmpty)
      .toList();

  /// Products that match [name], best first. Orderable products rank above
  /// ones that cannot be added now; [selectedId] stays first when present.
  static List<ProductModel> suggestions(
    String name,
    Iterable<ProductModel> catalog, {
    required bool Function(ProductModel product) orderable,
    String? selectedId,
  }) {
    final wanted = words(name.split('|').first);
    if (wanted.isEmpty) return const [];
    ProductModel? selected;
    final scored = <({ProductModel product, int score})>[];
    for (final product in catalog) {
      if (product.archived) continue;
      if (product.id == selectedId) {
        selected = product;
        continue;
      }
      final label = words('${product.name} ${product.nameEn}').toSet();
      final count = wanted.where(label.contains).length;
      if (count == 0) continue;
      // The asked-for item has to lead the product name ("سكر الأسرة"), so a
      // list line "سكر" does not bring up "جهاز قياس سكر الدم".
      final head =
          words(product.name).take(2).contains(wanted.first) ||
          words(product.nameEn).take(2).contains(wanted.first);
      if (!head && (wanted.length < 2 || count != wanted.length)) continue;
      scored.add((
        product: product,
        score:
            (orderable(product) ? 100 : 0) +
            count +
            (count == wanted.length ? 10 : 0) +
            (head ? 5 : 0),
      ));
    }
    scored.sort((a, b) => b.score.compareTo(a.score));
    return [
      if (selected != null && orderable(selected)) selected,
      for (final match in scored) match.product,
    ];
  }

  /// Marks a line the customer chose to leave out of the cart.
  static const skipped = '-';

  /// Picks one product per line so the whole list comes from one store and
  /// pays one delivery fee.
  ///
  /// The store is the cart's ([lockedStoreId]), else the store of the
  /// customer's own choice, else the store that covers the most lines (the
  /// cheaper one on a tie). Each line takes the customer's choice when it is
  /// orderable there, else its best-ranked orderable match in that store.
  static ({String? storeId, Map<int, ProductModel> picks}) autoPick({
    required List<List<ProductModel>> candidates,
    required Map<int, String> choices,
    required bool Function(ProductModel product) orderable,
    required bool Function(String first, String second) sameStore,
    String? lockedStoreId,
  }) {
    ProductModel? chosen(int index) {
      final id = choices[index];
      if (id == null || id == skipped) return null;
      return candidates[index]
          .where((product) => product.id == id && orderable(product))
          .firstOrNull;
    }

    var storeId = lockedStoreId;
    if (storeId == null) {
      for (var index = 0; index < candidates.length; index++) {
        final product = chosen(index);
        if (product != null) {
          storeId = product.storeId;
          break;
        }
      }
    }
    if (storeId == null) {
      final coverage = <String, ({int lines, double price})>{};
      for (var index = 0; index < candidates.length; index++) {
        if (choices[index] == skipped) continue;
        final cheapest = <String, double>{};
        for (final product in candidates[index].where(orderable)) {
          final current = cheapest[product.storeId];
          if (current == null || product.price < current) {
            cheapest[product.storeId] = product.price;
          }
        }
        cheapest.forEach((store, price) {
          final seen = coverage[store];
          coverage[store] = (
            lines: (seen?.lines ?? 0) + 1,
            price: (seen?.price ?? 0) + price,
          );
        });
      }
      for (final entry in coverage.entries) {
        final best = storeId == null ? null : coverage[storeId];
        if (best == null ||
            entry.value.lines > best.lines ||
            (entry.value.lines == best.lines &&
                entry.value.price < best.price)) {
          storeId = entry.key;
        }
      }
    }

    final picks = <int, ProductModel>{};
    if (storeId == null) return (storeId: null, picks: picks);
    for (var index = 0; index < candidates.length; index++) {
      if (choices[index] == skipped) continue;
      final own = chosen(index);
      if (own != null && sameStore(own.storeId, storeId)) {
        picks[index] = own;
        continue;
      }
      final match = candidates[index]
          .where(
            (product) =>
                orderable(product) && sameStore(product.storeId, storeId!),
          )
          .firstOrNull;
      if (match != null) picks[index] = match;
    }
    return (storeId: storeId, picks: picks);
  }

  /// Rebuilds the list text, e.g. after the chosen lines went to the cart.
  static String format(Iterable<ShoppingListLine> lines) =>
      lines.map((line) => '${line.quantity} × ${line.name}').join('\n');
}
