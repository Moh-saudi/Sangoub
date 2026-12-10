import '../../models/notification_destination.dart';
import '../../models/notification_tap.dart';

/// Resolves a tap against the session again after any sign-in interaction.
class NotificationTapRouter {
  NotificationTapRouter({
    required this.currentOwner,
    required this.signIn,
    required this.navigate,
  });
  final String? Function() currentOwner;
  final Future<bool> Function() signIn;
  final Future<void> Function(NotificationTap tap) navigate;

  Future<bool> open(NotificationTap tap) async {
    if (!tap.isSupported) return false;
    final before = currentOwner();
    if (before != null && tap.ownerId != null && before != tap.ownerId) {
      return false;
    }
    final destination = NotificationDestination.resolve(
      tap.screen,
      tap.targetId,
      legacyOrder: true,
    );
    final privateTarget =
        destination.kind == NotificationDestinationKind.order ||
        (tap.isInbox && tap.ownerId != null);
    if (privateTarget && before == null) {
      if (!await signIn()) return false;
    }
    final after = currentOwner();
    if (privateTarget && after == null) return false;
    if (after != null && tap.ownerId != null && after != tap.ownerId) {
      return false;
    }
    await navigate(tap);
    return true;
  }
}
