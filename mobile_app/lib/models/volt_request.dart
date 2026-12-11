import 'package:latlong2/latlong.dart' show Distance, LatLng, LengthUnit;

/// A pickup or drop-off point for a Sangoub Volt courier trip.
class VoltPoint {
  const VoltPoint({required this.address, this.latitude, this.longitude});

  final String address;
  final double? latitude;
  final double? longitude;

  bool get hasCoordinates =>
      latitude != null &&
      longitude != null &&
      latitude!.isFinite &&
      longitude!.isFinite;

  LatLng? get latLng => hasCoordinates ? LatLng(latitude!, longitude!) : null;

  bool samePlaceAs(VoltPoint? other) =>
      other != null &&
      hasCoordinates &&
      other.hasCoordinates &&
      latitude == other.latitude &&
      longitude == other.longitude;

  static VoltPoint? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final address = raw['address'];
    if (address is! String || address.trim().isEmpty) return null;
    double? coordinate(Object? value) =>
        value is num && value.isFinite ? value.toDouble() : null;
    return VoltPoint(
      address: address.trim(),
      latitude: coordinate(raw['latitude']),
      longitude: coordinate(raw['longitude']),
    );
  }

  Map<String, dynamic> toJson() => {
    'address': address,
    if (latitude != null) 'latitude': latitude,
    if (longitude != null) 'longitude': longitude,
  };
}

/// Customer-facing projection of `volt_delivery_requests` returned by
/// `POST /api/operations {action: 'volt-customer'}`.
class VoltRequest {
  const VoltRequest({
    required this.id,
    required this.state,
    required this.description,
    required this.pickup,
    required this.destination,
    required this.expiresAt,
    this.amount,
    this.courierName,
    this.courierId,
    this.orderId,
    this.orderNumber,
  });

  final String id;
  final String state;
  final double? amount;
  final String description;
  final VoltPoint pickup;
  final VoltPoint destination;
  final String? courierName;
  final String? courierId;
  final String? orderId;
  final String? orderNumber;
  final DateTime expiresAt;

  static const stageLabels = <String, String>{
    'requested': 'بانتظار عرض المندوب',
    'declined': 'اعتذر المندوب',
    'quoted': 'وصل عرض السعر',
    'expired': 'انتهت المهلة',
    'cart': 'في السلة',
    'awaiting_payment': 'بانتظار إتمام الدفع',
    'ready': 'جاهز للاستلام',
    'with_courier': 'مع المندوب',
    'delivered': 'تم التسليم',
    'cancelled': 'ملغى',
  };

  /// Progress steps shown in the trip timeline.
  static const progressSteps = <String>[
    'طلب العرض',
    'عرض السعر',
    'الدفع',
    'في الطريق',
    'التسليم',
  ];

  String get stageLabel => stageLabels[state] ?? 'قيد المتابعة';

  /// Index into [progressSteps], or -1 for ended/declined trips.
  int get progressIndex => switch (state) {
    'requested' => 0,
    'quoted' => 1,
    'cart' || 'awaiting_payment' => 2,
    'ready' || 'with_courier' => 3,
    'delivered' => 4,
    _ => -1,
  };

  bool get canAccept => state == 'quoted';
  bool get needsPayment => state == 'cart' || state == 'awaiting_payment';
  bool get canRetry => state == 'declined' || state == 'expired';
  bool get canCancel =>
      const {'requested', 'quoted', 'cart', 'awaiting_payment'}.contains(state);
  bool get isFinished =>
      const {'declined', 'expired', 'delivered', 'cancelled'}.contains(state);
  bool get isTracking =>
      (state == 'ready' || state == 'with_courier') && courierId != null;

  static final _uuid = RegExp(
    r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',
    caseSensitive: false,
  );

  static VoltRequest? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final state = raw['state'];
    final pickup = VoltPoint.tryParse(raw['pickup']);
    final destination = VoltPoint.tryParse(raw['destination']);
    final expiresAt = raw['expiresAt'] is String
        ? DateTime.tryParse(raw['expiresAt'] as String)
        : null;
    if (id is! String ||
        !_uuid.hasMatch(id) ||
        state is! String ||
        pickup == null ||
        destination == null ||
        expiresAt == null) {
      return null;
    }
    String? text(Object? value) =>
        value is String && value.trim().isNotEmpty ? value.trim() : null;
    final amount = raw['amount'];
    return VoltRequest(
      id: id,
      state: state,
      amount: amount is num && amount.isFinite ? amount.toDouble() : null,
      description: text(raw['description']) ?? '',
      pickup: pickup,
      destination: destination,
      courierName: text(raw['courierName']),
      courierId: text(raw['courierId']),
      orderId: text(raw['orderId']),
      orderNumber: text(raw['orderNumber']),
      expiresAt: expiresAt,
    );
  }

  static List<VoltRequest> parseList(Object? raw) => raw is List
      ? raw.map(tryParse).whereType<VoltRequest>().toList(growable: false)
      : const [];
}

/// Nearby available courier shown on the Volt radar (anonymised by the server).
class VoltNearbyCourier {
  const VoltNearbyCourier({
    required this.id,
    required this.position,
    required this.vehicleType,
    required this.distanceMeters,
    required this.etaMinutes,
  });

  final String id;
  final LatLng position;
  final String vehicleType;
  final int distanceMeters;
  final int etaMinutes;

  static VoltNearbyCourier? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final lat = raw['latitude'];
    final lng = raw['longitude'];
    final distance = raw['distanceMeters'];
    final eta = raw['etaMinutes'];
    if (lat is! num ||
        lng is! num ||
        !lat.isFinite ||
        !lng.isFinite ||
        lat.abs() > 90 ||
        lng.abs() > 180 ||
        distance is! num ||
        eta is! num) {
      return null;
    }
    final vehicle = raw['vehicleType'];
    return VoltNearbyCourier(
      id: raw['id']?.toString() ?? '',
      position: LatLng(lat.toDouble(), lng.toDouble()),
      vehicleType: vehicle == 'car' || vehicle == 'bicycle'
          ? vehicle as String
          : 'motorcycle',
      distanceMeters: distance.round(),
      etaMinutes: eta.round(),
    );
  }
}

/// Formats an OSRM route the same way as the web `formatVoltRouteMetrics`.
class VoltRouteMetrics {
  const VoltRouteMetrics({
    required this.distanceMeters,
    required this.durationMinutes,
    required this.polyline,
    this.estimated = false,
  });

  final int distanceMeters;
  final int durationMinutes;
  final List<LatLng> polyline;

  /// True when the road route was unavailable and this is a straight-line
  /// estimate (drawn dashed), as the web's estimateFallbackRoute.
  final bool estimated;

  /// Straight line plus 30% for city roads at 35 km/h, like the web fallback.
  factory VoltRouteMetrics.estimate(LatLng from, LatLng to) {
    final straight = const Distance().as(LengthUnit.Meter, from, to);
    final road = (straight * 1.3).round();
    final seconds = road / (35000 / 3600);
    final minutes = (seconds / 60).ceil();
    return VoltRouteMetrics(
      distanceMeters: road,
      durationMinutes: minutes < 2 ? 2 : minutes,
      polyline: [from, to],
      estimated: true,
    );
  }

  String get distanceLabel => distanceMeters < 1000
      ? '$distanceMeters م'
      : '${(distanceMeters / 1000).toStringAsFixed(1)} كم';

  String get durationLabel => durationMinutes >= 3 && durationMinutes <= 10
      ? '$durationMinutes دقائق'
      : '$durationMinutes دقيقة';

  static VoltRouteMetrics? tryParse(Map<String, dynamic> route) {
    final distance = route['distanceMeters'];
    final duration = route['durationSeconds'];
    final rawLine = route['polyline'];
    if (distance is! num || duration is! num || rawLine is! List) return null;
    final line = <LatLng>[];
    for (final point in rawLine) {
      if (point is List &&
          point.length == 2 &&
          point[0] is num &&
          point[1] is num) {
        line.add(
          LatLng((point[0] as num).toDouble(), (point[1] as num).toDouble()),
        );
      }
    }
    if (line.length < 2) return null;
    final seconds = duration.toDouble() < 60 ? 60.0 : duration.toDouble();
    final minutes = (seconds / 60).ceil();
    return VoltRouteMetrics(
      distanceMeters: distance < 0 ? 0 : distance.round(),
      durationMinutes: minutes < 2 ? 2 : minutes,
      polyline: line,
    );
  }
}
