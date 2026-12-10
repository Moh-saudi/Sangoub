enum CustomerOrderStage {
  received('تم استلام طلبك'),
  preparing('طلبك قيد التجهيز'),
  ready('طلبك جاهز لدى المتجر'),
  withCourier('طلبك مع المندوب'),
  delivered('تم تسليم طلبك'),
  cancelled('تم إلغاء طلبك');

  const CustomerOrderStage(this.label);
  final String label;

  static CustomerOrderStage? _fromCode(Object? code) => switch (code) {
    'received' => received,
    'preparing' => preparing,
    'ready' => ready,
    'picked_up' || 'with_courier' => withCourier,
    'delivered' => delivered,
    'cancelled' || 'canceled' => cancelled,
    _ => null,
  };

  static CustomerOrderStage? _fromLegacyTitle(String title) {
    if (title.startsWith('تم تأكيد طلبك') ||
        title.startsWith('تم استلام طلبك بنجاح') ||
        title.startsWith('تم استلام وتأكيد طلبك')) {
      return received;
    }
    if (title.startsWith('طلبك قيد التجهيز') ||
        title.startsWith('طلبك قيد التحضير')) {
      return preparing;
    }
    if (title.startsWith('طلبك جاهز')) return ready;
    if (title.startsWith('المندوب في الطريق') ||
        title.startsWith('المندوب استلم طلبك') ||
        title.startsWith('الكابتن في الطريق')) {
      return withCourier;
    }
    if (title.startsWith('تم تسليم طلبك') ||
        title.startsWith('تم توصيل الطلب') ||
        title.startsWith('تم توصيل طلبك')) {
      return delivered;
    }
    if (title.startsWith('تم إلغاء الطلب') ||
        title.startsWith('تم إلغاء طلبك')) {
      return cancelled;
    }
    return null;
  }
}

class CustomerNotification {
  const CustomerNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.isRead,
    this.type = 'general',
    this.createdAt,
    this.imageUrl,
    this.targetScreen,
    this.targetId,
    this.orderStage,
    this.orderNumber,
  });

  final String id;
  final String title;
  final String body;
  final bool isRead;
  final String type;
  final DateTime? createdAt;
  final String? imageUrl;
  final String? targetScreen;
  final String? targetId;
  final CustomerOrderStage? orderStage;
  final String? orderNumber;

  (String, CustomerOrderStage)? get orderEvent {
    final stage = orderStage;
    final orderId = targetId;
    return stage == null || orderId == null || orderId.isEmpty
        ? null
        : (orderId, stage);
  }

  factory CustomerNotification.fromMap(Map<String, dynamic> row) {
    final id = row['id'];
    if (id is! String || id.isEmpty || row['is_read'] is! bool) {
      throw const FormatException('Invalid notification record');
    }
    final data = row['data'] is Map ? row['data'] as Map : const {};
    final screen =
        (row['targetScreen'] ??
                row['target_screen'] ??
                data['targetScreen'] ??
                data['screen'])
            ?.toString();
    final orderId = (data['orderId'] ?? data['order_id'])?.toString().trim();
    final title = row['title']?.toString() ?? '';
    final type = row['type']?.toString() ?? 'general';
    final surface = screen?.trim() ?? '';
    final explicitOrder = surface == 'track' || surface == 'orders';
    final explicitTarget = (row['targetId'] ?? data['targetId'])?.toString();
    final identifiedOrder = orderId?.isNotEmpty == true
        ? orderId
        : explicitOrder
        ? explicitTarget?.trim()
        : null;
    final orderStage =
        identifiedOrder?.isNotEmpty != true ||
            !(surface.isEmpty || surface == 'home' || explicitOrder)
        ? null
        : CustomerOrderStage._fromCode(data['customerOrderStage']) ??
              CustomerOrderStage._fromLegacyTitle(title);
    final hasLegacyOrder =
        identifiedOrder?.isNotEmpty == true &&
        (surface.isEmpty ||
            (surface == 'home' && (type == 'order' || orderStage != null)));
    return CustomerNotification(
      id: id,
      title: title,
      body: row['body']?.toString() ?? '',
      isRead: row['is_read'] as bool,
      type: type,
      createdAt: DateTime.tryParse(
        (row['createdAt'] ?? row['created_at'])?.toString() ?? '',
      ),
      imageUrl: (row['imageUrl'] ?? row['image_url'])?.toString(),
      targetScreen: hasLegacyOrder ? 'track' : screen,
      targetId: hasLegacyOrder ? identifiedOrder : explicitTarget ?? orderId,
      orderStage: orderStage,
      orderNumber: data['orderNumber']?.toString().trim(),
    );
  }

  CustomerNotification withReadState(bool read) => CustomerNotification(
    id: id,
    title: title,
    body: body,
    isRead: read,
    type: type,
    createdAt: createdAt,
    imageUrl: imageUrl,
    targetScreen: targetScreen,
    targetId: targetId,
    orderStage: orderStage,
    orderNumber: orderNumber,
  );
}

class NotificationInboxSnapshot {
  NotificationInboxSnapshot.fromMap(Map<String, dynamic> response) {
    final rows = response['notifications'];
    final count = response['unreadCount'];
    if (rows is! List ||
        count is! num ||
        !count.isFinite ||
        count < 0 ||
        count != count.roundToDouble()) {
      throw const FormatException('Invalid notification inbox');
    }
    notifications = List.unmodifiable(
      rows.map((row) {
        if (row is! Map) {
          throw const FormatException('Invalid notification record');
        }
        return CustomerNotification.fromMap(Map<String, dynamic>.from(row));
      }),
    );
    unreadCount = count.toInt();
  }

  late final List<CustomerNotification> notifications;
  late final int unreadCount;
}
