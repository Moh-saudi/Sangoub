import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../core/services/delivery_service_coverage.dart';
import '../core/services/supabase_service.dart';
import '../models/product_model.dart';
import '../models/store_model.dart';
import '../models/catalog_category_tree.dart';
import '../models/customer_catalog_visibility.dart';
import '../models/customer_product_filter.dart';
import 'package:flutter/foundation.dart';

class CatalogProvider extends ChangeNotifier with WidgetsBindingObserver {
  final SupabaseService _supabase = SupabaseService();

  List<StoreModel> _stores = [];
  List<ProductModel> _products = [];
  List<StoreModel> _visibleStores = const [];
  List<ProductModel> _visibleProducts = const [];
  Map<String, StoreModel> _storeById = const {};
  Map<String, ProductModel> _productById = const {};
  bool _storesLoaded = false;
  bool _productsLoaded = false;
  Future<void>? _refreshRequest;
  RealtimeChannel? _catalogChannel;
  Timer? _catalogRefresh;
  Timer? _offerBoundary;
  bool _disposed = false;
  bool _refreshQueued = false;
  String? _errorMessage;
  DeliveryServiceCoverage? _coverage;

  /// Delivery zones with their prices; null until loaded or when unavailable.
  DeliveryServiceCoverage? get deliveryCoverage => _coverage;
  String? _selectedCategory;
  String _searchQuery = '';
  CustomerCatalogVisibility _visibility = const CustomerCatalogVisibility();
  void configureVisibility({
    required List<String> categories,
    required List<String> storeTypes,
    List<String> archivedStoreIds = const [],
    List<String> newAppStoreIds = const [],
  }) {
    if (listEquals(categories, _visibility.disabledCategories) &&
        listEquals(storeTypes, _visibility.disabledStoreTypes) &&
        listEquals(archivedStoreIds, _visibility.archivedStoreIds) &&
        listEquals(newAppStoreIds, _visibility.newAppStoreIds)) {
      return;
    }
    _visibility = CustomerCatalogVisibility(
      disabledCategories: List.of(categories),
      disabledStoreTypes: List.of(storeTypes),
      archivedStoreIds: List.of(archivedStoreIds),
      newAppStoreIds: List.of(newAppStoreIds),
    );
    _updateVisibleCatalog();
    notifyListeners();
  }

  // The storefront lists open, busy and closed stores with their live status.
  List<StoreModel> get stores => _visibleStores;
  List<ProductModel> get products => List.of(_visibleProducts);

  void _updateVisibleCatalog() {
    final enabled = _stores.where(_visibility.store).toList();
    final first = enabled.indexWhere(
      (store) =>
          store.id == 'a0000000-0000-0000-0000-000000000001' ||
          store.name.contains('سنجوب'),
    );
    if (first > 0) enabled.insert(0, enabled.removeAt(first));
    final storeById = <String, StoreModel>{};
    for (final store in enabled) {
      storeById.putIfAbsent(store.id, () => store);
    }
    _visibleStores = List.unmodifiable(enabled);
    _storeById = storeById;

    final productById = <String, ProductModel>{};
    final available = <ProductModel>[];
    for (final product in _products) {
      if (!product.isAvailable || !_visibility.product(product)) continue;
      final store = storeById[product.storeId];
      if (product.storeId.isNotEmpty && store == null) continue;
      final visible = product.storeName.isEmpty && store != null
          ? product.withStoreName(store.name)
          : product;
      available.add(visible);
      productById.putIfAbsent(visible.id, () => visible);
    }
    _visibleProducts = List.unmodifiable(available);
    _productById = productById;
  }

  List<StoreModel> get allStores => stores;
  List<String> get categories {
    final values =
        products
            .map((product) => product.category.trim())
            .where((category) => category.isNotEmpty && category != 'عام')
            .toSet()
            .toList()
          ..sort();
    return List.unmodifiable(values);
  }

  bool get isLoading => !_storesLoaded || !_productsLoaded;
  String? get errorMessage => _errorMessage;
  String? get selectedCategory => _selectedCategory;
  String get searchQuery => _searchQuery;

  CatalogProvider() {
    WidgetsBinding.instance.addObserver(this);
    unawaited(_restoreSavedCatalog());
    unawaited(refresh());
  }

  /// The last catalog the server returned, kept on the device so the home
  /// screen shows stores and products at once on the next opening while
  /// the fresh copy loads.
  static const _savedCatalogKey = 'sangoub_catalog_rows_v1';
  bool _loadedFromServer = false;

  Future<void> _restoreSavedCatalog() async {
    try {
      final preferences = await SharedPreferences.getInstance();
      final saved = preferences.getString(_savedCatalogKey);
      if (saved == null || _disposed || _loadedFromServer) return;
      final decoded = jsonDecode(saved);
      if (decoded is! Map) return;
      final stores = decoded['stores'];
      final products = decoded['products'];
      if (stores is! List || products is! List || stores.isEmpty) return;
      if (_disposed || _loadedFromServer) return;
      _applyRows(stores, products);
      _storesLoaded = true;
      _productsLoaded = true;
      notifyListeners();
    } catch (error) {
      debugPrint('Saved catalog could not be read: $error');
    }
  }

  Future<void> _saveCatalog(
    List<dynamic> stores,
    List<dynamic> products,
  ) async {
    try {
      final preferences = await SharedPreferences.getInstance();
      await preferences.setString(
        _savedCatalogKey,
        jsonEncode({'stores': stores, 'products': products}),
      );
    } catch (error) {
      debugPrint('Catalog could not be saved on the device: $error');
    }
  }

  void _applyRows(List<dynamic> storeRows, List<dynamic> productRows) {
    _stores = storeRows
        .whereType<Map>()
        .map((row) => StoreModel.fromMap(Map<String, dynamic>.from(row)))
        .where(_isCustomerVisibleStore)
        .toList();
    _products = productRows
        .whereType<Map>()
        .map((row) => ProductModel.fromMap(Map<String, dynamic>.from(row)))
        .where(_isCustomerVisibleProduct)
        .toList();
    _updateVisibleCatalog();
    _scheduleOfferBoundary();
  }

  RealtimeChannel _subscribeToCatalog() {
    final channel = _supabase.client.channel('customer:catalog');
    for (final table in ['products', 'stores']) {
      channel.onPostgresChanges(
        event: PostgresChangeEvent.all,
        schema: 'public',
        table: table,
        callback: (_) => _invalidateCatalog(),
      );
    }
    return channel.subscribe((status, _) {
      if (status == RealtimeSubscribeStatus.subscribed) _invalidateCatalog();
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _invalidateCatalog();
  }

  void _invalidateCatalog() {
    if (_disposed || _catalogRefresh?.isActive == true) return;
    _catalogRefresh = Timer(const Duration(milliseconds: 200), () {
      if (_refreshRequest != null) {
        _refreshQueued = true;
      } else {
        unawaited(refresh());
      }
    });
  }

  Future<void> refresh() => _refreshRequest ??= Future<void>(() async {
    do {
      _refreshQueued = false;
      await _loadCatalog();
    } while (_refreshQueued && !_disposed);
  }).whenComplete(() => _refreshRequest = null);

  void _scheduleOfferBoundary() {
    _offerBoundary?.cancel();
    final now = DateTime.now();
    DateTime? next;
    for (final product in _visibleProducts) {
      for (final boundary in [product.offerStart, product.offerEnd]) {
        if (boundary != null &&
            boundary.isAfter(now) &&
            (next == null || boundary.isBefore(next))) {
          next = boundary;
        }
      }
    }
    if (next != null) {
      _offerBoundary = Timer(next.difference(now), () {
        _scheduleOfferBoundary();
        notifyListeners();
      });
    }
  }

  Future<void> _loadCatalog() async {
    if (_disposed) return;
    if (_errorMessage != null && _stores.isEmpty && _products.isEmpty) {
      _storesLoaded = false;
      _productsLoaded = false;
      notifyListeners();
    }
    // Zone prices only refine the store cards; the catalog never waits on them.
    unawaited(
      DeliveryServiceCoverage.load()
          .timeout(const Duration(seconds: 15))
          .then((coverage) {
            if (_disposed) return;
            _coverage = coverage;
            notifyListeners();
          })
          .catchError((Object _) {}),
    );
    try {
      _catalogChannel ??= _subscribeToCatalog();
      final results = await Future.wait([
        _supabase.client
            .from('stores')
            .select()
            .order('rating', ascending: false),
        _allProductRows(),
      ]).timeout(const Duration(seconds: 30));
      if (_disposed) return;

      _loadedFromServer = true;
      _storeTrees.clear();
      _missingProductIds.clear();
      _applyRows(results[0], results[1]);
      unawaited(_saveCatalog(results[0], results[1]));
      final openStoreIds = _stores
          .where((store) => store.isOpen)
          .map((store) => store.id)
          .toSet();
      debugPrint(
        'Supabase catalog loaded: ${_stores.length} stores '
        '(${openStoreIds.length} open), ${_products.length} products '
        '(${_products.where((product) => product.isAvailable).length} available, '
        '${_products.where((product) => product.isAvailable && (product.storeId.isEmpty || _stores.any((store) => store.id == product.storeId))).length} visible across all store states).',
      );
      _storesLoaded = true;
      _productsLoaded = true;
      _errorMessage = null;
    } catch (error) {
      _errorMessage = 'تعذر تحميل المتاجر والمنتجات من قاعدة البيانات.';
      debugPrint('Supabase catalog request failed: $error');
      _storesLoaded = true;
      _productsLoaded = true;
    } finally {
      if (!_disposed) notifyListeners();
    }
  }

  /// Supabase answers at most 1000 rows per request, so a single select
  /// would silently drop products once the catalog grows past that. Pages of
  /// [productPageSize] are read in a stable order until a short page arrives.
  static const productPageSize = 500;

  Future<List<dynamic>> _allProductRows() async {
    final rows = <dynamic>[];
    for (var from = 0; ; from += productPageSize) {
      final page = await _supabase.client
          .from('products')
          .select()
          .order('id')
          .range(from, from + productPageSize - 1);
      rows.addAll(page);
      if (page.length < productPageSize || from > 50000) return rows;
    }
  }

  bool _isTestContent(String value) {
    final normalized = value.trim().toLowerCase();
    return normalized.contains('اختبار') ||
        normalized.contains('تجريب') ||
        normalized.contains('dummy') ||
        normalized.contains('test');
  }

  bool _isCustomerVisibleStore(StoreModel store) =>
      store.id.isNotEmpty &&
      store.name.trim().isNotEmpty &&
      !_isTestContent(store.name);

  bool _isCustomerVisibleProduct(ProductModel product) =>
      product.id.isNotEmpty &&
      product.name.trim().isNotEmpty &&
      !product.id.startsWith('00000000-') &&
      !_isTestContent(product.name);

  /// Category trees and products of on-demand stores, read when needed and
  /// kept in memory only (never in the saved catalog).
  final Map<String, Future<CatalogCategoryTree>> _storeTrees = {};
  final Map<String, ProductModel> _onDemandById = {};
  final Set<String> _missingProductIds = {};
  final Set<String> _pendingProductIds = {};

  /// Products of an on-demand store asked for in one page.
  static const storePageSize = 40;

  bool isOnDemandStore(String storeId) =>
      getStoreById(storeId)?.catalogOnDemand == true;

  /// The categories of an on-demand store with their product counts.
  Future<CatalogCategoryTree> storeCategoryTree(String storeId) {
    final cached = _storeTrees[storeId];
    if (cached != null) return cached;
    final request = _supabase.client
        .rpc('store_catalog_tree', params: {'p_store_id': storeId})
        .then(
          (rows) => CatalogCategoryTree([
            for (final row in rows as List)
              if (row is Map)
                (
                  [
                    for (final part in (row['path'] as List? ?? const []))
                      part.toString(),
                  ],
                  (row['product_count'] as num?)?.toInt() ?? 0,
                ),
          ]),
        );
    _storeTrees[storeId] = request;
    request.then<void>(
      (_) {},
      onError: (Object _) => _storeTrees.remove(storeId),
    );
    return request;
  }

  /// One page of an on-demand store's products inside [path] and matching
  /// [search]. A page shorter than [storePageSize] is the last one.
  Future<List<ProductModel>> storeProductsPage(
    String storeId, {
    List<String> path = const [],
    String search = '',
    int offset = 0,
  }) async {
    final rows = await _supabase.client.rpc(
      'store_catalog_page',
      params: {
        'p_store_id': storeId,
        'p_path': path.isEmpty ? null : path,
        'p_search': search.trim().isEmpty ? null : search.trim(),
        'p_limit': storePageSize,
        'p_offset': offset,
      },
    );
    final products = _onDemandRows(rows as List);
    if (products.isNotEmpty && !_disposed) notifyListeners();
    return products;
  }

  /// Reads products the loaded catalog does not hold (from on-demand
  /// stores), so favourites, notifications and campaigns can open them.
  Future<void> ensureProducts(Iterable<String> ids) async {
    final missing = {
      for (final id in ids)
        if (id.isNotEmpty &&
            getProductById(id) == null &&
            !_missingProductIds.contains(id) &&
            !_pendingProductIds.contains(id))
          id,
    }.take(200).toList();
    if (missing.isEmpty) return;
    _pendingProductIds.addAll(missing);
    try {
      final rows = await _supabase.client.rpc(
        'catalog_products_by_ids',
        params: {'p_ids': missing},
      );
      final found = _onDemandRows(rows as List).map((p) => p.id).toSet();
      _missingProductIds.addAll(missing.where((id) => !found.contains(id)));
      if (found.isNotEmpty && !_disposed) notifyListeners();
    } catch (error) {
      debugPrint('Products by id request failed: $error');
    } finally {
      _pendingProductIds.removeAll(missing);
    }
  }

  List<ProductModel> _onDemandRows(List rows) {
    final products = <ProductModel>[];
    for (final row in rows) {
      if (row is! Map) continue;
      final product = ProductModel.fromMap(Map<String, dynamic>.from(row));
      if (!product.isAvailable ||
          !_isCustomerVisibleProduct(product) ||
          !_visibility.product(product)) {
        continue;
      }
      final store = _storeById[product.storeId];
      if (product.storeId.isNotEmpty && store == null) continue;
      final visible = product.storeName.isEmpty && store != null
          ? product.withStoreName(store.name)
          : product;
      _onDemandById[visible.id] = visible;
      products.add(visible);
    }
    return products;
  }

  StoreModel? getStoreById(String storeId) =>
      _storeById[storeId] ??
      stores.where((store) => store.id == storeId).firstOrNull;

  ProductModel? getProductById(String productId) {
    final product =
        _productById[productId] ??
        _onDemandById[productId] ??
        products.where((entry) => entry.id == productId).firstOrNull;
    return product == null ? null : _withStoreName(product);
  }

  List<ProductModel> getProductsForStore(String storeId) {
    final store = getStoreById(storeId);
    if (store == null) return [];
    return products
        .where((product) => product.storeId == storeId && product.isAvailable)
        .map(_withStoreName)
        .toList();
  }

  /// Store groups a home entry (such as the market banner) can target, keyed
  /// by every label an admin may type, mapped to the stores' category code.
  static const storeGroupAliases = {
    'سوبرماركت': 'supermarket',
    'سوبر ماركت': 'supermarket',
    'ماركت': 'supermarket',
    'بقالة': 'supermarket',
    'supermarket': 'supermarket',
    'صيدلية': 'pharmacy',
    'صيدليات': 'pharmacy',
    'pharmacy': 'pharmacy',
    'كافيه': 'cafe',
    'cafe': 'cafe',
    'فطور': 'breakfast',
    'breakfast': 'breakfast',
  };

  /// A selection that names no product category but a store group (for
  /// example 'سوبرماركت') shows every product sold by stores in that group.
  bool Function(ProductModel)? _categoryMatcher(
    String? selected,
    List<ProductModel> source,
  ) {
    if (selected == null || selected.isEmpty || selected == 'الكل') {
      return null;
    }
    if (source.any((product) => product.category == selected)) {
      return (product) => product.category == selected;
    }
    final key = selected.trim().toLowerCase();
    final group = storeGroupAliases[key] ?? key;
    final storeIds = {
      for (final store in stores)
        if (store.category.toLowerCase() == group ||
            store.type.contains(selected.trim()))
          store.id,
    };
    return (product) => storeIds.contains(product.storeId);
  }

  List<ProductModel> get filteredProducts {
    final availableProducts = products;
    final inCategory = _searchQuery.isEmpty
        ? _categoryMatcher(_selectedCategory, availableProducts)
        : null;
    return availableProducts.where((product) {
      if (inCategory != null && !inCategory(product)) return false;
      if (_searchQuery.isNotEmpty) {
        final query = _searchQuery.toLowerCase();
        final storeName =
            getStoreById(product.storeId)?.name ?? product.storeName;
        if (!CustomerProductFilter.search(
          product,
          query,
          storeName: storeName,
        )) {
          return false;
        }
      }
      return true;
    }).toList();
  }

  ProductModel _withStoreName(ProductModel product) {
    final storeName = getStoreById(product.storeId)?.name;
    if (product.storeName.isNotEmpty || storeName == null) return product;
    return product.withStoreName(storeName);
  }

  bool canOrderFromStore(String storeId) =>
      getStoreById(storeId)?.isOpen == true;

  /// The products of one home category, matched as the home filter does.
  List<ProductModel> productsInCategory(String category) {
    final matches = _categoryMatcher(category, products);
    return matches == null ? products : products.where(matches).toList();
  }

  /// Offers ready to show. With [includeClosed], offers of closed stores are
  /// listed too (after the open ones), so the offers section is not empty
  /// whenever the stores with offers happen to be closed; they cannot be
  /// ordered until the store opens.
  List<ProductModel> availableOffers({
    String? storeId,
    bool includeClosed = false,
  }) {
    final openStoreIds = {
      for (final store in stores)
        if ((includeClosed || store.isOpen) &&
            (storeId == null || store.id == storeId))
          store.id,
    };
    if (openStoreIds.isEmpty) return const [];

    final offers = products.where((product) {
      return openStoreIds.contains(product.storeId) &&
          product.hasDiscount &&
          product.price.isFinite &&
          product.price >= 0 &&
          product.originalPrice!.isFinite &&
          CustomerProductFilter.offer(product, storeClosed: false);
    }).toList();
    offers.sort((a, b) {
      final open =
          (canOrderFromStore(a.storeId) ? 0 : 1) -
          (canOrderFromStore(b.storeId) ? 0 : 1);
      if (open != 0) return open;
      return CustomerProductFilter.compareOffers(
        a,
        b,
        forStore: storeId != null,
      );
    });
    return offers;
  }

  void setCategory(String? category) {
    _selectedCategory = category;
    notifyListeners();
  }

  void setSearchQuery(String query) {
    final normalized = query.trim();
    if (normalized == _searchQuery) return;
    _searchQuery = normalized;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _catalogRefresh?.cancel();
    _offerBoundary?.cancel();
    final channel = _catalogChannel;
    if (channel != null) unawaited(_supabase.client.removeChannel(channel));
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }
}
