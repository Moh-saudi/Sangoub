enum NotificationDestinationKind {
  none,
  order,
  offers,
  store,
  product,
  appUpdate,

  /// A courier's order, or the courier's tasks when no order is named.
  courierTask,
}

class NotificationDestination {
  const NotificationDestination(this.kind, [this.id]);

  final NotificationDestinationKind kind;
  final String? id;

  static NotificationDestination resolve(
    String? screen,
    String? targetId, {
    bool legacyOrder = false,
  }) {
    final target = screen?.trim() ?? '';
    final id = targetId?.trim() ?? '';
    if (target == 'offers') {
      return const NotificationDestination(NotificationDestinationKind.offers);
    }
    if (target == 'app_update') {
      return const NotificationDestination(
        NotificationDestinationKind.appUpdate,
      );
    }
    if (target == 'courier-tasks') {
      return NotificationDestination(
        NotificationDestinationKind.courierTask,
        id.isEmpty ? null : id,
      );
    }
    if (id.isEmpty) {
      return const NotificationDestination(NotificationDestinationKind.none);
    }
    switch (target) {
      case 'track':
      case 'orders':
        return NotificationDestination(NotificationDestinationKind.order, id);
      case 'store':
        return NotificationDestination(NotificationDestinationKind.store, id);
      case 'product':
        return NotificationDestination(NotificationDestinationKind.product, id);
      case '':
        if (legacyOrder) {
          return NotificationDestination(NotificationDestinationKind.order, id);
        }
    }
    return const NotificationDestination(NotificationDestinationKind.none);
  }
}
