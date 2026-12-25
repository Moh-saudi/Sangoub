import 'dart:convert';
import 'notification_destination.dart';

class NotificationTap {
  const NotificationTap({
    this.screen = '',
    this.targetId = '',
    this.messageId,
    this.ownerId,
  });

  final String screen;
  final String targetId;
  final String? messageId;
  final String? ownerId;

  factory NotificationTap.fromData(
    Map<String, dynamic> data, {
    String? messageId,
    String? ownerId,
  }) {
    final screen = (data['screen'] ?? data['targetScreen'] ?? '')
        .toString()
        .trim();
    final target = (data['targetId'] ?? data['orderId'] ?? '')
        .toString()
        .trim();
    return NotificationTap(
      screen: screen == 'home' || (screen.isEmpty && target.isEmpty)
          ? 'inbox'
          : screen,
      targetId: target,
      messageId: messageId,
      ownerId:
          ownerId ??
          (data['userId'] is String ? data['userId'] as String : null),
    );
  }

  /// A tapped push message as the iPhone app passes it on.
  static NotificationTap? fromNative(Object? value) {
    if (value is! Map) return null;
    final data = value.map((key, item) => MapEntry('$key', item));
    final id = data['gcm.message_id'];
    return NotificationTap.fromData(data, messageId: id is String ? id : null);
  }

  String get key => messageId != null && messageId!.isNotEmpty
      ? 'message:$messageId'
      : 'target:$screen:$targetId:${ownerId ?? ''}';

  bool get isInbox => screen == 'inbox';
  bool get isSupported =>
      isInbox ||
      NotificationDestination.resolve(
            screen,
            targetId,
            legacyOrder: true,
          ).kind !=
          NotificationDestinationKind.none;

  String encode() => jsonEncode({
    'v': 1,
    'screen': screen,
    'targetId': targetId,
    if (messageId != null) 'messageId': messageId,
    if (ownerId != null) 'ownerId': ownerId,
  });

  static NotificationTap? decode(String? payload) {
    if (payload == null || payload.isEmpty || payload.length > 4096) {
      return null;
    }
    try {
      if (payload.startsWith('{')) {
        final data = jsonDecode(payload);
        if (data is! Map ||
            data['v'] != 1 ||
            data['screen'] is! String ||
            data['targetId'] is! String) {
          return null;
        }
        final tap = NotificationTap(
          screen: data['screen'],
          targetId: data['targetId'],
          messageId: data['messageId'] is String ? data['messageId'] : null,
          ownerId: data['ownerId'] is String ? data['ownerId'] : null,
        );
        return tap.isSupported ? tap : null;
      }
      final split = payload.indexOf('|');
      final tap = split < 0
          ? NotificationTap(targetId: payload)
          : NotificationTap(
              screen: payload.substring(0, split),
              targetId: payload.substring(split + 1),
            );
      return tap.isSupported ? tap : null;
    } catch (_) {
      return null;
    }
  }
}
