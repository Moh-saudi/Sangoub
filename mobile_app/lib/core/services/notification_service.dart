import 'dart:async';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import '../../models/notification_tap.dart';
import '../../models/foreground_notification.dart';
import 'api_service.dart';
import 'notification_presentation.dart';
import 'notification_device_binding.dart';
import 'notification_tap_queue.dart';
import 'notification_chime_gate.dart';
import 'courier_ring_notification.dart';
import 'fcm_debug_probe.dart';
import 'package:uuid/uuid.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'supabase_service.dart';

@pragma('vm:entry-point')
Future<void> _firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  // Notification payloads are displayed by the OS in the background. A
  // request a courier must answer comes as data and rings until answered.
  // No UI, account data or notification text is logged from this isolate.
  try {
    if (CourierRingNotification.isClosed(message.data)) {
      // An iPhone shows this message itself, in place of the offer.
      if (defaultTargetPlatform == TargetPlatform.android) {
        await CourierRingNotification.closeInBackground(message.data);
      }
      return;
    }
    if (!CourierRingNotification.isRing(message.data)) return;
    await CourierRingNotification.showInBackground(message.data);
  } catch (_) {
    // The request still waits in the courier's app.
  }
}

class NotificationService with WidgetsBindingObserver {
  NotificationService._();

  /// General announcements (offers, news) for phones that have not signed in.
  /// A signed-in phone is registered to its account instead, so it leaves
  /// this topic and never receives the same announcement twice.
  static const guestTopic = 'sangoub_guests';
  static final NotificationService instance = NotificationService._();
  static final _inboxUpdates = StreamController<void>.broadcast();
  static Stream<void> get inboxUpdates => _inboxUpdates.stream;
  static final _closedOffers =
      StreamController<Map<String, dynamic>>.broadcast();

  /// Offers that are over while the app is open: another courier took the
  /// order, or it was cancelled.
  static Stream<Map<String, dynamic>> get closedOffers => _closedOffers.stream;
  static final _foregroundBanners =
      StreamController<ForegroundNotification>.broadcast();
  static Stream<ForegroundNotification> get foregroundBanners =>
      _foregroundBanners.stream;
  AudioPlayer? _chime;
  late final _chimeGate = NotificationChimeGate(
    currentOwner: () => SupabaseService().currentUser?.id,
    permitted: () async =>
        (await _fcm.getNotificationSettings()).authorizationStatus ==
        AuthorizationStatus.authorized,
    configure: _configureChime,
    stop: () => _chime?.stop() ?? Future.value(),
    play: () => _chime!.play(AssetSource('sounds/sangoub_chime.wav')),
  );
  bool _foreground = true;

  FirebaseMessaging get _fcm => FirebaseMessaging.instance;
  final _localNotifications = FlutterLocalNotificationsPlugin();
  final _taps = NotificationTapQueue();
  final _delivered = <String>{};
  final _debugProbe = FcmDebugProbe();
  StreamSubscription<RemoteMessage>? _foregroundSubscription;
  StreamSubscription<RemoteMessage>? _openedSubscription;
  StreamSubscription<String>? _tokenRefreshSubscription;
  Future<void>? _initializing;
  bool _localReady = false;
  bool _androidPermissionRequested = false;
  final _binding = NotificationDeviceBinding();

  bool get _isAndroid =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  bool get _isIos => !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

  /// The platform name the server accepts: android, ios or web, in lower
  /// case. TargetPlatform.iOS.name is "iOS", which the server rejected, so
  /// no iPhone was ever registered for notifications.
  String get _platformName =>
      kIsWeb ? 'web' : defaultTargetPlatform.name.toLowerCase();

  /// iOS gives an FCM token only after Apple's push token has arrived, which
  /// can take a few seconds after launch; asking earlier throws.
  Future<bool> _apnsReady() async {
    for (var attempt = 0; attempt < 10; attempt++) {
      if (await _fcm.getAPNSToken() != null) return true;
      await Future<void>.delayed(const Duration(milliseconds: 500));
    }
    return false;
  }

  Future<NotificationSettings> _ensureNotificationPermission({
    bool forceAndroidPrompt = false,
  }) async {
    var settings = await _fcm.getNotificationSettings();
    if (settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional) {
      return settings;
    }
    final shouldRequest =
        settings.authorizationStatus == AuthorizationStatus.notDetermined ||
        (_isAndroid && (forceAndroidPrompt || !_androidPermissionRequested));
    if (shouldRequest) {
      if (_isAndroid) _androidPermissionRequested = true;
      settings = await _fcm.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
    }
    return settings;
  }

  Future<void> initialize() {
    if (kIsWeb || _localReady) return Future.value();
    return _initializing ??= _initialize().whenComplete(
      () => _initializing = null,
    );
  }

  static const _nativeTaps = MethodChannel('sangoub/notification_taps');

  /// Receives tapped notifications straight from the iPhone app. The messaging
  /// plugin loses taps when iOS starts the app or its own setup runs late; a
  /// tap both report is opened once, by its message id.
  Future<void> _listenForNativeTaps() async {
    if (!_isIos) return;
    _nativeTaps.setMethodCallHandler((call) async {
      if (call.method == 'tapped') _receiveNativeTap(call.arguments);
    });
    try {
      final waiting = await _nativeTaps.invokeListMethod<Object?>('listen');
      waiting?.forEach(_receiveNativeTap);
    } catch (error) {
      debugPrint('Notification taps unavailable: ${error.runtimeType}');
    }
  }

  void _receiveNativeTap(Object? value) {
    final tap = NotificationTap.fromNative(value);
    if (tap == null) return;
    _inboxUpdates.add(null);
    _taps.add(tap);
  }

  Future<void> _initialize() async {
    await _listenForNativeTaps();
    await _localNotifications.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings(NotificationPresentation.icon),
        iOS: DarwinInitializationSettings(
          requestAlertPermission: false,
          requestBadgePermission: false,
          requestSoundPermission: false,
        ),
      ),
      onDidReceiveNotificationResponse: (response) =>
          _receiveLocalTap(response.payload),
    );
    final android = _localNotifications
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    await android?.createNotificationChannel(
      NotificationPresentation.orderChannel,
    );
    await android?.createNotificationChannel(
      NotificationPresentation.offerChannel,
    );
    await android?.createNotificationChannel(
      NotificationPresentation.courierChannel,
    );
    await android?.createNotificationChannel(
      NotificationPresentation.silentChannel,
    );
    await android?.createNotificationChannel(CourierRingNotification.channel);
    final localLaunch = await _localNotifications
        .getNotificationAppLaunchDetails();
    if (localLaunch?.didNotificationLaunchApp == true) {
      _receiveLocalTap(localLaunch?.notificationResponse?.payload);
    }
    WidgetsBinding.instance.addObserver(this);
    _localReady = true;

    try {
      // The app displays one floating foreground banner; the OS handles background delivery.
      await _fcm.setForegroundNotificationPresentationOptions(
        alert: false,
        badge: false,
        sound: false,
      );
      FirebaseMessaging.onBackgroundMessage(
        _firebaseMessagingBackgroundHandler,
      );
      await _foregroundSubscription?.cancel();
      _foregroundSubscription = FirebaseMessaging.onMessage.listen((message) {
        if (CourierRingNotification.isClosed(message.data) &&
            message.data['userId'] == SupabaseService().currentUser?.id) {
          _closedOffers.add(message.data);
        }
        _inboxUpdates.add(null);
        unawaited(_showForeground(message));
      });
      await _openedSubscription?.cancel();
      _openedSubscription = FirebaseMessaging.onMessageOpenedApp.listen(
        _receiveRemoteTap,
      );
      // Never let a phone that does not answer hold up the rest.
      final initial = await _fcm.getInitialMessage().timeout(
        const Duration(seconds: 10),
        onTimeout: () => null,
      );
      if (initial != null) _receiveRemoteTap(initial);
    } catch (error) {
      debugPrint('FCM initialization unavailable: ${error.runtimeType}');
    }
    unawaited(subscribeGuest());
  }

  /// Asks for notification permission without an account and joins the
  /// general announcements topic.
  Future<void> subscribeGuest() async {
    if (kIsWeb) return;
    try {
      if (SupabaseService().currentUser != null) return;
      final settings = await _ensureNotificationPermission();
      if (settings.authorizationStatus != AuthorizationStatus.authorized &&
          settings.authorizationStatus != AuthorizationStatus.provisional) {
        return;
      }
      if (SupabaseService().currentUser != null) return;
      await _fcm.subscribeToTopic(guestTopic);
    } catch (error) {
      debugPrint('Guest notifications unavailable: ${error.runtimeType}');
    }
  }

  Future<void> _leaveGuestTopic() async {
    try {
      await _fcm.unsubscribeFromTopic(guestTopic);
    } catch (error) {
      debugPrint('Guest topic leave failed: ${error.runtimeType}');
    }
  }

  void attachCustomerShell(
    Object owner,
    Future<void> Function(NotificationTap) handler,
  ) => _taps.attach(owner, handler);
  void detachCustomerShell(Object owner) => _taps.detach(owner);

  void _receiveRemoteTap(RemoteMessage message) {
    _inboxUpdates.add(null);
    _taps.add(
      NotificationTap.fromData(message.data, messageId: message.messageId),
    );
  }

  void _receiveLocalTap(String? payload) {
    _inboxUpdates.add(null);
    final tap = NotificationTap.decode(payload);
    if (tap != null) _taps.add(tap);
  }

  Future<void> _showForeground(RemoteMessage message) async {
    if (kDebugMode &&
        message.notification != null &&
        _debugProbe.consume(
          title: message.notification!.title,
          now: DateTime.now(),
          accountBound: message.data['userId'] != null,
        )) {
      await _presentBanner(
        ForegroundNotification(
          title: message.notification!.title!,
          body: message.notification!.body ?? '',
          isPreview: true,
          tap: NotificationTap(screen: 'inbox', messageId: message.messageId),
        ),
      );
      return;
    }
    final owner = SupabaseService().currentUser?.id;
    if (owner == null &&
        message.notification != null &&
        message.data['audience'] == 'guests') {
      await _presentBanner(
        ForegroundNotification(
          title: message.notification!.title ?? 'إشعارات سنجوب',
          body: message.notification!.body ?? '',
          tap: NotificationTap.fromData(
            message.data,
            messageId: message.messageId,
          ),
        ),
      );
      return;
    }
    // Devices are registered to accounts. A delayed message for an old account
    // must not expose its contents to a guest in the foreground.
    if (owner == null || message.notification == null) return;
    if (!await _deviceEnabled(owner) ||
        SupabaseService().currentUser?.id != owner) {
      return;
    }
    if (message.data['userId'] is String && message.data['userId'] != owner) {
      return;
    }
    // The courier screen rings and shows nearby requests itself.
    if (message.data['nearbyRequest'] == 'true') return;
    final id = message.messageId;
    if (id != null && !_delivered.add(id)) return;
    if (_delivered.length > 64) _delivered.remove(_delivered.first);
    final tap = NotificationTap.fromData(
      message.data,
      messageId: id,
      ownerId: owner,
    );
    // Courier work rings with the courier call from the courier screen.
    final courierWork = message.data['screen'] == 'courier-tasks';
    try {
      await _presentBanner(
        chime: !courierWork,
        ForegroundNotification(
          title: message.notification!.title ?? 'إشعارات سنجوب',
          body: message.notification!.body ?? '',
          tap: tap.isSupported
              ? tap
              : NotificationTap(
                  screen: 'inbox',
                  messageId: tap.messageId,
                  ownerId: owner,
                ),
        ),
      );
    } catch (error) {
      if (id != null) _delivered.remove(id);
      debugPrint('Foreground notification failed: ${error.runtimeType}');
    }
  }

  void openBanner(ForegroundNotification notification) =>
      _taps.add(notification.tap);

  Future<void> _presentBanner(
    ForegroundNotification notification, {
    bool chime = true,
  }) async {
    if (!_foreground) return;
    _foregroundBanners.add(notification);
    if (!chime) return;
    try {
      final owner =
          notification.tap.ownerId ?? SupabaseService().currentUser?.id;
      if (owner != null && await isMuted(owner)) return;
      await _chimeGate.request(ownerId: notification.tap.ownerId);
    } catch (error) {
      debugPrint('Notification chime unavailable: ${error.runtimeType}');
    }
  }

  Future<void> _configureChime() async {
    final player = _chime ??= AudioPlayer();
    await player.setAudioContext(
      AudioContext(
        android: const AudioContextAndroid(
          usageType: AndroidUsageType.notification,
          contentType: AndroidContentType.sonification,
          audioFocus: AndroidAudioFocus.gainTransientMayDuck,
        ),
        iOS: AudioContextIOS(category: AVAudioSessionCategory.ambient),
      ),
    );
  }

  static int _notificationId(String key) {
    var hash = 0x811c9dc5;
    for (final value in key.codeUnits) {
      hash = ((hash ^ value) * 0x01000193) & 0x7fffffff;
    }
    return hash;
  }

  Future<T> _tokenWork<T>(Future<T> Function() action) {
    return _binding.serialize(action);
  }

  bool _ownsToken(String uid, int epoch) =>
      _binding.isCurrent(uid, epoch) &&
      SupabaseService().currentUser?.id == uid;

  Future<String?> syncTokenWithUser(
    String uid, {
    bool forceAndroidPrompt = false,
  }) {
    if (kIsWeb || SupabaseService().currentUser?.id != uid) {
      return Future.value(null);
    }
    return _binding.sync(
      uid,
      (epoch) => _syncToken(uid, epoch, forceAndroidPrompt: forceAndroidPrompt),
    );
  }

  /// Whether this phone gets the account's notifications with the app
  /// closed: allowed by the phone and registered with the server. Asks for
  /// the permission when the phone has not asked yet. Null when unknown.
  Future<bool?> pushReady(String uid) async {
    if (kIsWeb) return null;
    try {
      final status = (await _fcm.getNotificationSettings()).authorizationStatus;
      if (status == AuthorizationStatus.denied &&
          (!_isAndroid || _androidPermissionRequested)) {
        return false;
      }
      return await syncTokenWithUser(uid) != null;
    } catch (_) {
      return null;
    }
  }

  Future<bool> _deviceEnabled(String owner) async =>
      (await SharedPreferences.getInstance()).getBool(
        'notifications_enabled_$owner',
      ) ??
      true;

  Future<void> _registerToken(String uid, String token) async =>
      ApiService().registerNotificationToken(
        token,
        _platformName,
        expectedUserId: uid,
        muted: await isMuted(uid),
      );

  /// Whether this account's notifications arrive on this phone without a
  /// sound.
  Future<bool> isMuted(String owner) async =>
      (await SharedPreferences.getInstance()).getBool(
        'notifications_muted_$owner',
      ) ??
      false;

  /// Mutes or unmutes this phone. With the app closed the server chooses the
  /// sound, so the choice is kept only once the server has it.
  Future<bool> setMuted(String owner, bool muted) async {
    if (SupabaseService().currentUser?.id != owner) return false;
    final preferences = await SharedPreferences.getInstance();
    final before = preferences.getBool('notifications_muted_$owner') ?? false;
    await preferences.setBool('notifications_muted_$owner', muted);
    // A phone that is off tells the server when it is turned on again.
    if (!await _deviceEnabled(owner)) return true;
    try {
      await _tokenWork(() async {
        if (SupabaseService().currentUser?.id != owner) {
          throw StateError('Account changed.');
        }
        if (_isIos && !await _apnsReady()) throw StateError('No push token.');
        final token = await _fcm.getToken();
        if (token == null || token.isEmpty) throw StateError('No push token.');
        await _registerToken(owner, token);
      });
      return true;
    } catch (error) {
      debugPrint('Mute not saved: ${error.runtimeType}');
      await preferences.setBool('notifications_muted_$owner', before);
      return false;
    }
  }

  Future<bool> setDeviceNotificationsEnabled(String owner, bool enabled) async {
    if (SupabaseService().currentUser?.id != owner) return false;
    final preferences = await SharedPreferences.getInstance();
    if (SupabaseService().currentUser?.id != owner) return false;
    await preferences.setBool('notifications_enabled_$owner', enabled);
    if (SupabaseService().currentUser?.id != owner) return false;
    if (!enabled) {
      await unregisterCurrentDeviceToken();
      return SupabaseService().currentUser?.id == owner;
    }
    return await syncTokenWithUser(owner, forceAndroidPrompt: true) != null;
  }

  Future<String?> _syncToken(
    String uid,
    int epoch, {
    bool forceAndroidPrompt = false,
  }) async {
    try {
      if (!await _deviceEnabled(uid)) return null;
      if (!_ownsToken(uid, epoch)) return null;
      final settings = await _ensureNotificationPermission(
        forceAndroidPrompt: forceAndroidPrompt,
      );
      if (!_ownsToken(uid, epoch) ||
          (settings.authorizationStatus != AuthorizationStatus.authorized &&
              settings.authorizationStatus !=
                  AuthorizationStatus.provisional)) {
        return null;
      }
      if (_isIos && !await _apnsReady()) return null;
      final token = await _fcm.getToken();
      if (!_ownsToken(uid, epoch) || token == null || token.isEmpty) {
        return null;
      }
      await _registerToken(uid, token);
      if (!_ownsToken(uid, epoch)) return null;
      unawaited(_leaveGuestTopic());
      await _tokenRefreshSubscription?.cancel();
      if (!_ownsToken(uid, epoch)) return null;
      _tokenRefreshSubscription = _fcm.onTokenRefresh.listen((newToken) {
        unawaited(
          _tokenWork(() async {
            if (!_ownsToken(uid, epoch)) return;
            try {
              await _registerToken(uid, newToken);
            } catch (error) {
              debugPrint('FCM token refresh failed: ${error.runtimeType}');
            }
          }),
        );
      });
      return token;
    } catch (error) {
      debugPrint('FCM registration failed: ${error.runtimeType}');
      return null;
    }
  }

  Future<String> permissionStatusName() async {
    if (kIsWeb) return 'unsupported';
    try {
      final owner = SupabaseService().currentUser?.id;
      if (owner != null && !await _deviceEnabled(owner)) return 'disabled';
      return (await _fcm.getNotificationSettings()).authorizationStatus.name;
    } catch (_) {
      return 'unknown';
    }
  }

  Future<void> clearAccountNotifications() async {
    _debugProbe.clear();
    _binding.clear();
    _taps.clear();
    _delivered.clear();
    await _chimeGate.cancel();
    await _tokenRefreshSubscription?.cancel();
    _tokenRefreshSubscription = null;
    if (_localReady) await _localNotifications.cancelAll();
  }

  Future<void> unregisterCurrentDeviceToken() async {
    final uid = SupabaseService().currentUser?.id;
    await clearAccountNotifications();
    if (kIsWeb) return;
    await _tokenWork(() async {
      if (SupabaseService().currentUser?.id != uid) return;
      try {
        final token = await _fcm.getToken();
        if (token != null && token.isNotEmpty && uid != null) {
          await ApiService().unregisterNotificationToken(
            token,
            expectedUserId: uid,
          );
        }
      } finally {
        // Invalidate the old token even when the server cannot be reached.
        if (SupabaseService().currentUser?.id == uid) await _fcm.deleteToken();
      }
    });
  }

  /// After sign-out the phone goes back to guest announcements.
  Future<void> rejoinGuestAfterSignOut() => subscribeGuest();

  Future<void> showOrderStageAlert({
    required String orderId,
    required String title,
    required String body,
  }) async {
    final owner = SupabaseService().currentUser?.id;
    if (owner == null) return;
    if (!await _deviceEnabled(owner) ||
        SupabaseService().currentUser?.id != owner) {
      return;
    }
    if (_foreground) {
      await _presentBanner(
        ForegroundNotification(
          title: title,
          body: body,
          tap: NotificationTap(
            screen: 'track',
            targetId: orderId,
            ownerId: owner,
          ),
        ),
      );
      return;
    }
    if (kIsWeb) return;
    await _localNotifications.show(
      _notificationId(orderId),
      title,
      body,
      NotificationPresentation.details(muted: await isMuted(owner)),
      payload: NotificationTap(
        screen: 'track',
        targetId: orderId,
        ownerId: owner,
      ).encode(),
    );
  }

  /// Local-only preview: no account registration, inbox row, order or FCM send.
  Future<({String title, String token})> startFcmDebugProbe() async {
    if (!kDebugMode) throw UnsupportedError('Debug only');
    final owner = SupabaseService().currentUser?.id;
    await initialize();
    final settings = await _fcm.getNotificationSettings();
    if (settings.authorizationStatus != AuthorizationStatus.authorized) {
      throw StateError('فعّل إذن الإشعارات أولاً.');
    }
    final token = await _fcm.getToken();
    if (owner != SupabaseService().currentUser?.id ||
        token == null ||
        !_foreground) {
      throw StateError('تعذر بدء اختبار Firebase.');
    }
    return (
      title: _debugProbe.arm(const Uuid().v4(), DateTime.now()),
      token: token,
    );
  }

  /// Local-only preview: no account registration, inbox row, order or FCM send.
  Future<bool> previewStoreOnThisDevice({
    required String storeId,
    required String storeName,
  }) async {
    if (!kDebugMode || storeId.isEmpty || storeName.isEmpty) return false;
    await initialize();
    await _presentBanner(
      ForegroundNotification(
        title: storeName,
        body: 'معاينة فتح صفحة هذا المتجر من التنبيه.',
        isPreview: true,
        tap: NotificationTap(
          screen: 'store',
          targetId: storeId,
          messageId: 'store-preview-${DateTime.now().microsecondsSinceEpoch}',
        ),
      ),
    );
    return true;
  }

  Future<bool> previewOnThisDevice({bool system = false}) async {
    if (!kDebugMode) return false;
    await initialize();
    if (!system) {
      await _presentBanner(
        ForegroundNotification(
          title: 'تنبيهاتك تصلك هنا',
          body: 'معاينة الشريط العلوي للطلبات والعروض. اضغط لفتح الإشعارات.',
          tap: NotificationTap(
            screen: 'inbox',
            messageId:
                'banner-preview-${DateTime.now().microsecondsSinceEpoch}',
          ),
          isPreview: true,
        ),
      );
      return true;
    }
    final android = _localNotifications
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    final ios = _localNotifications
        .resolvePlatformSpecificImplementation<
          IOSFlutterLocalNotificationsPlugin
        >();
    final allowed =
        await android?.requestNotificationsPermission() ??
        await ios?.requestPermissions(alert: true, badge: true, sound: true) ??
        false;
    if (!allowed) return false;
    await _localNotifications.show(
      71001,
      'سنجوب - معاينة الإشعار',
      'اختبار محلي لصوت الإشعارات وشكلها على هذا الجهاز.',
      NotificationPresentation.details(),
      payload: NotificationTap(
        screen: 'inbox',
        messageId: 'local-preview-${DateTime.now().microsecondsSinceEpoch}',
      ).encode(),
    );
    return true;
  }

  DateTime? _lastResumeSync;

  /// Registers the device again when the customer returns to the app, so
  /// allowing notifications later in the phone's settings, or a sign-in
  /// race at startup, still ends with this phone linked to the account.
  /// Silences the call-like ring of a courier request.
  Future<void> stopCourierRing() async {
    if (kIsWeb || !_localReady) return;
    try {
      await _localNotifications.cancel(CourierRingNotification.id);
    } catch (_) {}
  }

  void _syncOnResume() {
    final uid = SupabaseService().currentUser?.id;
    if (uid == null) return;
    final now = DateTime.now();
    final last = _lastResumeSync;
    if (last != null && now.difference(last) < const Duration(minutes: 2)) {
      return;
    }
    _lastResumeSync = now;
    unawaited(syncTokenWithUser(uid).catchError((Object _) => null));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    // The courier screen rings in the app itself once it is open.
    if (_foreground) unawaited(stopCourierRing());
    if (_foreground) _syncOnResume();
    if (!_foreground) _debugProbe.clear();
    _taps.setForeground(_foreground);
    unawaited(_chimeGate.setForeground(_foreground).catchError((Object _) {}));
  }
}
