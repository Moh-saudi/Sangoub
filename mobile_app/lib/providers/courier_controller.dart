import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' show Color;
import 'package:geolocator/geolocator.dart';

import '../core/services/api_service.dart';
import '../core/services/courier_service.dart';

/// The courier's working state: the orders they carry, whether they take
/// nearby requests, and the requests waiting for an answer.
///
/// While "available", the phone's position is followed by a foreground
/// service with a permanent notification, so it keeps reaching the server
/// with the screen locked or the app in the background, and new requests
/// are checked every few seconds.
class CourierController extends ChangeNotifier {
  CourierController({
    CourierService? service,
    this.onNewRequest,
    Stream<Position> Function()? positions,
    Future<void> Function()? ensurePermission,
  }) : _service = service ?? CourierService(),
       _positions = positions ?? _foregroundPositions,
       _permission = ensurePermission ?? _ensurePermission;

  final CourierService _service;
  final Stream<Position> Function() _positions;
  final Future<void> Function() _permission;

  /// Called once for each request that was not seen before.
  void Function(CourierDispatchRequest request)? onNewRequest;

  static const _renewEvery = Duration(seconds: 30);
  static const _inboxEvery = Duration(seconds: 6);
  static const _tasksEvery = Duration(seconds: 20);

  /// The server refuses positions less precise than this.
  static const maxAccuracyMeters = 150.0;

  List<CourierTask> _tasks = const [];
  List<CourierDispatchRequest> _requests = const [];
  final Set<String> _announced = {};
  bool _nearbyEnabled = false;
  bool _available = false;
  bool _switching = false;
  bool _loadingTasks = true;
  String? _error;
  String? _tasksError;
  Position? _lastPosition;
  DateTime? _lastShared;

  StreamSubscription<Position>? _positionSubscription;
  Timer? _renewTimer;
  Timer? _inboxTimer;
  Timer? _tasksTimer;
  bool _disposed = false;

  List<CourierTask> get tasks => _tasks;
  List<CourierDispatchRequest> get requests => _requests
      .where((request) => request.expiresAt.isAfter(DateTime.now()))
      .toList();
  bool get nearbyEnabled => _nearbyEnabled;
  bool get available => _available;
  bool get switching => _switching;
  bool get loadingTasks => _loadingTasks;
  String? get error => _error;
  String? get tasksError => _tasksError;
  DateTime? get lastShared => _lastShared;
  bool get hasActiveTask => _tasks.isNotEmpty;

  void start() {
    unawaited(refreshTasks());
    unawaited(_checkInbox());
    _tasksTimer ??= Timer.periodic(_tasksEvery, (_) => refreshTasks());
    _inboxTimer ??= Timer.periodic(_inboxEvery, (_) => _checkInbox());
  }

  Future<void> refreshTasks() async {
    try {
      final tasks = await _service.activeTasks();
      if (_disposed) return;
      _tasks = tasks;
      _tasksError = null;
      if (_available && tasks.isNotEmpty) {
        // A courier carrying an order takes no new nearby requests.
        await setAvailable(false);
      }
    } catch (error) {
      if (_disposed) return;
      _tasksError = '$error';
    } finally {
      if (!_disposed) {
        _loadingTasks = false;
        notifyListeners();
      }
    }
  }

  @visibleForTesting
  Future<void> checkInbox() => _checkInbox();

  Future<void> _checkInbox() async {
    try {
      final inbox = await _service.dispatchInbox();
      if (_disposed) return;
      _nearbyEnabled = inbox.enabled;
      _requests = inbox.requests;
      for (final request in inbox.requests) {
        if (_announced.add(request.id)) onNewRequest?.call(request);
      }
      notifyListeners();
    } catch (_) {
      // The next check runs in a few seconds.
    }
  }

  /// Accepts or declines; returns true when the order became this courier's.
  Future<bool> respond(CourierDispatchRequest request, bool accept) async {
    try {
      final assigned = await _service.respond(request.id, accept: accept);
      _requests = _requests.where((item) => item.id != request.id).toList();
      _error = null;
      notifyListeners();
      if (assigned) await refreshTasks();
      return assigned;
    } on ApiRequestException catch (error) {
      _requests = _requests.where((item) => item.id != request.id).toList();
      _error = error.message;
      notifyListeners();
      return false;
    }
  }

  Future<void> setAvailable(bool value) async {
    if (_switching || value == _available) return;
    _switching = true;
    _error = null;
    notifyListeners();
    try {
      if (value) {
        await _permission();
        final first = Completer<Position>();
        _follow(onPosition: (position) {
          if (!first.isCompleted && position.accuracy <= maxAccuracyMeters) {
            first.complete(position);
          }
        });
        final position = await first.future.timeout(
          const Duration(seconds: 25),
          onTimeout: () => throw const ApiRequestException(
            'موقعك غير دقيق الآن. فعّل GPS أو اقترب من نافذة ثم حاول مرة أخرى.',
          ),
        );
        await _share(position);
        _available = true;
      } else {
        _stopFollowing();
        _available = false;
        await _service.setAvailable(available: false);
      }
    } catch (error) {
      _stopFollowing();
      _available = false;
      _error = error is ApiRequestException ? error.message : '$error';
    } finally {
      _switching = false;
      if (!_disposed) notifyListeners();
    }
  }

  static Future<void> _ensurePermission() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const ApiRequestException('خدمة الموقع متوقفة. فعّل GPS ثم حاول مرة أخرى.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      throw const ApiRequestException(
        'اسمح لسنجوب بالوصول إلى موقعك من الإعدادات لتصلك الطلبات القريبة.',
      );
    }
  }

  void _follow({void Function(Position position)? onPosition}) {
    _positionSubscription?.cancel();
    _positionSubscription = _positions().listen((position) {
      _lastPosition = position;
      onPosition?.call(position);
    }, onError: (_) {});
    _renewTimer?.cancel();
    _renewTimer = Timer.periodic(_renewEvery, (_) => _renewShare());
  }

  void _stopFollowing() {
    _positionSubscription?.cancel();
    _positionSubscription = null;
    _renewTimer?.cancel();
    _renewTimer = null;
  }

  Future<void> _renewShare() async {
    final position = _lastPosition;
    if (!_available || position == null) return;
    if (position.accuracy > maxAccuracyMeters) return;
    try {
      await _share(position);
      if (!_disposed) notifyListeners();
    } catch (_) {
      // Kept available; the next renewal tries again.
    }
  }

  Future<void> _share(Position position) async {
    await _service.setAvailable(
      available: true,
      latitude: position.latitude,
      longitude: position.longitude,
      accuracy: position.accuracy,
    );
    _lastPosition = position;
    _lastShared = DateTime.now();
  }

  /// Positions from a foreground service that keeps running with the screen
  /// off, shown to the courier as a permanent notification.
  static Stream<Position> _foregroundPositions() {
    final settings = defaultTargetPlatform == TargetPlatform.android
        ? AndroidSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 0,
            intervalDuration: const Duration(seconds: 10),
            foregroundNotificationConfig: const ForegroundNotificationConfig(
              notificationTitle: 'أنت متاح لطلبات سنجوب',
              notificationText:
                  'نشارك موقعك لتصلك الطلبات القريبة. أوقفه من "غير متاح".',
              notificationIcon: AndroidResource(
                name: 'ic_stat_sangoub_notification',
              ),
              color: Color(0xFFFF5900),
              enableWakeLock: true,
              setOngoing: true,
            ),
          )
        : const LocationSettings(accuracy: LocationAccuracy.high);
    return Geolocator.getPositionStream(locationSettings: settings);
  }

  Future<void> pickUp(CourierTask task, String storeId) =>
      _service.pickUp(task.id, storeId);

  Future<void> depart(CourierTask task) => _service.depart(task.id);

  Future<void> deliver(
    CourierTask task, {
    required String code,
    String? transferReference,
  }) => _service.deliver(
    task.id,
    code: code,
    collectedAmount: task.amountToCollect,
    transferReference: transferReference,
  );

  /// Stops sharing before the courier signs out.
  Future<void> stop() async {
    _stopFollowing();
    if (_available) {
      _available = false;
      try {
        await _service.setAvailable(available: false);
      } catch (_) {}
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _stopFollowing();
    _inboxTimer?.cancel();
    _tasksTimer?.cancel();
    super.dispose();
  }
}
