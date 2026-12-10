import 'dart:async';

import 'package:supabase_flutter/supabase_flutter.dart';

import '../../models/order_model.dart';
import '../../models/order_tracking_state.dart';
import 'courier_contact.dart';

/// Reads the same order rows that the operations dashboards update.
class CustomerOrderFeed {
  CustomerOrderFeed(this._client);

  final SupabaseClient _client;
  ({
    String ownerId,
    String orderId,
    String courierId,
    DateTime expiresAt,
    Map<String, dynamic>? row,
  })?
  _cachedCourier;

  static const _columns = '''
    id,customer_id,customer_name,customer_phone,order_number,status,store_id,
    store_ids,restaurant_name,courier_id,courier_name,courier_phone,
    courier_checklist,created_at,ready_at,delivered_at,estimated_delivery,
    subtotal,delivery_fee,discount,tip,included_tax,additional_tax,total_amount,
    delivery_address,delivery_ministry,delivery_floor,delivery_room,
    delivery_lat,delivery_lng,coordinates,payment_method,payment_status,notes,
    client_request_id,picked_up_store_ids,
    stores!orders_store_id_fkey(name,logo,logo_url,latitude,longitude),
    order_items(id,product_id,product_name,store_id,price,quantity,extra_price,
      selected_options,notes,product:products!order_items_product_id_fkey(image_url))
  ''';

  bool _legacyReceiptColumn = false;

  void Function() subscribe(
    String ownerId,
    void Function() refresh, {
    String? orderId,
  }) {
    final channel = _client.channel(
      'customer:orders:$ownerId:${orderId ?? 'list'}',
    );
    final filter = PostgresChangeFilter(
      type: PostgresChangeFilterType.eq,
      column: 'customer_id',
      value: ownerId,
    );
    for (final event in [
      PostgresChangeEvent.insert,
      PostgresChangeEvent.update,
    ]) {
      channel.onPostgresChanges(
        event: event,
        schema: 'public',
        table: 'orders',
        filter: filter,
        callback: (payload) {
          if (orderId == null || payload.newRecord['id'] == orderId) refresh();
        },
      );
    }
    channel.subscribe();
    return () => unawaited(_client.removeChannel(channel));
  }

  Future<T> _readOrders<T>(
    String ownerId,
    Future<T> Function(PostgrestFilterBuilder<PostgrestList>) read,
  ) async {
    PostgrestFilterBuilder<PostgrestList> query(String receiptColumn) => _client
        .from('orders')
        .select('$_columns,$receiptColumn')
        .eq('customer_id', ownerId);
    if (!_legacyReceiptColumn) {
      try {
        return await read(query('has_payment_receipt'));
      } on PostgrestException catch (error) {
        // maybeSingle wraps the database error in the HTTP 400 message.
        final missingReceiptFlag =
            error.message.contains('has_payment_receipt') &&
            (error.code == '42703' ||
                (error.code == '400' &&
                    error.message.contains('does not exist')));
        if (!missingReceiptFlag) rethrow;
        _legacyReceiptColumn = true;
      }
    }
    return read(query('receipt_url'));
  }

  Future<List<OrderModel>> load(String ownerId) async {
    final rows = await _readOrders(
      ownerId,
      (orders) => orders
          .order('created_at', ascending: false)
          .limit(100)
          .timeout(const Duration(seconds: 12)),
    );
    return rows.map((row) => _mapOrder(row, ownerId)).toList();
  }

  Future<OrderModel?> find(String ownerId, String orderId) async {
    if (!RegExp(
      r'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',
      caseSensitive: false,
    ).hasMatch(orderId)) {
      return null;
    }
    final row = await _readOrders(
      ownerId,
      (orders) => orders
          .eq('id', orderId)
          .maybeSingle()
          .timeout(const Duration(seconds: 10)),
    );
    if (row == null) return null;
    if (row['id'] != orderId.toLowerCase()) {
      throw const FormatException('مرجع الطلب غير مطابق.');
    }
    var order = _mapOrder(row, ownerId);
    final courierId = order.courierId;
    if (order.isTerminal || courierId == null || courierId.isEmpty) {
      return order;
    }
    final profileRequest = _courierProfile(ownerId, orderId, courierId);
    if (order.status == OrderStatus.withCourier) {
      final point = await _courierPoint(courierId);
      if (point != null) {
        order = order.copyWith(
          courierLat: point.latitude,
          courierLng: point.longitude,
        );
      }
    }
    final profile = await profileRequest;
    return order.copyWith(
      courierAvatarUrl: profile?['avatar_url'] as String?,
      courierPhone: courierInternationalNumber(profile?['phone'] as String?),
    );
  }

  Future<Map<String, dynamic>?> _courierProfile(
    String ownerId,
    String orderId,
    String courierId,
  ) async {
    final cached = _cachedCourier;
    if (cached != null &&
        cached.ownerId == ownerId &&
        cached.orderId == orderId &&
        cached.courierId == courierId &&
        cached.expiresAt.isAfter(DateTime.now())) {
      return cached.row;
    }
    try {
      final row = await _client
          .rpc(
            'customer_order_courier_contact',
            params: {'p_order_id': orderId},
          )
          .maybeSingle()
          .timeout(const Duration(seconds: 3));
      if (row != null && row['courier_id'] != courierId) return null;
      // Legacy photos can be inline images. Avoid fetching them on each poll.
      _cachedCourier = (
        ownerId: ownerId,
        orderId: orderId,
        courierId: courierId,
        expiresAt: DateTime.now().add(const Duration(minutes: 3)),
        row: row,
      );
      return row;
    } on Exception {
      return null;
    }
  }

  Future<({double latitude, double longitude})?> _courierPoint(
    String courierId,
  ) async {
    try {
      final row = await _client
          .from('courier_locations')
          .select('latitude,longitude,is_online,updated_at')
          .eq('courier_id', courierId)
          .maybeSingle()
          .timeout(const Duration(seconds: 3));
      if (row == null) return null;
      return freshCourierPoint({
        'active': row['is_online'],
        'updatedAt': row['updated_at'],
        'coordinates': row,
      });
    } on Exception {
      // The order status still works when the position is unavailable.
      return null;
    }
  }

  OrderModel _mapOrder(Map<String, dynamic> row, String ownerId) {
    if (row['customer_id'] != ownerId || (row['id'] ?? '').toString().isEmpty) {
      throw const FormatException('الطلب غير متاح لهذا الحساب.');
    }
    final store = row['stores'] as Map?;
    final items = row['order_items'];
    if (items is! List || items.any((item) => item is! Map)) {
      throw const FormatException('بيانات أصناف الطلب غير مكتملة.');
    }
    return OrderModel.fromMap({
      ...row,
      'storeIds':
          row['store_ids'] ?? [if (row['store_id'] != null) row['store_id']],
      'storeName': store?['name'] ?? row['restaurant_name'] ?? 'متجر سنجوب',
      'storeLogoUrl': store?['logo_url'] ?? store?['logo'],
      'storeLat': store?['latitude'],
      'storeLng': store?['longitude'],
      'estimatedDelivery': row['estimated_delivery'],
      'items': items.map((value) {
        final item = value as Map;
        return <String, dynamic>{
          'id': item['id'],
          'product': <String, dynamic>{
            'id': item['product_id'],
            'name': item['product_name'],
            'price': item['price'],
            'storeId': item['store_id'] ?? row['store_id'],
            'imageUrl': (item['product'] as Map?)?['image_url'],
          },
          'quantity': item['quantity'],
          'extraPrice': item['extra_price'],
          'selectedOptions': item['selected_options'],
          'notes': item['notes'],
        };
      }).toList(),
    });
  }
}
