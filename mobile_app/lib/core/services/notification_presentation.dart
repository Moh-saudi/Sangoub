import 'package:flutter/material.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class NotificationPresentation {
  static const icon = 'ic_stat_sangoub_notification';
  static const sound = 'sangoub_chime';
  static const orderChannel = AndroidNotificationChannel(
    'sangoub_orders_v1',
    'تحديثات الطلبات',
    description: 'حالة الطلب والتوصيل والسداد',
    importance: Importance.high,
    sound: RawResourceAndroidNotificationSound(sound),
    playSound: true,
    enableVibration: true,
    showBadge: true,
  );
  static const offerChannel = AndroidNotificationChannel(
    'sangoub_offers_v1',
    'العروض وأخبار سنجوب',
    description: 'العروض والمتاجر والأصناف الجديدة',
    importance: Importance.defaultImportance,
    sound: RawResourceAndroidNotificationSound(sound),
    playSound: true,
    enableVibration: false,
    showBadge: true,
  );

  static bool isPromotion(String? type) => type == 'promo' || type == 'general';

  static NotificationDetails details({String? type}) {
    final channel = isPromotion(type) ? offerChannel : orderChannel;
    return NotificationDetails(
      android: AndroidNotificationDetails(
        channel.id,
        channel.name,
        channelDescription: channel.description,
        icon: icon,
        importance: channel.importance,
        priority: isPromotion(type) ? Priority.defaultPriority : Priority.high,
        sound: const RawResourceAndroidNotificationSound(sound),
        playSound: true,
        enableVibration: !isPromotion(type),
        visibility: NotificationVisibility.private,
        color: const Color(0xFFFF5900),
        onlyAlertOnce: true,
      ),
      iOS: const DarwinNotificationDetails(
        presentAlert: true,
        presentBadge: true,
        presentSound: true,
        sound: '$sound.wav',
      ),
    );
  }
}
