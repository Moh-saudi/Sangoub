import 'dart:convert';

import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;

import 'api_service.dart';
import 'courier_profile.dart';
import 'supabase_service.dart';

/// A nearby store asking this courier to carry one of its orders. The
/// courier answers before [expiresAt] or the store moves to the next one.
class CourierDispatchRequest {
  const CourierDispatchRequest({
    required this.id,
    required this.storeName,
    required this.orderNumber,
    required this.expiresAt,
    this.pay,
    this.storeLogo,
    this.storeLatitude,
    this.storeLongitude,
    this.tripMeters,
    this.radiusMeters,
  });

  factory CourierDispatchRequest.fromMap(Map<String, dynamic> map) =>
      CourierDispatchRequest(
        id: '${map['id'] ?? ''}',
        storeName: '${map['storeName'] ?? 'متجر قريب'}',
        orderNumber: '${map['orderNumber'] ?? ''}',
        expiresAt:
            DateTime.tryParse('${map['expiresAt'] ?? ''}')?.toLocal() ??
            DateTime.now(),
        pay: map['pay'] is Map ? CourierTripPay.fromMap(map['pay'] as Map) : null,
        storeLogo: map['storeLogo'] as String?,
        storeLatitude: (map['storeLatitude'] as num?)?.toDouble(),
        storeLongitude: (map['storeLongitude'] as num?)?.toDouble(),
        tripMeters: (map['tripMeters'] as num?)?.toDouble(),
        radiusMeters: (map['radiusMeters'] as num?)?.toDouble(),
      );

  final String id;
  final String storeName;
  final String orderNumber;
  final DateTime expiresAt;

  /// Null when the store pays its own courier, or an older server.
  final CourierTripPay? pay;

  final String? storeLogo;
  final double? storeLatitude;
  final double? storeLongitude;

  /// From the store to the customer, in a straight line.
  final double? tripMeters;

  /// A store farther than this is out of the courier's range.
  final double? radiusMeters;
}

/// What the courier earns from the trip. Sangoub's share is already off it and
/// is shown in his account only.
class CourierTripPay {
  const CourierTripPay({
    required this.net,
    required this.tip,
  });

  factory CourierTripPay.fromMap(Map<dynamic, dynamic> map) {
    double read(String key) => (map[key] as num?)?.toDouble() ?? 0;
    return CourierTripPay(
      net: read('net'),
      tip: read('tip'),
    );
  }

  final double net;
  final double tip;
}

class CourierPickupPoint {
  const CourierPickupPoint({
    required this.storeId,
    required this.name,
    required this.address,
    required this.ready,
    required this.pickedUp,
    this.latitude,
    this.longitude,
    this.logoUrl,
  });

  final String storeId;

  /// The store's own picture, which marks it on the map.
  final String? logoUrl;
  final double? latitude;
  final double? longitude;
  final String name;
  final String address;

  /// The store marked its part ready for the courier.
  final bool ready;
  final bool pickedUp;
}

class CourierOrderItem {
  const CourierOrderItem({
    required this.name,
    required this.quantity,
    this.price = 0,
    this.imageUrl,
    this.options = const [],
  });
  final String name;
  final int quantity;
  final double price;
  final String? imageUrl;

  /// The customer's choices for this item, such as size or flavour.
  final List<String> options;

  double get lineTotal => price * quantity;
}

double _number(Object? value) =>
    value is num ? value.toDouble() : double.tryParse('${value ?? ''}') ?? 0;

DateTime? _time(Object? value) =>
    DateTime.tryParse('${value ?? ''}')?.toLocal();

/// One order this courier carries, as the server's courier list gives it.
class CourierTask {
  const CourierTask({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.customerName,
    required this.customerPhone,
    required this.address,
    required this.amountToCollect,
    required this.paymentMethod,
    required this.items,
    required this.pickupPoints,
    required this.received,
    this.total = 0,
    this.tip = 0,
    this.paymentStatus = '',
    this.createdAt,
    this.needsTransferConfirmation = false,
    this.latitude,
    this.longitude,
  });

  factory CourierTask.fromMap(Map<String, dynamic> map) {
    final stops = <String, Map>{};
    for (final stop in (map['stops'] as List? ?? const [])) {
      if (stop is Map) stops['${stop['storeId']}'] = stop;
    }
    final points = <CourierPickupPoint>[];
    for (final point in (map['pickupPoints'] as List? ?? const [])) {
      if (point is! Map) continue;
      final stop = stops['${point['storeId']}'];
      final status = '${stop?['status'] ?? ''}';
      points.add(
        CourierPickupPoint(
          storeId: '${point['storeId'] ?? ''}',
          name: '${point['name'] ?? 'المتجر'}',
          address: '${point['address'] ?? ''}',
          ready:
              (status == 'ready' && stop?['issueOpen'] != true) ||
              status == 'picked_up',
          pickedUp: status == 'picked_up',
          logoUrl: point['logoUrl']?.toString(),
          latitude: point['coordinates'] is Map
              ? ((point['coordinates'] as Map)['latitude'] as num?)?.toDouble()
              : null,
          longitude: point['coordinates'] is Map
              ? ((point['coordinates'] as Map)['longitude'] as num?)?.toDouble()
              : null,
        ),
      );
    }
    final items = <CourierOrderItem>[];
    for (final item in (map['items'] as List? ?? const [])) {
      if (item is! Map) continue;
      final product = item['product'] is Map ? item['product'] as Map : item;
      final options = item['selectedOptions'];
      final image = '${product['imageUrl'] ?? product['image_url'] ?? ''}';
      items.add(
        CourierOrderItem(
          name: '${product['name'] ?? item['name'] ?? 'صنف'}',
          quantity: (item['quantity'] as num?)?.toInt() ?? 1,
          price: _number(product['price'] ?? item['price']),
          imageUrl: image.isEmpty ? null : image,
          options: [
            if (options is Map)
              for (final value in options.values)
                if ('${value ?? ''}'.trim().isNotEmpty) '$value',
          ],
        ),
      );
    }
    final coordinates = map['coordinates'];
    final address = [
      map['ministry'],
      if ('${map['floorNumber'] ?? ''}'.isNotEmpty) 'دور ${map['floorNumber']}',
      if ('${map['roomNumber'] ?? ''}'.isNotEmpty) 'مكتب ${map['roomNumber']}',
    ].where((part) => '${part ?? ''}'.trim().isNotEmpty).join('، ');
    return CourierTask(
      id: '${map['id'] ?? ''}',
      orderNumber: '${map['orderNumber'] ?? ''}',
      status: '${map['orderStatus'] ?? ''}',
      customerName: '${map['profileName'] ?? ''}'.trim().isEmpty
          ? 'عميل سنجوب'
          : '${map['profileName']}',
      customerPhone: '${map['phone'] ?? ''}',
      address: address,
      amountToCollect: (map['amountToCollect'] as num?)?.toDouble() ?? 0,
      paymentMethod: '${map['paymentMethod'] ?? 'cash'}',
      items: items,
      pickupPoints: points,
      received: map['received'] == true,
      total: _number(map['total']),
      tip: _number(map['tip']),
      paymentStatus: '${map['paymentStatus'] ?? ''}',
      createdAt: _time(map['createdAt']),
      needsTransferConfirmation: map['needsTransferConfirmation'] == true,
      latitude: coordinates is Map
          ? (coordinates['latitude'] as num?)?.toDouble()
          : null,
      longitude: coordinates is Map
          ? (coordinates['longitude'] as num?)?.toDouble()
          : null,
    );
  }

  final String id;
  final String orderNumber;
  final String status;
  final String customerName;
  final String customerPhone;
  final String address;
  final double amountToCollect;
  final String paymentMethod;
  final List<CourierOrderItem> items;
  final List<CourierPickupPoint> pickupPoints;

  /// Every pickup point handed its part to the courier.
  final bool received;
  final double total;

  /// What the customer added for the courier; [total] holds it. Only the
  /// courier is told.
  final double tip;
  final String paymentStatus;
  final DateTime? createdAt;

  /// Paid by bank transfer that the courier confirms with its reference.
  final bool needsTransferConfirmation;
  final double? latitude;
  final double? longitude;

  /// On the way to the customer: only delivery remains.
  bool get onTheWay => status == 'with_courier';

  bool get isCash => paymentMethod == 'cash';

  /// Paid before delivery, so nothing is collected at the door.
  bool get paidOnline => !isCash && paymentStatus == 'paid';

  double get itemsTotal => items.fold(0, (sum, item) => sum + item.lineTotal);

  /// The store marked a part ready and the courier has not taken it yet.
  CourierPickupPoint? get readyPickup =>
      pickupPoints.where((point) => point.ready && !point.pickedUp).firstOrNull;

  /// 0: the store prepares, 1: pick up from the store, 2: hand to customer.
  int get step => onTheWay
      ? 2
      : (received || readyPickup != null || status == 'ready')
      ? 1
      : 0;
}

/// A finished order in the courier's history.
class CourierHistoryOrder {
  const CourierHistoryOrder({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.storeName,
    required this.total,
    required this.deliveryFee,
    required this.paymentMethod,
    this.tip = 0,
    this.createdAt,
    this.readyAt,
    this.pickedUpAt,
    this.deliveredAt,
  });

  factory CourierHistoryOrder.fromMap(Map<String, dynamic> map) =>
      CourierHistoryOrder(
        id: '${map['id'] ?? ''}',
        orderNumber: '${map['orderNumber'] ?? ''}',
        status: '${map['orderStatus'] ?? ''}',
        storeName: '${map['storeName'] ?? ''}',
        total: _number(map['total']),
        deliveryFee: _number(map['deliveryFee']),
        paymentMethod: '${map['paymentMethod'] ?? ''}',
        tip: _number(map['tip']),
        createdAt: _time(map['createdAt']),
        readyAt: _time(map['readyAt']),
        pickedUpAt: _time(map['pickedUpAt']),
        deliveredAt: _time(map['deliveredAt'] ?? map['updatedAt']),
      );

  final String id;
  final String orderNumber;
  final String status;
  final String storeName;
  final double total;
  final double deliveryFee;
  final String paymentMethod;

  /// What the customer added for the courier on top of the order.
  final double tip;
  final DateTime? createdAt;
  final DateTime? readyAt;
  final DateTime? pickedUpAt;
  final DateTime? deliveredAt;

  bool get delivered => status == 'delivered';

  /// Minutes from leaving the store to the customer's door.
  int? get tripMinutes => _minutesBetween(pickedUpAt, deliveredAt);

  /// Minutes from the order being placed to it being delivered.
  int? get totalMinutes => _minutesBetween(createdAt, deliveredAt);
}

int? _minutesBetween(DateTime? from, DateTime? to) {
  if (from == null || to == null) return null;
  final minutes = to.difference(from).inSeconds / 60;
  if (minutes < 0 || minutes > 24 * 60) return null;
  return minutes.ceil();
}

class CourierEarningsBucket {
  const CourierEarningsBucket({
    this.count = 0,
    this.cash = 0,
    this.fees = 0,
    this.tips = 0,
    this.averageMinutes,
    this.net,
  });

  factory CourierEarningsBucket.fromMap(Object? value) {
    final map = value is Map ? value : const {};
    return CourierEarningsBucket(
      count: (map['count'] as num?)?.toInt() ?? 0,
      cash: _number(map['cash']),
      fees: _number(map['fees']),
      tips: _number(map['tips']),
      averageMinutes: (map['averageMinutes'] as num?)?.toInt(),
      net: (map['net'] as num?)?.toDouble(),
    );
  }

  final int count;

  /// Cash collected from customers, handed over to the store or Sangoub.
  final double cash;
  final double fees;
  final double tips;
  final int? averageMinutes;

  /// What the courier keeps, tips included. Null for a store's own courier,
  /// and from a server that does not say.
  final double? net;
}

class CourierTrip {
  const CourierTrip({
    required this.id,
    required this.orderNumber,
    required this.storeName,
    required this.day,
    required this.total,
    required this.cash,
    required this.paymentMethod,
    this.tip = 0,
    this.deliveredAt,
    this.minutes,
    this.net,
  });

  factory CourierTrip.fromMap(Map<String, dynamic> map) => CourierTrip(
    id: '${map['id'] ?? ''}',
    orderNumber: '${map['orderNumber'] ?? ''}',
    storeName: '${map['storeName'] ?? ''}',
    day: '${map['day'] ?? ''}',
    total: _number(map['total']),
    cash: _number(map['cash']),
    tip: _number(map['tip']),
    paymentMethod: '${map['paymentMethod'] ?? ''}',
    deliveredAt: _time(map['deliveredAt']),
    minutes: (map['minutes'] as num?)?.toInt(),
    net: (map['net'] as num?)?.toDouble(),
  );

  /// What the courier keeps from this trip, the tip included.
  final double? net;
  final String id;
  final String orderNumber;
  final String storeName;

  /// The Cairo calendar day, as yyyy-mm-dd.
  final String day;
  final double total;
  final double cash;
  final double tip;
  final String paymentMethod;
  final DateTime? deliveredAt;
  final int? minutes;
}

/// Delivered orders of the last week, counted by the server.
class CourierEarnings {
  const CourierEarnings({
    required this.today,
    required this.yesterday,
    required this.week,
    required this.todayKey,
    required this.yesterdayKey,
    required this.trips,
    this.month,
    this.weekStartKey = '',
  });

  factory CourierEarnings.fromMap(Map<String, dynamic> map) {
    final days = map['days'] is Map ? map['days'] as Map : const {};
    return CourierEarnings(
      today: CourierEarningsBucket.fromMap(map['today']),
      yesterday: CourierEarningsBucket.fromMap(map['yesterday']),
      week: CourierEarningsBucket.fromMap(map['week']),
      month: map['month'] is Map
          ? CourierEarningsBucket.fromMap(map['month'])
          : null,
      weekStartKey: '${days['weekStart'] ?? ''}',
      todayKey: '${days['today'] ?? ''}',
      yesterdayKey: '${days['yesterday'] ?? ''}',
      trips: [
        for (final trip in (map['trips'] as List? ?? const []))
          if (trip is Map) CourierTrip.fromMap(Map<String, dynamic>.from(trip)),
      ],
    );
  }

  final CourierEarningsBucket today;
  final CourierEarningsBucket yesterday;
  final CourierEarningsBucket week;

  /// The last 30 days; missing from servers that count only a week.
  final CourierEarningsBucket? month;
  final String weekStartKey;
  final String todayKey;
  final String yesterdayKey;
  final List<CourierTrip> trips;
}

/// The courier's calls to the Sangoub server, with the signed-in session.
class CourierService {
  CourierService({http.Client? client, Future<String?> Function()? token})
    : _client = client ?? http.Client(),
      _token =
          token ??
          (() async =>
              SupabaseService().client.auth.currentSession?.accessToken);

  final http.Client _client;
  final Future<String?> Function() _token;

  Future<Map<String, dynamic>> _post(
    String path,
    Map<String, dynamic> body,
  ) async {
    final token = await _token();
    if (token == null) {
      throw const ApiRequestException(
        'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.',
      );
    }
    final response = await _client
        .post(
          Uri.parse('${ApiService.baseUrl}$path'),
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

  Future<Map<String, dynamic>> _operation(Map<String, dynamic> body) =>
      _post('/api/operations', body);

  Future<List<CourierTask>> activeTasks() async {
    final data = await _operation({'action': 'portal-active'});
    return [
      for (final item in (data['items'] as List? ?? const []))
        if (item is Map) CourierTask.fromMap(Map<String, dynamic>.from(item)),
    ];
  }

  /// One page of finished orders, newest first.
  Future<({List<CourierHistoryOrder> items, String? nextCursor})> history({
    String? cursor,
  }) async {
    final data = await _operation({
      'action': 'portal-history',
      'cursor': ?cursor,
    });
    final next = '${data['nextCursor'] ?? ''}';
    return (
      items: [
        for (final item in (data['items'] as List? ?? const []))
          if (item is Map)
            CourierHistoryOrder.fromMap(Map<String, dynamic>.from(item)),
      ],
      nextCursor: next.isEmpty ? null : next,
    );
  }

  Future<CourierEarnings> earnings() async =>
      CourierEarnings.fromMap(await _operation({'action': 'courier-earnings'}));

  /// The courier's account with Sangoub: balance, cash limit and movements.
  Future<Map<String, dynamic>> sangoubAccount() =>
      _operation({'action': 'courier-account'});

  /// Whether nearby requests are on for this account, and the open ones.
  Future<({bool enabled, List<CourierDispatchRequest> requests})>
  dispatchInbox() async {
    final data = await _operation({'action': 'courier-dispatch-inbox'});
    return (
      enabled: data['enabled'] == true,
      requests: [
        for (final item in (data['requests'] as List? ?? const []))
          if (item is Map)
            CourierDispatchRequest.fromMap(Map<String, dynamic>.from(item)),
      ],
    );
  }

  Future<void> setAvailable({
    required bool available,
    double? latitude,
    double? longitude,
    double? accuracy,
    double? speed,
    double? heading,
  }) => _operation({
    'action': 'courier-availability',
    'available': available,
    if (available)
      'coordinates': {
        'latitude': latitude,
        'longitude': longitude,
        'accuracy': accuracy,
        if (speed != null && speed >= 0) 'speed': speed,
        if (heading != null && heading >= 0) 'heading': heading,
      },
  });

  /// The record the administration keeps for this courier.
  Future<CourierRecord> account() async =>
      CourierRecord.fromMap(await _operation({'action': 'courier-account'}));

  /// Starts or stops work. While stopped the store sees it when choosing a
  /// courier, and ready-order announcements are not sent.
  Future<void> setWorking(bool working) =>
      _operation({'action': 'courier-duty', 'working': working});

  /// The orders others delivered in the courier's area while they were away,
  /// and their share of the delivery fees.
  Future<({int count, double net})> missed() async {
    final data = await _operation({'action': 'courier-missed'});
    return (
      count: (data['count'] as num?)?.toInt() ?? 0,
      net: (data['net'] as num?)?.toDouble() ?? 0,
    );
  }

  Future<void> missedSeen() =>
      _operation({'action': 'courier-missed', 'seen': true});

  /// Tells the admin fleet map the app is running, including whether
  /// GPS/location permission is active and, for on-duty store couriers, their
  /// current position.
  Future<void> presence({
    String? appVersion,
    String? locationStatus,
    bool receiving = false,
    Position? position,
  }) => _operation({
    'action': 'courier-presence',
    'receiving': receiving,
    'appVersion': ?appVersion,
    'locationStatus': ?locationStatus,
    if (position != null)
      'coordinates': {
        'latitude': position.latitude,
        'longitude': position.longitude,
        'accuracy': position.accuracy,
        if (position.speed >= 0) 'speed': position.speed,
        if (position.heading >= 0) 'heading': position.heading,
      },
  });

  /// Returns true when the order is now this courier's.
  Future<bool> respond(String requestId, {required bool accept}) async {
    final data = await _operation({
      'action': 'respond-to-dispatch',
      'requestId': requestId,
      'accept': accept,
    });
    return data['assigned'] == true;
  }

  Future<void> pickUp(
    String orderId,
    String storeId, {
    String? handoverCode,
  }) => _operation({
    'action': 'pickup',
    'orderId': orderId,
    'storeId': storeId,
    'confirmed': true,
    if (handoverCode != null && handoverCode.isNotEmpty)
      'handoverCode': handoverCode,
  });

  /// The 4-digit code the store's cashier types to record the pickup.
  Future<String> handoverCode(String orderId, String storeId) async {
    final data = await _operation({
      'action': 'courier-handover-code',
      'orderId': orderId,
      'storeId': storeId,
    });
    return '${data['code'] ?? ''}';
  }

  Future<void> depart(String orderId) =>
      _operation({'action': 'depart', 'orderId': orderId});

  /// The courier's position while carrying [orderId], for the store's
  /// cashier and the customer to follow on a map.
  Future<void> shareTripLocation(
    String orderId, {
    required double latitude,
    required double longitude,
  }) => _operation({
    'action': 'courier-location',
    'orderId': orderId,
    'active': true,
    'coordinates': {'latitude': latitude, 'longitude': longitude},
  });

  Future<void> deliver(
    String orderId, {
    required String code,
    required double collectedAmount,
    String? transferReference,
    String? transferReceipt,
  }) => _post('/api/order-delivery', {
    'action': 'deliver',
    'orderId': orderId,
    'otpCode': code,
    'collectedAmount': collectedAmount,
    'transferReference': ?transferReference,
    'transferReceipt': ?transferReceipt,
  });
}
