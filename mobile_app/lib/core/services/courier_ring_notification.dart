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
          autoCancel: true,
          visibility: NotificationVisibility.public,
          color: const Color(0xFFFF5900),
        ),
      );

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
    final plugin = FlutterLocalNotificationsPlugin();
    await plugin.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings(NotificationPresentation.icon),
      ),
    );
    await plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >()
        ?.createNotificationChannel(channel);
    await show(plugin, data);
  }
}
