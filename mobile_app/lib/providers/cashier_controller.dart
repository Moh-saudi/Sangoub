import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/services/cashier_service.dart';

/// The cashier's live list of the store's orders. It refreshes every few
/// seconds while the screen is open and calls [onNewOrder] once for each
/// order that arrives after the first load, so the phone can ring.
class CashierController extends ChangeNotifier {
  CashierController({
    required this.storeId,
    CashierService? service,
    this.onNewOrder,
    this.refreshEvery = const Duration(seconds: 8),
  }) : _service = service ?? CashierService();

  final String storeId;
  final CashierService _service;
  CashierService get service => _service;
  final Duration refreshEvery;
  void Function(CashierOrder order)? onNewOrder;

  List<CashierOrder> _orders = const [];
  final Set<String> _seen = {};
  final Set<String> _busy = {};
  bool _loaded = false;
  bool _loading = false;
  String? _error;
  Timer? _timer;
  bool _disposed = false;

  List<CashierOrder> get orders => _orders;
  bool get loaded => _loaded;
  String? get error => _error;
  bool isBusy(String orderId) => _busy.contains(orderId);

  List<CashierOrder> ordersIn(CashierStage stage) =>
      _orders.where((order) => order.stage == stage).toList();

  void start() {
    _timer?.cancel();
    unawaited(refresh());
    _timer = Timer.periodic(refreshEvery, (_) => unawaited(refresh()));
  }

  void stop() {
    _timer?.cancel();
    _timer = null;
  }

  Future<void> refresh() async {
    if (_loading || _disposed) return;
    _loading = true;
    try {
      final next = await _service.activeOrders(storeId);
      if (_disposed) return;
      for (final order in next) {
        final isNew = _seen.add(order.id);
        if (isNew && _loaded && order.stage == CashierStage.received) {
          onNewOrder?.call(order);
        }
      }
      // Oldest first: the order waiting longest is served first.
      next.sort((a, b) => a.createdAt.compareTo(b.createdAt));
      _orders = next;
      _loaded = true;
      _error = null;
    } catch (error) {
      if (_disposed) return;
      _error = '$error';
    } finally {
      _loading = false;
      if (!_disposed) notifyListeners();
    }
  }

  /// Moves an order to [next]. Returns an error message, or null.
  Future<String?> advance(CashierOrder order, CashierStage next) async {
    if (!_busy.add(order.id)) return null;
    notifyListeners();
    try {
      await _service.advance(order.id, storeId, next);
      _orders = [
        for (final item in _orders)
          if (item.id == order.id) item.atStage(next) else item,
      ];
      return null;
    } catch (error) {
      return '$error';
    } finally {
      _busy.remove(order.id);
      if (!_disposed) {
        notifyListeners();
        unawaited(refresh());
      }
    }
  }

  /// Tells the administration that some items of [order] are not in the store.
  /// The order waits for its answer. Returns an error message, or null.
  Future<String?> reportMissing(CashierOrder order, Set<int> missing) async {
    if (missing.isEmpty || !_busy.add(order.id)) return null;
    notifyListeners();
    final names = [
      for (final (index, item) in order.items.indexed)
        if (missing.contains(index)) '${item.quantity} ${item.name}',
    ].join('، ');
    final text = 'غير متوفر: $names';
    final reason = text.length > 480 ? '${text.substring(0, 480)}…' : text;
    try {
      await _service.reportIssue(order.id, storeId, reason);
      _orders = [
        for (final item in _orders)
          if (item.id == order.id) item.withIssue(reason) else item,
      ];
      return null;
    } catch (error) {
      return '$error';
    } finally {
      _busy.remove(order.id);
      if (!_disposed) {
        notifyListeners();
        unawaited(refresh());
      }
    }
  }

  /// Hands an order to its courier with the code from the courier's app.
  /// Returns an error message, or null.
  Future<String?> handOver(CashierOrder order, String code) async {
    if (!_busy.add(order.id)) return null;
    notifyListeners();
    try {
      await _service.handOver(order.id, storeId, code);
      return null;
    } catch (error) {
      return '$error';
    } finally {
      _busy.remove(order.id);
      if (!_disposed) {
        notifyListeners();
        unawaited(refresh());
      }
    }
  }

  /// Asks the store computer for a ticket. Returns an error message, or null.
  Future<String?> requestPrint(CashierOrder order, StoreTicket ticket) async {
    try {
      await _service.requestPrint(order.id, storeId, ticket);
      return null;
    } catch (error) {
      return '$error';
    } finally {
      if (!_disposed) unawaited(refresh());
    }
  }

  @override
  void dispose() {
    _disposed = true;
    stop();
    super.dispose();
  }
}
