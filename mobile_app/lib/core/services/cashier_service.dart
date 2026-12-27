import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api_service.dart';
import 'supabase_service.dart';

/// Where a store's part of an order stands, from the cashier's side.
enum CashierStage { received, preparing, ready, withCourier, done }

/// The store this staff account works for, and its job there.
class CashierProfile {
  const CashierProfile({
    required this.duty,
    required this.storeId,
    required this.storeName,
  });

  factory CashierProfile.fromMap(Map<String, dynamic> map) {
    final store = map['store'] is Map
        ? Map<String, dynamic>.from(map['store'] as Map)
        : const <String, dynamic>{};
    return CashierProfile(
      duty: '${map['duty'] ?? ''}'.trim().toLowerCase(),
      storeId: '${map['storeId'] ?? store['id'] ?? ''}',
      storeName: '${store['name'] ?? 'المتجر'}',
    );
  }

  final String duty;
  final String storeId;
  final String storeName;

  bool get isCashier => duty == 'cashier';
}

class CashierItem {
  const CashierItem({
    required this.name,
    required this.quantity,
    this.options = const [],
    this.notes = '',
  });

  factory CashierItem.fromMap(Map<String, dynamic> map) {
    final product = map['product'] is Map
        ? Map<String, dynamic>.from(map['product'] as Map)
        : const <String, dynamic>{};
    return CashierItem(
      name: '${product['name'] ?? map['name'] ?? 'صنف'}',
      quantity: (map['quantity'] is num)
          ? (map['quantity'] as num).toInt()
          : int.tryParse('${map['quantity'] ?? ''}') ?? 1,
      options: optionValues(map['selectedOptions']),
      notes: '${map['notes'] ?? ''}'.trim(),
    );
  }

  final String name;
  final int quantity;
  final List<String> options;
  final String notes;

  /// Choices arrive as a map of group to a value, a list, or several values
  /// joined with " + " (the order API's separator).
  static List<String> optionValues(Object? raw) {
    if (raw is! Map) return const [];
    final values = <String>[];
    for (final value in raw.values) {
      final parts = value is List ? value : '${value ?? ''}'.split(' + ');
      for (final part in parts) {
        final text = '${part ?? ''}'.trim();
        if (text.isNotEmpty) values.add(text);
      }
    }
    return values;
  }
}

class CashierOrder {
  const CashierOrder({
    required this.id,
    required this.orderNumber,
    required this.stage,
    required this.createdAt,
    this.items = const [],
    this.notes = '',
    this.customerName = '',
    this.courierName = '',
    this.courierPhone = '',
    this.paymentReady = true,
    this.issueOpen = false,
    this.total = 0,
  });

  factory CashierOrder.fromMap(Map<String, dynamic> map, String storeId) {
    final orderStatus = '${map['orderStatus'] ?? ''}';
    final kitchen = map['kitchenStatus'] is Map
        ? Map<String, dynamic>.from(map['kitchenStatus'] as Map)
        : const <String, dynamic>{};
    final ticket = '${kitchen[storeId] ?? ''}';
    return CashierOrder(
      id: '${map['id'] ?? ''}',
      orderNumber: '${map['orderNumber'] ?? map['id'] ?? ''}',
      stage: stageOf(orderStatus, ticket),
      createdAt:
          DateTime.tryParse('${map['createdAt'] ?? ''}')?.toLocal() ??
          DateTime.now(),
      items: (map['items'] is List ? map['items'] as List : const [])
          .whereType<Map>()
          .map((item) => CashierItem.fromMap(Map<String, dynamic>.from(item)))
          .toList(),
      notes: '${map['notes'] ?? ''}'.trim(),
      customerName: '${map['profileName'] ?? ''}'.trim(),
      courierName: '${map['courierName'] ?? ''}'.trim(),
      courierPhone: '${map['courierPhone'] ?? ''}'.trim(),
      paymentReady: map['paymentReady'] != false,
      issueOpen: map['issueOpen'] == true,
      total: map['total'] is num ? (map['total'] as num).toDouble() : 0,
    );
  }

  /// The store's own ticket decides while it prepares; once a courier has
  /// the order, the order's status does.
  static CashierStage stageOf(String orderStatus, String ticketStatus) {
    if (orderStatus == 'delivered' || orderStatus == 'cancelled') {
      return CashierStage.done;
    }
    if (orderStatus == 'with_courier' ||
        orderStatus == 'picked_up' ||
        ticketStatus == 'picked_up') {
      return CashierStage.withCourier;
    }
    final status = ticketStatus.isNotEmpty ? ticketStatus : orderStatus;
    if (status == 'ready') return CashierStage.ready;
    if (status == 'preparing') return CashierStage.preparing;
    return CashierStage.received;
  }

  final String id;
  final String orderNumber;
  final CashierStage stage;
  final DateTime createdAt;
  final List<CashierItem> items;
  final String notes;
  final String customerName;
  final String courierName;
  final String courierPhone;

  /// False while an online payment is not confirmed: the store waits.
  final bool paymentReady;
  final bool issueOpen;
  final double total;

  int get pieces => items.fold(0, (sum, item) => sum + item.quantity);
}

/// The cashier's calls to the Sangoub server, with the signed-in session.
class CashierService {
  CashierService({http.Client? client, Future<String?> Function()? token})
    : _client = client ?? http.Client(),
      _token =
          token ??
          (() async =>
              SupabaseService().client.auth.currentSession?.accessToken);

  final http.Client _client;
  final Future<String?> Function() _token;

  Future<Map<String, dynamic>> _operation(Map<String, dynamic> body) async {
    final token = await _token();
    if (token == null) {
      throw const ApiRequestException(
        'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.',
      );
    }
    final response = await _client
        .post(
          Uri.parse('${ApiService.baseUrl}/api/operations'),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $token',
          },
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 20));
    Map<String, dynamic> data;
    try {
      data = Map<String, dynamic>.from(jsonDecode(response.body) as Map);
    } catch (_) {
      throw const ApiRequestException('تعذر قراءة رد الخادم. جرّب مرة أخرى.');
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiRequestException(
        data['error']?.toString() ??
            'تعذر تنفيذ الطلب (${response.statusCode}).',
      );
    }
    return data;
  }

  Future<CashierProfile> profile() async =>
      CashierProfile.fromMap(await _operation({'action': 'profile'}));

  Future<List<CashierOrder>> activeOrders(String storeId) async {
    final data = await _operation({
      'action': 'portal-active',
      'storeId': storeId,
    });
    return _orders(data, storeId);
  }

  Future<({List<CashierOrder> items, String? nextCursor})> history(
    String storeId, {
    String? cursor,
  }) async {
    final data = await _operation({
      'action': 'portal-history',
      'storeId': storeId,
      'cursor': ?cursor,
    });
    final next = data['nextCursor'];
    return (
      items: _orders(data, storeId),
      nextCursor: next is String ? next : null,
    );
  }

  /// Moves the store's ticket to "preparing" or "ready". "ready" tells the
  /// couriers the order can be picked up.
  Future<void> advance(String orderId, String storeId, CashierStage next) =>
      _operation({
        'action': 'store-stage',
        'orderId': orderId,
        'storeId': storeId,
        'next': next == CashierStage.ready ? 'ready' : 'preparing',
      });

  /// Records the pickup with the code shown in the courier's app.
  Future<void> handOver(String orderId, String storeId, String code) =>
      _operation({
        'action': 'store-handover',
        'orderId': orderId,
        'storeId': storeId,
        'code': code,
      });

  List<CashierOrder> _orders(Map<String, dynamic> data, String storeId) =>
      (data['items'] is List ? data['items'] as List : const [])
          .whereType<Map>()
          .map(
            (row) =>
                CashierOrder.fromMap(Map<String, dynamic>.from(row), storeId),
          )
          .where((order) => order.id.isNotEmpty)
          .toList();
}
