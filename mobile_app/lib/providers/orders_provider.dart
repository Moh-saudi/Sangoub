import 'dart:async';
import 'package:flutter/foundation.dart';
import '../core/errors/app_error_messages.dart';
import '../core/services/api_service.dart';
import '../core/services/supabase_service.dart';
import '../models/order_model.dart';

class OrdersProvider with ChangeNotifier {
  OrdersProvider({
    Future<List<OrderModel>> Function()? loadOrders,
    Future<int> Function(String, int)? saveRating,
    String? Function()? ownerId,
  }) : _loadOrders = loadOrders ?? ApiService().getCustomerOrders,
       _saveRating = saveRating ?? ApiService().rateOrder,
       _ownerId = ownerId ?? (() => SupabaseService().currentUser?.id);

  final ApiService _apiService = ApiService();
  final Future<List<OrderModel>> Function() _loadOrders;
  final Future<int> Function(String, int) _saveRating;
  final String? Function() _ownerId;
  Future<void>? _activeRefresh;
  String? _scopeOwner;
  int _epoch = 0;
  bool _disposed = false;
  final Set<String> _savingRatings = {};
  int _ratingRevision = 0;
  final Map<String, ({int value, int revision})> _confirmedRatings = {};

  List<OrderModel> _orders = [];
  bool _isLoading = false;
  bool _hasLoaded = false;
  String? _errorMessage;

  List<OrderModel> get orders =>
      _scopeOwner == _ownerId() ? List.unmodifiable(_orders) : const [];
  bool get isLoading => _scopeOwner == _ownerId() && _isLoading;
  bool get hasLoaded => _scopeOwner == _ownerId() && _hasLoaded;
  String? get errorMessage => _scopeOwner == _ownerId() ? _errorMessage : null;
  Set<String> get savingRatings =>
      _scopeOwner == _ownerId() ? Set.unmodifiable(_savingRatings) : const {};
  bool _current(String owner, int epoch) =>
      !_disposed && _epoch == epoch && _ownerId() == owner;

  List<OrderModel> get activeOrders => orders
      .where(
        (order) =>
            order.status != OrderStatus.delivered &&
            order.status != OrderStatus.cancelled,
      )
      .toList();
  List<OrderModel> get clientActiveOrders => activeOrders;
  List<OrderModel> get pastOrders => orders
      .where(
        (order) =>
            order.status == OrderStatus.delivered ||
            order.status == OrderStatus.cancelled,
      )
      .toList();

  // Retained only so old staff screens fail clearly instead of writing to Firebase.
  List<OrderModel> get chefOrders => const [];
  List<OrderModel> get courierOrders => const [];
  List<OrderModel> get courierAvailableOrders => const [];
  List<OrderModel> get courierActiveOrders => const [];

  Future<void> refreshOrders({bool inBackground = false}) {
    if (_disposed) return Future.value();
    final owner = _ownerId();
    if (owner == null) {
      resetForAccountChange();
      return Future.value();
    }
    if (_scopeOwner != owner) {
      _epoch++;
      _scopeOwner = owner;
      _hasLoaded = false;
      _orders = [];
      _savingRatings.clear();
      _confirmedRatings.clear();
      _activeRefresh = null;
    }
    if (_activeRefresh != null) return _activeRefresh!;
    final epoch = _epoch;
    final ratingRevision = _ratingRevision;
    final operation = Future<void>.microtask(() async {
      try {
        final loaded = await _loadOrders();
        if (_current(owner, epoch)) {
          _errorMessage = null;
          _orders = loaded.where((order) => order.profileId == owner).map((
            order,
          ) {
            final confirmed = _confirmedRatings[order.id];
            return confirmed != null && confirmed.revision > ratingRevision
                ? order.copyWith(customerRating: confirmed.value)
                : order;
          }).toList()..sort((a, b) => b.createdAt.compareTo(a.createdAt));
          _confirmedRatings.removeWhere(
            (_, value) => value.revision <= ratingRevision,
          );
        }
      } catch (error) {
        if (_current(owner, epoch)) {
          _errorMessage = AppErrorMessages.friendly(
            error,
            fallback: 'تعذر تحميل الطلبات حالياً.',
          );
          debugPrint('Customer orders request failed: $error');
        }
      } finally {
        if (_current(owner, epoch)) {
          _isLoading = false;
          _hasLoaded = true;
          _activeRefresh = null;
          notifyListeners();
        }
      }
    });
    _activeRefresh = operation;
    if (!inBackground || !_hasLoaded) {
      _isLoading = true;
      _errorMessage = null;
      notifyListeners();
    }
    return operation;
  }

  Future<void> rateOrder(String orderId, int rating) async {
    final owner = _ownerId();
    final epoch = _epoch;
    final order = getOrderById(orderId);
    if (_disposed || owner == null || order?.profileId != owner) {
      throw Exception('الطلب غير متاح لهذا الحساب.');
    }
    if (order?.status != OrderStatus.delivered || rating < 1 || rating > 5) {
      throw Exception('يمكن تقييم الطلب من نجمة إلى خمس نجوم بعد تسليمه.');
    }
    if (_savingRatings.contains(orderId)) return;
    _savingRatings.add(orderId);
    notifyListeners();
    try {
      final savedRating = await _saveRating(orderId, rating);
      if (savedRating != rating) {
        throw const FormatException('لم يتم تأكيد حفظ التقييم.');
      }
      if (_current(owner, epoch)) {
        _confirmedRatings[orderId] = (
          value: savedRating,
          revision: ++_ratingRevision,
        );
        _orders = _orders
            .map(
              (value) => value.id == orderId
                  ? value.copyWith(customerRating: savedRating)
                  : value,
            )
            .toList();
      }
    } finally {
      if (_current(owner, epoch)) {
        _savingRatings.remove(orderId);
        notifyListeners();
      }
    }
  }

  Stream<OrderModel?> watchOrder(String orderId) =>
      _apiService.watchOrderStatus(orderId);

  Future<String> fetchOrderOtpCode(String orderId) async =>
      _apiService.fetchDeliveryOtp(orderId);

  Future<bool> confirmDelivery({
    required String orderId,
    required String otpCode,
    required double collectedAmount,
  }) => _apiService.confirmDelivery(
    orderId: orderId,
    otpCode: otpCode,
    collectedAmount: collectedAmount,
  );

  Future<void> advanceKitchenStage({
    required String orderId,
    required String storeId,
  }) async {
    throw UnsupportedError('عمليات المتجر غير متاحة في تطبيق العميل.');
  }

  Future<void> markOrderPickedUp(String orderId) async {
    throw UnsupportedError('عمليات المندوب غير متاحة في تطبيق العميل.');
  }

  Future<void> assignCourier(
    String orderId,
    String courierName,
    String courierPhone,
  ) => markOrderPickedUp(orderId);

  OrderModel? getOrderById(String orderId) {
    for (final order in orders) {
      if (order.id == orderId) return order;
    }
    return null;
  }

  void resetForAccountChange() {
    if (_disposed) return;
    _epoch++;
    _scopeOwner = null;
    _activeRefresh = null;
    _savingRatings.clear();
    _confirmedRatings.clear();
    _orders = [];
    _isLoading = false;
    _hasLoaded = false;
    _errorMessage = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _epoch++;
    super.dispose();
  }
}
