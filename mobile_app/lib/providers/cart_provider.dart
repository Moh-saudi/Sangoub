import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/errors/app_error_messages.dart';
import '../core/services/api_service.dart';
import '../models/order_model.dart';
import '../models/product_model.dart';

class CartProvider with ChangeNotifier {
  CartProvider({ApiService? api, this._preferences})
    : _api = api ?? ApiService();

  final ApiService _api;
  final SharedPreferences? _preferences;
  final Map<String, OrderItem> _items = {};
  String? _owner;
  bool _accountLoaded = false;

  String _storageKey(String? owner) => 'sangoub_cart_v1_${owner ?? 'guest'}';

  void setAccount(String? owner) {
    if (_accountLoaded && _owner == owner) return;
    final moveGuestCart =
        _accountLoaded && _owner == null && owner != null && _items.isNotEmpty;
    if (_accountLoaded) _queueStorage(_storageKey(_owner), null);
    _owner = owner;
    _accountLoaded = true;
    if (moveGuestCart) {
      _itemsChanged();
    } else {
      _clearDelivery();
      _items.clear();
      _restoreItems();
      removeCoupon();
    }
  }

  void _restoreItems() {
    final encoded = _preferences?.getString(_storageKey(_owner));
    if (encoded == null) return;
    try {
      final stored = jsonDecode(encoded) as List<dynamic>;
      for (final row in stored.whereType<Map<String, dynamic>>()) {
        final item = OrderItem.fromMap(row);
        if (item.id.isEmpty ||
            item.productId.isEmpty ||
            item.storeId.isEmpty ||
            item.quantity < 1 ||
            item.quantity > 50 ||
            !item.price.isFinite ||
            item.price < 0 ||
            !item.extraPrice.isFinite ||
            (storeId != null && !sameStore(storeId!, item.storeId))) {
          continue;
        }
        _items[item.id] = item;
      }
    } catch (_) {
      _items.clear();
    }
  }

  void _queueStorage(String key, String? value) {
    final preferences = _preferences;
    if (preferences == null) return;
    // Update the preferences cache immediately so an account change cannot
    // read an older snapshot while the platform write is pending.
    final save = value == null
        ? preferences.remove(key)
        : preferences.setString(key, value);
    unawaited(save.then<void>((_) {}, onError: (Object _) {}));
  }

  void _persistItems() {
    if (_preferences == null || !_accountLoaded) return;
    final serialized = _items.isEmpty
        ? null
        : jsonEncode([
            for (final item in _items.values)
              {
                'id': item.id,
                'product': {
                  'id': item.productId,
                  'storeId': item.storeId,
                  'name': item.name,
                  'price': item.price,
                },
                'quantity': item.quantity,
                'extraPrice': item.extraPrice,
                'selectedOptions': item.selectedOptions,
              },
          ]);
    _queueStorage(_storageKey(_owner), serialized);
  }

  double _appliedDiscount = 0.0;
  String? _couponCode;
  String? _couponError;
  int _couponRequest = 0;

  Map<String, OrderItem> get items => {..._items};
  int get itemCount =>
      _items.values.fold(0, (total, item) => total + item.quantity);
  String? get storeId => _items.isEmpty ? null : _items.values.first.storeId;

  double get appliedDiscount => _appliedDiscount;
  double get discount => _appliedDiscount;
  String? get couponCode => _couponCode;
  String? get couponError => _couponError;

  String _selectedMinistry = '';
  String get selectedMinistry => _selectedMinistry;
  String _selectedAddressLine = '';
  String get selectedAddressLine => _selectedAddressLine;
  String _selectedBuildingDetails = '';
  String get selectedBuildingDetails => _selectedBuildingDetails;

  double? _selectedLatitude;
  double? _selectedLongitude;
  double? get selectedLatitude => _selectedLatitude;
  double? get selectedLongitude => _selectedLongitude;

  /// False while the location is the one detected automatically when the app
  /// opened: the customer has not confirmed it or added its details yet.
  bool _deliveryLocationConfirmed = true;
  bool get deliveryLocationConfirmed => _deliveryLocationConfirmed;

  /// A short place name for the header, such as the delivery zone.
  String _deliveryPlaceName = '';
  String get deliveryPlaceName => _deliveryPlaceName;

  /// What the header shows: the place or address type followed by the
  /// address itself (the header scrolls long text), or empty when nothing is
  /// chosen yet.
  String get deliveryHeaderLabel {
    final place = _deliveryPlaceName.trim();
    final address = _selectedAddressLine.trim().isNotEmpty
        ? _selectedAddressLine.trim()
        : _selectedMinistry.trim();
    if (place.isEmpty) return _selectedMinistry;
    if (address.isEmpty || address.contains(place)) {
      return address.isEmpty ? place : address;
    }
    return '$place - $address';
  }

  /// Records the location found by GPS when the app opened. It is used for
  /// prices and the header, and is confirmed with its details at checkout.
  void setDetectedLocation({
    required String placeName,
    required String address,
    required double latitude,
    required double longitude,
  }) {
    _selectedAddressLine = address;
    _selectedBuildingDetails = '';
    _selectedMinistry = address;
    _selectedLatitude = latitude;
    _selectedLongitude = longitude;
    _deliveryPlaceName = placeName;
    _deliveryLocationConfirmed = false;
    notifyListeners();
  }

  void setMinistry(String ministry, {double? latitude, double? longitude}) {
    setDeliveryLocation(
      address: ministry,
      latitude: latitude,
      longitude: longitude,
    );
  }

  void setDeliveryLocation({
    required String address,
    String details = '',
    double? latitude,
    double? longitude,
    String placeName = '',
  }) {
    _selectedAddressLine = address;
    _selectedBuildingDetails = details;
    _selectedMinistry = details.isEmpty || address.contains(details)
        ? address
        : '$address ($details)';
    _selectedLatitude = latitude;
    _selectedLongitude = longitude;
    _deliveryPlaceName = placeName;
    _deliveryLocationConfirmed = true;
    notifyListeners();
  }

  void setCoordinates(double lat, double lng) {
    _selectedLatitude = lat;
    _selectedLongitude = lng;
    notifyListeners();
  }

  void addItem({
    required String id,
    String? productId,
    required String name,
    required double price,
    required String storeId,
  }) {
    final cleanProductId = (productId != null && productId.isNotEmpty)
        ? productId.trim()
        : id.trim();

    if (_items.containsKey(id)) {
      final existing = _items[id]!;
      _items[id] = OrderItem(
        id: id,
        productId: cleanProductId,
        storeId: existing.storeId.isNotEmpty ? existing.storeId : storeId,
        name: existing.name,
        price: existing.price,
        quantity: existing.quantity + 1,
        extraPrice: existing.extraPrice,
        selectedOptions: existing.selectedOptions,
        notes: existing.notes,
      );
    } else {
      _items[id] = OrderItem(
        id: id,
        productId: cleanProductId,
        storeId: storeId,
        name: name,
        price: price,
        quantity: 1,
      );
    }
    _itemsChanged();
  }

  void addOrderItem(OrderItem orderItem) {
    final normalizedOptions = orderItem.selectedOptions.entries.toList()
      ..sort((a, b) => a.key.compareTo(b.key));
    final key = normalizedOptions.isEmpty
        ? orderItem.productId
        : '${orderItem.productId}_${normalizedOptions.map((entry) => '${entry.key}:${entry.value}').join('|')}';
    final existing = _items[key];
    _items[key] = OrderItem(
      id: key,
      productId: orderItem.productId,
      storeId: orderItem.storeId,
      name: orderItem.name,
      price: orderItem.price,
      quantity: orderItem.quantity + (existing?.quantity ?? 0),
      extraPrice: orderItem.extraPrice,
      selectedOptions: orderItem.selectedOptions,
      notes: orderItem.notes,
    );
    _itemsChanged();
  }

  double get subtotal => _items.values.fold(
    0.0,
    (total, item) => total + ((item.price + item.extraPrice) * item.quantity),
  );

  // لا يقدّر التطبيق رسوم التوصيل محليًا؛ يعتمد السعر النهائي على quote الخادم.
  double get deliveryFee {
    return 0.0;
  }

  double get total =>
      (subtotal + deliveryFee - _appliedDiscount).clamp(0.0, double.infinity);

  bool addProduct(
    ProductModel product, {
    int quantity = 1,
    Map<String, String>? options,
    String? notes,
  }) {
    if (!product.isAvailable) return false;
    final currentStoreId = storeId;
    if (currentStoreId != null && !sameStore(currentStoreId, product.storeId)) {
      return false;
    }

    final sortedKeys = <String>[...?options?.keys]..sort();
    final key = options != null && options.isNotEmpty
        ? '${product.id}_${sortedKeys.map((k) => '$k=${options[k]}').join('|')}'
        : product.id;

    // Same combination price as the web (override/delta base + add-ons).
    final extra = options == null || options.isEmpty
        ? 0.0
        : calculateVariantPrice(
            product.price,
            product.optionGroups,
            options,
          ).extraPriceDelta;

    if (_items.containsKey(key)) {
      final existing = _items[key]!;
      _items[key] = OrderItem(
        id: key,
        productId: product.id,
        storeId: product.storeId,
        name: product.name,
        price: product.price,
        quantity: existing.quantity + quantity,
        extraPrice: extra,
        selectedOptions: options ?? existing.selectedOptions,
        notes: notes ?? existing.notes,
      );
    } else {
      _items[key] = OrderItem(
        id: key,
        productId: product.id,
        storeId: product.storeId,
        name: product.name,
        price: product.price,
        quantity: quantity,
        extraPrice: extra,
        selectedOptions: options ?? const {},
        notes: notes,
      );
    }
    _itemsChanged();
    return true;
  }

  /// Whether two store ids belong to one cart (Sangoub Market has two ids).
  static bool sameStore(String first, String second) {
    if (first == second) return true;
    const sangoubMarketIds = {
      'a0000000-0000-0000-0000-000000000001',
      '54a6c2f6-6c29-4177-ac65-32fadddea83d',
    };
    return sangoubMarketIds.contains(first) &&
        sangoubMarketIds.contains(second);
  }

  void removeSingleItem(String key) {
    final existing = _items[key];
    if (existing != null) setItemQuantity(key, existing.quantity - 1);
  }

  void setItemQuantity(String key, int quantity) {
    final existing = _items[key];
    if (existing == null || quantity == existing.quantity || quantity > 50) {
      return;
    }
    if (quantity > 0) {
      _items[key] = OrderItem(
        id: key,
        productId: existing.productId,
        storeId: existing.storeId,
        name: existing.name,
        price: existing.price,
        quantity: quantity,
        extraPrice: existing.extraPrice,
        selectedOptions: existing.selectedOptions,
        notes: existing.notes,
      );
    } else {
      _items.remove(key);
    }
    _itemsChanged();
  }

  void removeItem(String key) {
    if (_items.remove(key) != null) _itemsChanged();
  }

  void clearCart() {
    _items.clear();
    _persistItems();
    removeCoupon();
  }

  void clear() => clearCart();

  void clearCustomerSession() {
    _clearDelivery();
    clearCart();
  }

  void _clearDelivery() {
    _selectedMinistry = '';
    _selectedAddressLine = '';
    _selectedBuildingDetails = '';
    _selectedLatitude = null;
    _selectedLongitude = null;
    _deliveryPlaceName = '';
    _deliveryLocationConfirmed = true;
  }

  /// Validates coupon and server-calculated discount through the order quote API.
  Future<bool> applyCoupon(
    String code, {
    required String profileName,
    required String phone,
    required String ministry,
    required String floorNumber,
    required String roomNumber,
    required String paymentMethod,
    String? notes,
  }) async {
    final cleanCode = code.trim().toUpperCase();
    if (cleanCode.isEmpty || _items.isEmpty) return false;
    final request = ++_couponRequest;

    try {
      final result = await _api.quoteOrder(
        profileName: profileName,
        phone: phone,
        ministry: ministry,
        floorNumber: floorNumber,
        roomNumber: roomNumber,
        items: toApiItems(),
        paymentMethod: paymentMethod,
        couponCode: cleanCode,
        notes: notes,
        latitude: _selectedLatitude,
        longitude: _selectedLongitude,
      );
      if (request != _couponRequest) return false;
      final quote = result['quote'];
      if (quote is! Map || quote['discount'] is! num) {
        throw Exception('استجابة عرض السعر غير مكتملة.');
      }
      _appliedDiscount = (quote['discount'] as num).toDouble();
      _couponCode = cleanCode;
      _couponError = null;
      notifyListeners();
      return true;
    } catch (error) {
      if (request != _couponRequest) return false;
      _couponError = AppErrorMessages.friendly(
        error,
        fallback: 'تعذر التحقق من كود الخصم الآن.',
      );
      notifyListeners();
      return false;
    }
  }

  void _itemsChanged() {
    _persistItems();
    _couponRequest++;
    _couponError = _items.isNotEmpty && _couponCode != null
        ? 'تغيّرت السلة. أعد تطبيق كود الخصم لحساب السعر الجديد.'
        : null;
    _couponCode = null;
    _appliedDiscount = 0;
    notifyListeners();
  }

  void removeCoupon() {
    _couponRequest++;
    _appliedDiscount = 0.0;
    _couponCode = null;
    _couponError = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _couponRequest++;
    super.dispose();
  }

  /// تحويل السلة إلى صيغة items المطلوبة لـ POST /api/orders
  List<Map<String, dynamic>> toApiItems() {
    return _items.values.map((item) {
      final cleanId = item.productId.trim();

      return {
        'product': {'id': cleanId},
        'quantity': item.quantity,
        'selectedOptions': item.selectedOptions,
        if (item.notes != null && item.notes!.isNotEmpty) 'notes': item.notes,
      };
    }).toList();
  }
}
