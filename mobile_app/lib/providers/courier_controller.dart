import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' show Color;
import 'package:geolocator/geolocator.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/errors/app_error_messages.dart';
import '../core/services/api_service.dart';
import '../core/services/courier_profile.dart';
import '../core/services/courier_service.dart';
import '../core/services/volt_service.dart';
import '../models/volt_request.dart';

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
    Stream<Position> Function()? tripPositions,
    Future<void> Function()? ensurePermission,
    Future<List<VoltRequest>> Function()? voltTrips,
    CourierProfileStore? profiles,
    VoltService? volt,
    Future<Position?> Function()? quickPosition,
    Future<bool> Function()? wantedAvailable,
    Future<void> Function(bool value)? rememberAvailable,
    Future<String> Function()? locationStatusCheck,
  }) : _service = service ?? CourierService(),
       _quickPosition = quickPosition ?? _phoneQuickPosition,
       _wantedAvailable = wantedAvailable ?? _readWantedAvailable,
       _rememberAvailable = rememberAvailable ?? _writeWantedAvailable,
       _locationStatusCheck = locationStatusCheck ?? _detectLocationStatus,
       _positions = positions ?? _foregroundPositions,
       _tripPositions = tripPositions ?? positions ?? _tripForegroundPositions,
       _permission = ensurePermission ?? _ensurePermission,
       _volt = volt,
       _voltTrips = voltTrips,
       _profiles = profiles;

  final CourierService _service;
  final VoltService? _volt;
  final Future<List<VoltRequest>> Function()? _voltTrips;
  final CourierProfileStore? _profiles;
  final Stream<Position> Function() _positions;
  final Stream<Position> Function() _tripPositions;
  final Future<void> Function() _permission;
  final Future<bool> Function() _wantedAvailable;
  final Future<Position?> Function() _quickPosition;

  /// A position the phone can give at once: the last one it knows if it is
  /// recent, else one fix from its location service. A courier indoors, or
  /// whose GPS just started, can wait a minute for the first live position.
  static Future<Position?> _phoneQuickPosition() async {
    try {
      final last = await Geolocator.getLastKnownPosition();
      if (last != null &&
          DateTime.now().difference(last.timestamp) <
              const Duration(minutes: 3) &&
          last.accuracy <= maxAccuracyMeters) {
        return last;
      }
    } catch (_) {}
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 30),
        ),
      );
    } catch (_) {
      return null;
    }
  }

  final Future<void> Function(bool value) _rememberAvailable;
  final Future<String> Function() _locationStatusCheck;

  static Future<String> _detectLocationStatus() async {
    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!enabled) return 'gps_off';
      final perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied ||
          perm == LocationPermission.deniedForever) {
        return 'permission_denied';
      }
      return 'ok';
    } catch (_) {
      return 'unknown';
    }
  }

  /// The courier's own choice to take nearby requests, kept on the phone so
  /// it outlives the app being closed or carrying an order.
  bool _wantsAvailable = false;
  bool _renewing = false;

  static const _wantedKey = 'courier_wants_available_v1';

  static Future<bool> _readWantedAvailable() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getBool(_wantedKey) ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<void> _writeWantedAvailable(bool value) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_wantedKey, value);
    } catch (_) {}
  }

  /// Called once for each request that was not seen before.
  void Function(CourierDispatchRequest request)? onNewRequest;

  static const _renewEvery = Duration(seconds: 30);
  static const _inboxEvery = Duration(seconds: 6);
  static const _tasksEvery = Duration(seconds: 20);
  static const _presenceEvery = Duration(minutes: 2);

  /// How often the position is sent while carrying an order.
  static const tripShareEvery = Duration(seconds: 10);

  /// The server refuses positions less precise than this.
  static const maxAccuracyMeters = 250.0;

  List<CourierTask> _tasks = const [];
  List<CourierDispatchRequest> _requests = const [];
  final Set<String> _announced = {};

  /// Why each request ended, for the ones the server told us about.
  final Map<String, String> _closed = {};
  int _inboxAsked = 0;
  int _inboxShown = 0;
  bool _nearbyEnabled = false;
  bool _available = false;
  bool _switching = false;
  bool _loadingTasks = true;
  String? _error;
  String? _tasksError;
  Position? _lastPosition;
  DateTime? _lastShared;

  StreamSubscription<Position>? _positionSubscription;
  StreamSubscription<Position>? _tripSubscription;
  String? _tripOrderId;
  DateTime? _tripSentAt;
  bool _tripSending = false;
  Timer? _renewTimer;
  Timer? _inboxTimer;
  Timer? _tasksTimer;
  Timer? _presenceTimer;
  bool _disposed = false;

  CourierEarnings? _earnings;
  String? _earningsError;
  bool _loadingEarnings = false;
  List<VoltRequest> _voltRequests = const [];
  CourierProfile? _profile;
  CourierRecord? _record;
  bool _recordFailed = false;
  bool _offDuty = false;
  bool _changingDuty = false;
  bool _storePresenceReported = false;

  List<CourierTask> get tasks => _tasks;
  List<CourierDispatchRequest> get requests => _requests
      .where((request) => request.expiresAt.isAfter(DateTime.now()))
      .toList();

  /// Whether the last inbox still has this request.
  bool isWaiting(String requestId) =>
      _requests.any((request) => request.id == requestId);

  /// 'taken' or 'cancelled' when the server said so, else null.
  String? closedReason(String requestId) => _closed[requestId];

  /// Another courier took these orders, or they were cancelled.
  void closeRequests(Iterable<String> requestIds, String reason) {
    for (final id in requestIds) {
      _closed[id] = reason;
    }
    _requests = _requests
        .where((request) => !_closed.containsKey(request.id))
        .toList();
    if (!_disposed) notifyListeners();
  }

  bool get nearbyEnabled => _nearbyEnabled;
  bool get available => _available;
  bool get switching => _switching;
  bool get loadingTasks => _loadingTasks;
  String? get error => _error;
  String? get tasksError => _tasksError;
  DateTime? get lastShared => _lastShared;

  /// Where the phone was last seen while available, for the order map.
  Position? get lastPosition => _lastPosition;
  bool get hasActiveTask => _tasks.isNotEmpty;
  CourierEarnings? get earnings => _earnings;
  String? get earningsError => _earningsError;
  bool get loadingEarnings => _loadingEarnings;
  List<VoltRequest> get voltRequests => _voltRequests;
  CourierProfile? get profile => _profile;

  /// The administration's record of this courier; null until it loads.
  CourierRecord? get record => _record;
  bool get recordFailed => _recordFailed;

  /// The courier stopped work from the settings.
  bool get offDuty => _offDuty;
  bool get changingDuty => _changingDuty;
  CourierService get service => _service;

  /// Volt trips are only for couriers working with Sangoub; tests and
  /// accounts without them simply see none.
  Future<List<VoltRequest>> Function()? get _voltLoader =>
      _voltTrips ?? _volt?.courierRequests;

  VoltService? get volt => _volt;

  void start() {
    unawaited(_resumeWanted());
    unawaited(_checkInbox());
    unawaited(refreshEarnings());
    unawaited(refreshProfile());
    unawaited(refreshRecord());
    unawaited(refreshMissed());
    _tasksTimer ??= Timer.periodic(_tasksEvery, (_) => refreshTasks());
    _inboxTimer ??= Timer.periodic(_inboxEvery, (_) => _checkInbox());
    unawaited(_reportPresence());
    _presenceTimer ??= Timer.periodic(_presenceEvery, (_) => _reportPresence());
  }

  /// While not receiving nearby requests, reports app presence and GPS status.
  /// On-duty store couriers report receiving=true along with a quick GPS fix.
  Future<void> _reportPresence() async {
    if (_available || _disposed) return;
    try {
      final status = await _locationStatusCheck();
      final storeOnDuty = (_profile?.storeCourier ?? false) && !_offDuty;
      Position? pos;
      if (status == 'ok' && storeOnDuty) {
        pos = await _quickPosition();
        if (pos != null) _lastPosition = pos;
      }
      await _service.presence(
        appVersion: await _appVersion(),
        locationStatus: status,
        receiving: storeOnDuty,
        position: pos,
      );
    } catch (_) {
      // The next signal tries again.
    }
  }

  static String? _cachedVersion;
  static Future<String?> _appVersion() async {
    if (_cachedVersion != null) return _cachedVersion;
    try {
      final info = await PackageInfo.fromPlatform();
      return _cachedVersion = '${info.version}+${info.buildNumber}';
    } catch (_) {
      return null;
    }
  }

  ({int count, double net})? _missed;

  /// What the courier missed while away; null when nothing.
  ({int count, double net})? get missed => _missed;

  Future<void> refreshMissed() async {
    try {
      final missed = await _service.missed();
      if (_disposed) return;
      _missed = missed.count > 0 ? missed : null;
      notifyListeners();
    } catch (_) {
      // Asked again when the app is opened next.
    }
  }

  /// The courier saw it: the count starts again from now.
  Future<void> closeMissed() async {
    if (_missed == null) return;
    _missed = null;
    notifyListeners();
    try {
      await _service.missedSeen();
    } catch (_) {
      // Shown once more next time.
    }
  }

  Future<void> refreshEarnings() async {
    _loadingEarnings = true;
    if (!_disposed) notifyListeners();
    try {
      final earnings = await _service.earnings();
      if (_disposed) return;
      _earnings = earnings;
      _earningsError = null;
    } on ApiRequestException catch (error) {
      _earningsError = error.message;
    } catch (_) {
      _earningsError = 'تعذر تحميل الأرباح. تحقق من الإنترنت.';
    } finally {
      _loadingEarnings = false;
      if (!_disposed) notifyListeners();
    }
  }

  Future<void> refreshProfile() async {
    final store = _profiles;
    if (store == null) return;
    try {
      final profile = await store.load();
      if (_disposed || profile == null) return;
      _profile = profile;
      if (profile.storeCourier && !_offDuty && !_available && !_storePresenceReported) {
        _storePresenceReported = true;
        unawaited(_reportPresence());
      }
      notifyListeners();
    } catch (_) {
      // The header falls back to the signed-in name.
    }
  }

  Future<void> refreshRecord() async {
    try {
      final record = await _service.account();
      if (_disposed) return;
      _record = record;
      _recordFailed = false;
      if (!_changingDuty) _offDuty = record.offDuty;
      if ((_profile?.storeCourier ?? false) && !_offDuty && !_available && !_storePresenceReported) {
        _storePresenceReported = true;
        unawaited(_reportPresence());
      }
    } catch (_) {
      if (_disposed) return;
      _recordFailed = true;
    }
    notifyListeners();
  }

  /// Starts or stops work. Stopping also stops nearby requests and location
  /// sharing. Returns false, with [error] set, when it was not saved.
  Future<bool> setWorking(bool working) async {
    if (_changingDuty) return false;
    _changingDuty = true;
    _error = null;
    notifyListeners();
    try {
      await _service.setWorking(working);
      _offDuty = !working;
      if (!working) await setAvailable(false);
      if (!_available) {
        _storePresenceReported = (_profile?.storeCourier ?? false) && !_offDuty;
        unawaited(_reportPresence());
      }
      return true;
    } on ApiRequestException catch (error) {
      _error = error.message;
      return false;
    } catch (_) {
      _error = 'تعذر حفظ حالة العمل. تحقق من الإنترنت.';
      return false;
    } finally {
      _changingDuty = false;
      if (!_disposed) notifyListeners();
    }
  }

  Future<void> saveProfile(CourierProfile profile) async {
    final store = _profiles;
    if (store == null) return;
    await store.save(profile);
    _profile = profile;
    if (!_disposed) notifyListeners();
  }

  Future<void> refreshVolt() async {
    final load = _voltLoader;
    if (load == null) return;
    try {
      final trips = await load();
      if (_disposed) return;
      _voltRequests = trips
          .where(
            (trip) => const {
              'requested',
              'quoted',
              'cart',
              'awaiting_payment',
              'ready',
              'with_courier',
            }.contains(trip.state),
          )
          .toList();
      notifyListeners();
    } catch (_) {
      // Checked again with the next task refresh.
    }
  }

  Future<void> refreshTasks() async {
    unawaited(refreshVolt());
    try {
      final tasks = await _service.activeTasks();
      if (_disposed) return;
      final finished = _tasks.any(
        (old) => !tasks.any((task) => task.id == old.id),
      );
      _tasks = tasks;
      if (finished) unawaited(refreshEarnings());
      _tasksError = null;
      if (_available && tasks.isNotEmpty) {
        // A courier carrying an order takes no new nearby requests; they
        // come back on their own once it is delivered.
        await setAvailable(false, remember: false);
      } else if (tasks.isEmpty && _wantsAvailable && !_available) {
        unawaited(_comeBack());
      }
      // After the nearby sharing stops, so one location service runs.
      if (!_disposed) _syncTripSharing();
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

  Future<void> checkInbox() => _checkInbox();

  Future<void> _checkInbox() async {
    final asked = ++_inboxAsked;
    try {
      final inbox = await _service.dispatchInbox();
      // A slow answer must not undo a newer one: a request missing from it
      // would look as if another courier had taken it.
      if (_disposed || asked < _inboxShown) return;
      _inboxShown = asked;
      _nearbyEnabled = inbox.enabled;
      _requests = inbox.requests
          .where((request) => !_closed.containsKey(request.id))
          .toList();
      for (final request in _requests) {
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
      // With an order in hand the others wait until it is delivered.
      _requests = assigned
          ? const []
          : _requests.where((item) => item.id != request.id).toList();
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

  /// Reads the courier's last choice, then the orders they carry: a courier
  /// who left the app available is available again when it opens.
  Future<void> _resumeWanted() async {
    _wantsAvailable = await _wantedAvailable();
    await refreshTasks();
  }

  /// Turns availability back on without the courier asking, quietly: a
  /// missing location only waits for the next try.
  Future<void> _comeBack() async {
    if (_disposed || _switching || _available || _offDuty) return;
    await setAvailable(true, remember: false, quiet: true);
  }

  /// Turns nearby requests on or off. [remember] keeps the choice on the
  /// phone (the courier's own taps); [quiet] hides a failure to start.
  Future<void> setAvailable(
    bool value, {
    bool remember = true,
    bool quiet = false,
  }) async {
    if (remember && value != _wantsAvailable) {
      _wantsAvailable = value;
      unawaited(_rememberAvailable(value));
    }
    if (_switching || value == _available) return;
    if (value && _offDuty && !await setWorking(true)) return;
    // With an order in hand the choice is kept, and nearby requests start
    // once it is delivered.
    if (value && hasActiveTask) return;
    _switching = true;
    _error = null;
    notifyListeners();
    try {
      if (value) {
        await _permission();
        final first = Completer<Position>();
        void take(Position? position) {
          if (position != null &&
              !first.isCompleted &&
              position.accuracy <= maxAccuracyMeters) {
            first.complete(position);
          }
        }

        _follow(onPosition: take);
        // Whichever comes first: the live positions or the phone's own.
        unawaited(_quickPosition().then(take, onError: (_) {}));
        final position = await first.future.timeout(
          const Duration(seconds: 40),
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
      final msg = error is ApiRequestException ? error.message : '';
      if (msg.contains('خدمة الموقع') || msg.contains('بالوصول إلى موقعك')) {
        unawaited(_reportPresence());
      }
      if (!quiet) {
        _error =
            error is ApiRequestException &&
                AppErrorMessages.isSafeArabicUserMessage(error.message)
            ? error.message
            : AppErrorMessages.friendly(error);
      }
    } finally {
      _switching = false;
      if (!_disposed) notifyListeners();
    }
  }

  static Future<void> _ensurePermission() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const ApiRequestException(
        'خدمة الموقع متوقفة. فعّل GPS ثم حاول مرة أخرى.',
      );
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
      // The location service keeps sending positions with the screen off,
      // where the renewal timer can be held back: renew from them too.
      final shared = _lastShared;
      if (shared != null && DateTime.now().difference(shared) >= _renewEvery) {
        unawaited(_renewShare());
      }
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
    if (!_available || position == null || _renewing) return;
    if (position.accuracy > maxAccuracyMeters) return;
    _renewing = true;
    try {
      await _share(position);
      if (!_disposed) notifyListeners();
    } catch (_) {
      // Kept available; the next renewal tries again.
    } finally {
      _renewing = false;
    }
  }

  Future<void> _share(Position position) async {
    await _service.setAvailable(
      available: true,
      latitude: position.latitude,
      longitude: position.longitude,
      accuracy: position.accuracy,
      speed: position.speed,
      heading: position.heading,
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
        : defaultTargetPlatform == TargetPlatform.iOS
        // Keeps updates coming with the screen locked; iOS shows the blue
        // location bar meanwhile. Needs the "location" background mode.
        ? AppleSettings(
            accuracy: LocationAccuracy.high,
            activityType: ActivityType.otherNavigation,
            distanceFilter: 0,
            pauseLocationUpdatesAutomatically: false,
            showBackgroundLocationIndicator: true,
            allowBackgroundLocationUpdates: true,
          )
        : const LocationSettings(accuracy: LocationAccuracy.high);
    return Geolocator.getPositionStream(locationSettings: settings);
  }

  /// The order whose trip is shared now, if any.
  @visibleForTesting
  String? get tripOrderId => _tripOrderId;

  /// While the courier carries an order, their position is sent every
  /// [tripShareEvery] so the store and the customer can follow them.
  void _syncTripSharing() {
    final orderId = _tasks.isEmpty ? null : _tasks.first.id;
    if (orderId == _tripOrderId) return;
    _stopTrip();
    if (orderId == null) return;
    _tripOrderId = orderId;
    unawaited(_startTrip(orderId));
  }

  Future<void> _startTrip(String orderId) async {
    try {
      await _permission();
    } catch (_) {
      // Without the location the trip is simply not shown on a map.
      return;
    }
    if (_disposed || _tripOrderId != orderId) return;
    _tripSubscription = _tripPositions().listen(
      (position) => unawaited(_sendTrip(orderId, position)),
      onError: (_) {},
    );
  }

  Future<void> _sendTrip(String orderId, Position position) async {
    _lastPosition = position;
    if (_tripSending || _tripOrderId != orderId) return;
    if (position.accuracy > maxAccuracyMeters) return;
    final last = _tripSentAt;
    if (last != null && DateTime.now().difference(last) < tripShareEvery) {
      return;
    }
    _tripSending = true;
    try {
      await _service.shareTripLocation(
        orderId,
        latitude: position.latitude,
        longitude: position.longitude,
      );
      _tripSentAt = DateTime.now();
    } catch (_) {
      // The next position tries again.
    } finally {
      _tripSending = false;
    }
  }

  void _stopTrip() {
    _tripSubscription?.cancel();
    _tripSubscription = null;
    _tripOrderId = null;
    _tripSentAt = null;
  }

  /// Positions while carrying an order, from the same kind of foreground
  /// service, with a notification that says so.
  static Stream<Position> _tripForegroundPositions() {
    final settings = defaultTargetPlatform == TargetPlatform.android
        ? AndroidSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 0,
            intervalDuration: const Duration(seconds: 10),
            foregroundNotificationConfig: const ForegroundNotificationConfig(
              notificationTitle: 'معك طلب من سنجوب',
              notificationText:
                  'نشارك موقعك مع المتجر والعميل حتى تسليم الطلب.',
              notificationIcon: AndroidResource(
                name: 'ic_stat_sangoub_notification',
              ),
              color: Color(0xFFFF5900),
              enableWakeLock: true,
              setOngoing: true,
            ),
          )
        : defaultTargetPlatform == TargetPlatform.iOS
        ? AppleSettings(
            accuracy: LocationAccuracy.high,
            activityType: ActivityType.otherNavigation,
            distanceFilter: 0,
            pauseLocationUpdatesAutomatically: false,
            showBackgroundLocationIndicator: true,
            allowBackgroundLocationUpdates: true,
          )
        : const LocationSettings(accuracy: LocationAccuracy.high);
    return Geolocator.getPositionStream(locationSettings: settings);
  }

  Future<void> pickUp(CourierTask task, String storeId) =>
      _service.pickUp(task.id, storeId);

  Future<void> depart(CourierTask task) => _service.depart(task.id);

  Future<String> handoverCode(CourierTask task, String storeId) =>
      _service.handoverCode(task.id, storeId);

  Future<void> deliver(
    CourierTask task, {
    required String code,
    String? transferReference,
    String? transferReceipt,
  }) async {
    await _service.deliver(
      task.id,
      code: code,
      collectedAmount: task.amountToCollect,
      transferReference: transferReference,
      transferReceipt: transferReceipt,
    );
    unawaited(refreshEarnings());
  }

  /// Stops sharing before the courier signs out.
  Future<void> stop() async {
    _stopFollowing();
    _stopTrip();
    // Signing out forgets the choice, so the next account starts off.
    _wantsAvailable = false;
    unawaited(_rememberAvailable(false));
    _presenceTimer?.cancel();
    _presenceTimer = null;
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
    _stopTrip();
    _inboxTimer?.cancel();
    _tasksTimer?.cancel();
    _presenceTimer?.cancel();
    super.dispose();
  }
}
