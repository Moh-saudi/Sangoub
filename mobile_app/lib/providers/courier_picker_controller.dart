import 'dart:async';

import 'package:flutter/foundation.dart';

import '../core/services/cashier_service.dart';

/// «مندوبين», «8 مناديب», «12 مندوب».
String couriersCount(int count) => switch (count) {
  1 => 'مندوب واحد',
  2 => 'مندوبين',
  >= 3 && <= 10 => '$count مناديب',
  _ => '$count مندوب',
};

/// Sending a ready order to a courier from the cashier screen: one courier
/// at a time, each with 60 seconds to accept. When one declines or lets the
/// time run out, the next nearest courier is asked, unless the cashier
/// turned that off. Once a courier accepts, his position keeps refreshing
/// until he collects the order.
class CourierPickerController extends ChangeNotifier {
  CourierPickerController({
    required this.orderId,
    required this.storeId,
    required CashierService service,
    this.refreshEvery = const Duration(seconds: 3),
    DateTime Function()? clock,
  }) : _service = service,
       _clock = clock ?? DateTime.now;

  static const answerTime = Duration(seconds: 60);

  /// How long an order stays offered when many couriers are asked at once.
  static const broadcastTime = Duration(seconds: 180);

  final String orderId;
  final String storeId;
  final Duration refreshEvery;
  final CashierService _service;
  final DateTime Function() _clock;

  DispatchState? _state;
  String? _error;
  String? _notice;
  String? _asking;
  String _askingName = '';
  int _askingCount = 1;
  DateTime? _deadline;
  bool _autoNext = true;
  bool _sending = false;
  bool _disposed = false;
  Timer? _timer;
  final Set<String> _passed = {};

  DispatchState? get state => _state;
  String? get error => _error;

  /// What happened to the last request, such as a courier who did not answer.
  String? get notice => _notice;
  bool get autoNext => _autoNext;
  bool get sending => _sending;
  bool get assigned => _state?.assigned ?? false;

  /// The courier being asked now, if any.
  String? get askingId => _asking;
  String get askingName => _askingName;

  /// How many couriers are being asked at the same time.
  int get askingCount => _askingCount;

  /// The whole time they have, for the countdown.
  Duration get askingTime => _askingCount > 1 ? broadcastTime : answerTime;

  /// Couriers who declined or did not answer this order.
  Set<String> get passed => Set.unmodifiable(_passed);

  Duration get remaining {
    final deadline = _deadline;
    if (deadline == null || _asking == null) return Duration.zero;
    final left = deadline.difference(_clock());
    if (left.isNegative) return Duration.zero;
    return left > askingTime ? askingTime : left;
  }

  set autoNext(bool value) {
    _autoNext = value;
    notifyListeners();
  }

  void start() {
    unawaited(refresh());
    _timer ??= Timer.periodic(refreshEvery, (_) => refresh());
  }

  void stop() {
    _timer?.cancel();
    _timer = null;
  }

  Future<void> refresh() async {
    try {
      final next = await _service.dispatchState(orderId, storeId);
      if (_disposed) return;
      _state = next;
      _error = null;
      if (next.assigned) {
        // Kept refreshing to follow the courier to the store, until the
        // order is collected.
        _asking = null;
        if (next.collected) stop();
      } else if (next.pendingCourierId != null) {
        if (_asking != next.pendingCourierId ||
            _askingCount != next.pendingCount ||
            next.pendingCount > 1) {
          // A request sent before this screen was opened, or an order offered
          // to many couriers, whose time the server renews.
          _asking = next.pendingCourierId;
          _deadline = next.pendingExpiresAt;
        }
        _askingName = next.pendingName;
        _askingCount = next.pendingCount;
      } else if (_asking != null && _askingCount > 1) {
        // Sangoub asks them all again by itself: asking one more from here
        // would only ring the same phones twice.
        _notice =
            'محدش من ${couriersCount(_askingCount)} قبل لسه. تقدر تختار مندوب بنفسك.';
        _asking = null;
        _askingCount = 1;
      } else if (_asking != null) {
        _passed.add(_asking!);
        _notice =
            '${_askingName.isEmpty ? 'المندوب' : _askingName} لم يقبل الطلب.';
        _asking = null;
        if (_autoNext) {
          final candidate = nextCourier;
          if (candidate != null) {
            notifyListeners();
            await ask(candidate);
            return;
          }
        }
      }
      notifyListeners();
    } catch (error) {
      if (_disposed) return;
      _error = '$error';
      notifyListeners();
    }
  }

  /// The nearest courier not asked yet: the store's own first.
  DispatchCourier? get nextCourier {
    for (final courier in _state?.couriers ?? const <DispatchCourier>[]) {
      if (!_passed.contains(courier.id)) return courier;
    }
    return null;
  }

  Future<void> ask(DispatchCourier courier) async {
    if (_sending || assigned) return;
    _sending = true;
    _error = null;
    notifyListeners();
    try {
      await _service.requestCourier(orderId, storeId, courier.id);
      if (_disposed) return;
      _asking = courier.id;
      _askingName = courier.name;
      _askingCount = 1;
      _deadline = _clock().add(answerTime);
      _notice = null;
    } catch (error) {
      if (_disposed) return;
      _passed.add(courier.id);
      _error = '$error';
    } finally {
      _sending = false;
      if (!_disposed) notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    stop();
    super.dispose();
  }
}
