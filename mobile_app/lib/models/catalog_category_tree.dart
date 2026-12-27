import 'product_model.dart';

/// One category under a path, with the number of products inside it and
/// inside all of its subcategories.
class CatalogCategory {
  const CatalogCategory(this.name, this.count);

  final String name;
  final int count;
}

class _Node {
  final Map<String, _Node> children = {};
  int count = 0;
}

/// The categories of a store as a tree: main categories, their
/// subcategories and so on, built from the category path of each product.
class CatalogCategoryTree {
  CatalogCategoryTree(Iterable<(List<String>, int)> paths) {
    for (final (path, count) in paths) {
      if (count <= 0) continue;
      var node = _root..count += count;
      for (final raw in path) {
        final name = raw.trim();
        if (name.isEmpty) break;
        node = node.children.putIfAbsent(name, _Node.new)..count += count;
      }
    }
  }

  factory CatalogCategoryTree.fromProducts(Iterable<ProductModel> products) =>
      CatalogCategoryTree(
        products.map((product) => (product.categoryTrail, 1)),
      );

  final _Node _root = _Node();

  /// Products in the whole store.
  int get total => _root.count;

  _Node? _find(List<String> path) {
    var node = _root;
    for (final name in path) {
      final next = node.children[name];
      if (next == null) return null;
      node = next;
    }
    return node;
  }

  /// Products inside [path] and its subcategories; 0 for an unknown path.
  int countOf(List<String> path) => _find(path)?.count ?? 0;

  /// The categories right under [path], the largest first.
  List<CatalogCategory> childrenOf(List<String> path) {
    final node = _find(path);
    if (node == null) return const [];
    final list =
        [
          for (final MapEntry(:key, :value) in node.children.entries)
            CatalogCategory(key, value.count),
        ]..sort((a, b) {
          final byCount = b.count.compareTo(a.count);
          return byCount != 0 ? byCount : a.name.compareTo(b.name);
        });
    return list;
  }

  /// The longest start of [path] that exists in the tree, so a selection
  /// stays valid when the catalog changes under it.
  List<String> validPrefix(List<String> path) {
    final valid = <String>[];
    var node = _root;
    for (final name in path) {
      final next = node.children[name];
      if (next == null) break;
      valid.add(name);
      node = next;
    }
    return valid;
  }

  /// Whether [product] is inside [path].
  static bool contains(ProductModel product, List<String> path) {
    final trail = product.categoryTrail;
    if (path.length > trail.length) return false;
    for (var i = 0; i < path.length; i++) {
      if (trail[i].trim() != path[i]) return false;
    }
    return true;
  }
}
