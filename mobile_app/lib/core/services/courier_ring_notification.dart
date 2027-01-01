import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import '../../models/notification_tap.dart';
import 'notification_presentation.dart';

/// A request a courier must answer within a minute rings like a call until
/// they open it, answer it, or the minute is over, even with the screen
/// locked. The server sends it to Android phones as a data message so the
/// app, not the system, shows it.
class CourierRingNotification {
  CourierRingNotification._();

  /// One request waits for a courier at a time, so one id is enough.
  static const id = 7301;

  /// Android's FLAG_INSISTENT: the sound repeats until the notification is
  /// opened or removed.
  static const _insistent = 4;

  static const channel = AndroidNotificationChannel(
    'sangoub_courier_ring_v1',
    'طلب توصيل بانتظار ردك',
    description: 'يرن باستمرار حتى تفتح الطلب أو تنتهي مهلة الرد',
    importance: Importance.max,
    sound: RawResourceAndroidNotificationSound(
      NotificationPresentation.courierSound,
    ),
    playSound: true,
    enableVibration: true,
    showBadge: true,
  );

  static bool isRing(Map<String, dynamic> data) =>
      data['ring'] == '1' &&
      '${data['title'] ?? ''}'.trim().isNotEmpty &&
      '${data['body'] ?? ''}'.trim().isNotEmpty;

  /// How long the request waits, from the server, at most a few minutes.
  static int timeoutMillis(Map<String, dynamic> data) {
    final seconds = int.tryParse('${data['ringSeconds'] ?? ''}') ?? 60;
    return seconds.clamp(10, 300) * 1000;
  }

  static NotificationDetails details(Map<String, dynamic> data) =>
      NotificationDetails(
        android: AndroidNotificationDetails(
          channel.id,
          channel.name,
          channelDescription: channel.description,
          icon: NotificationPresentation.icon,
          importance: Importance.max,
          priority: Priority.max,
          category: AndroidNotificationCategory.call,
          sound: const RawResourceAndroidNotificationSound(
            NotificationPresentation.courierSound,
          ),
          playSound: true,
          enableVibration: true,
          vibrationPattern: Int64List.fromList([0, 600, 300, 600, 300, 600]),
          additionalFlags: Int32List.fromList([_insistent]),
          timeoutAfter: timeoutMillis(data),
          // Android gives the group back for a shown notification, unlike
          // the payload: it says which orders this ring is about.
          groupKey: _ids(data).isEmpty ? null : _ids(data).join(','),
          autoCancel: true,
          visibility: NotificationVisibility.public,
          color: const Color(0xFFFF5900),
        ),
      );

  static List<String> _ids(Map<String, dynamic> data) => [
    for (final id in '${data['orderIds'] ?? ''}'.split(','))
      if (id.trim().isNotEmpty) id.trim(),
  ];

  /// The server says the offer is over: another courier took the order, or
  /// it was cancelled.
  static bool isClosed(Map<String, dynamic> data) =>
      '${data['dispatchClosed'] ?? ''}'.isNotEmpty;

  /// Whether the ring shown now is about the orders that are over. A late
  /// message must not silence the ring of a newer order.
  static bool endsRing(String? ringOrders, Map<String, dynamic> data) {
    if (!isClosed(data) || data['keepRinging'] == '1') return false;
    final ringing = _ids({'orderIds': ringOrders});
    return ringing.isEmpty || ringing.any(_ids(data).contains);
  }

  static const _closedDetails = NotificationDetails(
    android: AndroidNotificationDetails(
      'sangoub_silent_v1',
      'إشعارات بدون صوت',
      icon: NotificationPresentation.icon,
      playSound: false,
      enableVibration: false,
      silent: true,
      timeoutAfter: 60000,
      visibility: NotificationVisibility.public,
      color: Color(0xFFFF5900),
    ),
  );

  /// Stops the ring and says, without a sound, that the order is taken. A
  /// phone that no longer shows the ring is left alone.
  static Future<void> close(
    FlutterLocalNotificationsPlugin plugin,
    Map<String, dynamic> data,
  ) async {
    final shown = await plugin.getActiveNotifications();
    final ring = shown
        .where((item) => item.id == id && item.channelId == channel.id)
        .firstOrNull;
    if (ring == null || !endsRing(ring.groupKey, data)) return;
    await plugin.cancel(id);
    await plugin.show(
      id,
      '${data['title'] ?? ''}'.trim(),
      '${data['body'] ?? ''}'.trim(),
      _closedDetails,
      payload: NotificationTap.fromData(data).encode(),
    );
  }

  static Future<void> show(
    FlutterLocalNotificationsPlugin plugin,
    Map<String, dynamic> data,
  ) => plugin.show(
    id,
    '${data['title']}'.trim(),
    '${data['body']}'.trim(),
    details(data),
    payload: NotificationTap.fromData(data).encode(),
  );

  /// Shows the ring from the background isolate, where nothing else of the
  /// app is set up.
  static Future<void> showInBackground(Map<String, dynamic> data) async {
    final plugin = await _backgroundPlugin();
    await plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >()
        ?.createNotificationChannel(channel);
    await show(plugin, data);
  }

  static Future<void> closeInBackground(Map<String, dynamic> data) async =>
      close(await _backgroundPlugin(), data);

  static Future<FlutterLocalNotificationsPlugin> _backgroundPlugin() async {
    final plugin = FlutterLocalNotificationsPlugin();
    await plugin.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings(NotificationPresentation.icon),
      ),
    );
    return plugin;
  }
}
