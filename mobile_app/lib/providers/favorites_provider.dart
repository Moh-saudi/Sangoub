import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

class FavoritesProvider extends ChangeNotifier {
  static const _storageKey = 'sangoub_wishlist_ids';
  final Set<String> _productIds = {};
  bool _isLoaded = false;

  FavoritesProvider() {
    unawaited(_load());
  }

  bool get isLoaded => _isLoaded;
  bool isFavorite(String productId) => _productIds.contains(productId);
  Set<String> get productIds => Set.unmodifiable(_productIds);

  Future<void> _load() async {
    try {
      final preferences = await SharedPreferences.getInstance();
      _productIds
        ..clear()
        ..addAll(preferences.getStringList(_storageKey) ?? const []);
    } catch (error) {
      debugPrint('Could not load customer favorites: $error');
    } finally {
      _isLoaded = true;
      notifyListeners();
    }
  }

  Future<void> toggle(String productId) async {
    if (productId.trim().isEmpty) return;
    if (!_productIds.add(productId)) _productIds.remove(productId);
    notifyListeners();
    try {
      final preferences = await SharedPreferences.getInstance();
      await preferences.setStringList(_storageKey, _productIds.toList());
    } catch (error) {
      debugPrint('Could not save customer favorites: $error');
    }
  }
}
