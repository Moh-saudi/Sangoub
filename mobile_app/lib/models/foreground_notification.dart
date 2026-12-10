import 'notification_tap.dart';

class ForegroundNotification {
  const ForegroundNotification({
    required this.title,
    required this.body,
    required this.tap,
    this.isPreview = false,
  });
  final String title;
  final String body;
  final NotificationTap tap;
  final bool isPreview;
}
