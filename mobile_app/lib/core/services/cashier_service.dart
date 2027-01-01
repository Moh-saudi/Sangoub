import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api_service.dart';
import 'supabase_service.dart';
import '../../screens/cashier/cashier_courier_tracker.dart';

/// Where a store's part of an order stands, from the cashier's side.
enum CashierStage { received, preparing, ready, withCourier, done }

/// The store this staff account works for, and its job there.
class CashierProfile {
  const CashierProfile({
    required this.duty,
    required this.storeId,
    required this.storeName,
    this.storeLogo,
  });

  factory CashierProfile.fromMap(Map<String, dynamic> map) {
    final store = map['store'] is Map
        ? Map<String, dynamic>.from(map['store'] as Map)
        : const <String, dynamic>{};
    return CashierProfile(
      duty: '${map['duty'] ?? ''}'.trim().toLowerCase(),
      storeId: '${map['storeId'] ?? store['id'] ?? ''}',
      storeName: '${store['name'] ?? 'المتجر'}',
      storeLogo: store['logoUrl']?.toString(),
    );
  }

  final String duty;
  final String storeId;
  final String storeName;

  /// The store's own picture; null until it adds one.
  final String? storeLogo;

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

/// A paper the store prints for an order.
enum StoreTicket { kitchen, customer }

/// How the last print of a ticket went, as the store computer said.
enum PrintOutcome { waiting, printed, failed, missed }

class TicketPrint {
  const TicketPrint({
    required this.ticket,
    required this.outcome,
    required this.at,
    this.error = '',
  });

  static TicketPrint? fromMap(Map<String, dynamic> map) {
    final ticket = StoreTicket.values.asNameMap()['${map['ticket']}'];
    final outcome = PrintOutcome.values.asNameMap()['${map['state']}'];
    final at = DateTime.tryParse('${map['at'] ?? ''}')?.toLocal();
    if (ticket == null || outcome == null || at == null) return null;
    return TicketPrint(
      ticket: ticket,
      outcome: outcome,
      at: at,
      error: '${map['error'] ?? ''}'.trim(),
    );
  }

  final StoreTicket ticket;
  final PrintOutcome outcome;
  final DateTime at;
  final String error;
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
    this.courierAvatarUrl,
    this.paymentReady = true,
    this.issueOpen = false,
    this.issue = '',
    this.issueAnswer = '',
    this.total = 0,
    this.prints,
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
      courierAvatarUrl: _photo(map['courierAvatarUrl']),
      paymentReady: map['paymentReady'] != false,
      issueOpen: map['issueOpen'] == true,
      issue: '${map['issue'] ?? ''}'.trim(),
      issueAnswer: '${map['issueAnswer'] ?? ''}'.trim(),
      total: map['total'] is num ? (map['total'] as num).toDouble() : 0,
      prints: map['prints'] is List
          ? (map['prints'] as List)
                .whereType<Map>()
                .map(
                  (row) => TicketPrint.fromMap(Map<String, dynamic>.from(row)),
                )
                .nonNulls
                .toList()
          : null,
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
  final String? courierAvatarUrl;

  /// False while an online payment is not confirmed: the store waits.
  final bool paymentReady;

  /// The store said something is wrong and waits for the administration.
  final bool issueOpen;

  /// What the store said, and what the administration answered.
  final String issue;
  final String issueAnswer;
  final double total;

  /// The last print of each ticket; null when the server does not say.
  final List<TicketPrint>? prints;

  TicketPrint? printOf(StoreTicket ticket) =>
      prints?.where((print) => print.ticket == ticket).firstOrNull;

  /// The few characters staff call an order by: the end of a long number.
  String get shortNumber {
    final plain = orderNumber.replaceFirst(RegExp('^SNG-'), '');
    return plain.length > 6 ? plain.substring(plain.length - 4) : plain;
  }

  CashierOrder atStage(CashierStage stage) => _with(stage: stage);

  CashierOrder withIssue(String issue) => _with(issue: issue);

  CashierOrder _with({CashierStage? stage, String? issue}) => CashierOrder(
    id: id,
    orderNumber: orderNumber,
    stage: stage ?? this.stage,
    createdAt: createdAt,
    items: items,
    notes: notes,
    customerName: customerName,
    courierName: courierName,
    courierPhone: courierPhone,
    courierAvatarUrl: courierAvatarUrl,
    paymentReady: paymentReady,
    issueOpen: issue != null || issueOpen,
    issue: issue ?? this.issue,
    issueAnswer: issueAnswer,
    total: total,
    prints: prints,
  );

  int get pieces => items.fold(0, (sum, item) => sum + item.quantity);
}

/// A courier's photo address, or null when there is none to load.
String? _photo(Object? value) {
  final url = '${value ?? ''}'.trim();
  return url.startsWith('https://') ? url : null;
}

/// A courier the cashier can send the order to.
class DispatchCourier {
  const DispatchCourier({
    required this.id,
    required this.name,
    required this.own,
    this.asked = false,
    this.avatarUrl,
    this.distanceMeters,
    this.latitude,
    this.longitude,
  });

  factory DispatchCourier.fromMap(Map<String, dynamic> map) => DispatchCourier(
    id: '${map['id'] ?? ''}',
    name: '${map['name'] ?? ''}'.trim(),
    own: map['own'] == true,
    asked: map['asked'] == true,
    avatarUrl: _photo(map['avatarUrl']),
    distanceMeters: (map['distanceMeters'] as num?)?.toInt(),
    latitude: (map['latitude'] as num?)?.toDouble(),
    longitude: (map['longitude'] as num?)?.toDouble(),
  );

  final String id;
  final String name;

  /// One of the store's own couriers, rather than a nearby Sangoub courier.
  final bool own;

  /// The order is waiting for this courier's answer.
  final bool asked;

  /// The courier's own photo, when he added one.
  final String? avatarUrl;
  final int? distanceMeters;
  final double? latitude;
  final double? longitude;
}

/// Who can take the order now, and who is being asked.
class DispatchState {
  const DispatchState({
    required this.ready,
    required this.couriers,
    this.storeLatitude,
    this.storeLongitude,
    this.pendingCourierId,
    this.pendingName = '',
    this.pendingCount = 1,
    this.pendingExpiresAt,
    this.assignedName = '',
    this.assignedPhone = '',
    this.assignedAvatarUrl,
    this.assignedVehicle = '',
    this.assignedOrderStatus = '',
    this.assignedLatitude,
    this.assignedLongitude,
    this.assignedDistanceMeters,
    this.assignedLocationAt,
  });

  factory DispatchState.fromMap(Map<String, dynamic> map) {
    final store = map['store'] is Map ? map['store'] as Map : const {};
    final pending = map['pending'] is Map ? map['pending'] as Map : null;
    final assigned = map['assigned'] is Map ? map['assigned'] as Map : null;
    return DispatchState(
      ready: map['ready'] == true,
      couriers: [
        for (final row in (map['couriers'] as List?) ?? const [])
          if (row is Map) DispatchCourier.fromMap(row.cast<String, dynamic>()),
      ],
      storeLatitude: (store['latitude'] as num?)?.toDouble(),
      storeLongitude: (store['longitude'] as num?)?.toDouble(),
      pendingCourierId: pending == null ? null : '${pending['courierId']}',
      pendingName: '${pending?['name'] ?? ''}'.trim(),
      pendingCount: (pending?['count'] as num?)?.toInt() ?? 1,
      pendingExpiresAt: DateTime.tryParse('${pending?['expiresAt'] ?? ''}'),
      assignedName: '${assigned?['name'] ?? ''}'.trim(),
      assignedPhone: '${assigned?['phone'] ?? ''}'.trim(),
      assignedAvatarUrl: _photo(assigned?['avatarUrl']),
      assignedVehicle: '${assigned?['vehicle'] ?? ''}'.trim(),
      assignedOrderStatus: '${assigned?['orderStatus'] ?? ''}'.trim(),
      assignedLatitude: (assigned?['latitude'] as num?)?.toDouble(),
      assignedLongitude: (assigned?['longitude'] as num?)?.toDouble(),
      assignedDistanceMeters: (assigned?['distanceMeters'] as num?)?.round(),
      assignedLocationAt: DateTime.tryParse(
        '${assigned?['locationAt'] ?? ''}',
      )?.toLocal(),
    );
  }

  final bool ready;
  final List<DispatchCourier> couriers;
  final double? storeLatitude;
  final double? storeLongitude;
  final String? pendingCourierId;
  final String pendingName;

  /// How many couriers are asked at once; the first to accept takes it.
  final int pendingCount;
  final DateTime? pendingExpiresAt;
  final String assignedName;
  final String assignedPhone;
  final String? assignedAvatarUrl;

  /// The assigned courier's vehicle, such as motorcycle or car.
  final String assignedVehicle;

  /// The order's status as the courier's trip sees it.
  final String assignedOrderStatus;

  /// Where the assigned courier was last seen, in the last 15 minutes.
  final double? assignedLatitude;
  final double? assignedLongitude;

  /// Straight-line distance from the assigned courier to the store.
  final int? assignedDistanceMeters;
  final DateTime? assignedLocationAt;

  bool get assigned => assignedName.isNotEmpty || assignedPhone.isNotEmpty;

  /// The courier has collected the order, so the trip to the store is over.
  bool get collected => const {
    'picked_up',
    'with_courier',
    'out_for_delivery',
    'delivered',
    'cancelled',
  }.contains(assignedOrderStatus);

  /// Close enough to the store to be there.
  bool get courierAtStore =>
      assignedDistanceMeters != null && assignedDistanceMeters! <= 80;

  /// Minutes until the courier reaches the store, or null without a position.
  int? get etaMinutes =>
      courierEtaMinutes(assignedDistanceMeters, vehicle: assignedVehicle);
}

/// Rough minutes to cover [distanceMeters] (straight line) by road: streets
/// add about a third, and each vehicle has a usual city speed.
int? courierEtaMinutes(int? distanceMeters, {String vehicle = ''}) {
  if (distanceMeters == null || distanceMeters < 0) return null;
  if (distanceMeters <= 80) return 0;
  final kmPerHour = switch (vehicle) {
    'motorcycle' || 'scooter' => 25.0,
    'car' => 22.0,
    'bicycle' => 12.0,
    'walking' || 'foot' => 5.0,
    _ => 20.0,
  };
  final roadKm = distanceMeters * 1.35 / 1000;
  final minutes = (roadKm / kmPerHour * 60).ceil();
  return minutes < 1 ? 1 : minutes;
}

/// One step of the work log: who did it and when.
class WorkStep {
  const WorkStep({required this.name, required this.at});

  static WorkStep? fromMap(Object? raw) {
    if (raw is! Map) return null;
    final at = DateTime.tryParse('${raw['at'] ?? ''}')?.toLocal();
    if (at == null) return null;
    return WorkStep(name: '${raw['name'] ?? 'موظف'}', at: at);
  }

  final String name;
  final DateTime at;
}

class WorkOrder {
  const WorkOrder({
    required this.orderId,
    required this.orderNumber,
    required this.createdAt,
    required this.status,
    required this.amount,
    this.acceptedBy,
    this.readyBy,
    this.handedOverBy,
    this.courierName = '',
    this.prepMinutes,
  });

  factory WorkOrder.fromMap(Map<String, dynamic> map) => WorkOrder(
    orderId: '${map['orderId'] ?? ''}',
    orderNumber: '${map['orderNumber'] ?? ''}',
    createdAt:
        DateTime.tryParse('${map['createdAt'] ?? ''}')?.toLocal() ??
        DateTime.fromMillisecondsSinceEpoch(0),
    status: '${map['status'] ?? ''}',
    amount: (map['amount'] as num?)?.toDouble() ?? 0,
    acceptedBy: WorkStep.fromMap(map['acceptedBy']),
    readyBy: WorkStep.fromMap(map['readyBy']),
    handedOverBy: WorkStep.fromMap(map['handedOverBy']),
    courierName: '${map['courierName'] ?? ''}',
    prepMinutes: (map['prepMinutes'] as num?)?.toDouble(),
  );

  final String orderId;
  final String orderNumber;
  final DateTime createdAt;
  final String status;
  final double amount;
  final WorkStep? acceptedBy;
  final WorkStep? readyBy;
  final WorkStep? handedOverBy;
  final String courierName;
  final double? prepMinutes;
}

/// What the signed-in staff member did in a period.
class WorkReport {
  const WorkReport({
    required this.orders,
    required this.accepted,
    required this.ready,
    required this.handedOver,
    required this.courierRequests,
    required this.amount,
    this.avgPrepMinutes,
  });

  factory WorkReport.fromMap(Map<String, dynamic> map) {
    final staff = map['staff'] is List && (map['staff'] as List).isNotEmpty
        ? Map<String, dynamic>.from((map['staff'] as List).first as Map)
        : const <String, dynamic>{};
    final orders = map['orders'] is List
        ? (map['orders'] as List)
              .whereType<Map>()
              .map((row) => WorkOrder.fromMap(Map<String, dynamic>.from(row)))
              .toList()
        : <WorkOrder>[];
    int count(String key) => (staff[key] as num?)?.toInt() ?? 0;
    return WorkReport(
      orders: orders,
      accepted: count('accepted'),
      ready: count('ready'),
      handedOver: count('handedOver'),
      courierRequests: count('courierRequests'),
      amount: (staff['amount'] as num?)?.toDouble() ?? 0,
      avgPrepMinutes: (staff['avgPrepMinutes'] as num?)?.toDouble(),
    );
  }

  final List<WorkOrder> orders;
  final int accepted;
  final int ready;
  final int handedOver;
  final int courierRequests;
  final double amount;
  final double? avgPrepMinutes;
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

  /// Tells the administration why the store cannot go on with an order.
  Future<void> reportIssue(String orderId, String storeId, String reason) =>
      _operation({
        'action': 'report-issue',
        'orderId': orderId,
        'storeId': storeId,
        'reason': reason,
      });

  Future<CashierProfile> profile() async =>
      CashierProfile.fromMap(await _operation({'action': 'profile'}));

  /// The signed-in staff member's own work between [from] and [to].
  Future<WorkReport> workReport(
    String storeId, {
    required DateTime from,
    required DateTime to,
  }) async => WorkReport.fromMap(
    await _operation({
      'action': 'staff-report',
      'storeId': storeId,
      'from': from.toUtc().toIso8601String(),
      'to': to.toUtc().toIso8601String(),
      'mine': true,
    }),
  );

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

  /// Asks the store computer to print a ticket, for the first time or again.
  Future<void> requestPrint(
    String orderId,
    String storeId,
    StoreTicket ticket,
  ) => _operation({
    'action': 'print-request',
    'orderId': orderId,
    'storeId': storeId,
    'ticket': ticket.name,
  });

  Future<DispatchState> dispatchState(String orderId, String storeId) async =>
      DispatchState.fromMap(
        await _operation({
          'action': 'store-dispatch-state',
          'orderId': orderId,
          'storeId': storeId,
        }),
      );

  /// Sends the order to one courier, who has 60 seconds to accept.
  Future<void> requestCourier(
    String orderId,
    String storeId,
    String courierId,
  ) => _operation({
    'action': 'store-request-courier',
    'orderId': orderId,
    'storeId': storeId,
    'courierId': courierId,
  });

  /// Where the courier who took the order is now, or null before the
  /// courier's phone has sent a position.
  Future<CourierOnTheWay?> courierPosition(String orderId) async =>
      CourierOnTheWay.fromMap(
        (await _operation({
          'action': 'merchant-tracking',
          'orderId': orderId,
        }))['tracking'],
      );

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
