import 'dart:math' as math;

import 'package:latlong2/latlong.dart' show LatLng;

import 'supabase_service.dart';

typedef _Area = ({
  String name,
  LatLng center,
  double radius,
  List<LatLng>? polygon,
  ({double min, double max})? fee,
});

/// The delivery price for one trip, computed exactly as the order API does
/// (src/utils/deliveryPricing.ts), so a store card shows what checkout charges.
class DeliveryFareQuote {
  const DeliveryFareQuote({
    required this.zoneName,
    required this.min,
    required this.max,
    required this.fee,
    required this.routeMeters,
  });

  final String zoneName;
  final double min;
  final double max;
  final double fee;

  /// Estimated road distance, or null when the store has no saved location.
  final double? routeMeters;
}

class DeliveryServiceCoverage {
  const DeliveryServiceCoverage._(
    this.strictMode,
    this.outsideMessage,
    this._areas, {
    this.nearMeters = 1500,
    this.farMeters = 10000,
    this.extraStopRatio = 0.4,
    this.pricePerKm = 0,
  });

  final bool strictMode;
  final String outsideMessage;
  final List<_Area> _areas;
  final double nearMeters;
  final double farMeters;
  final double extraStopRatio;
  final double pricePerKm;

  /// True when at least one active zone has a delivery price range.
  bool get hasZonePricing => _areas.any((area) => area.fee != null);

  static const _roadFactor = 1.3;

  static Future<DeliveryServiceCoverage> load() async {
    final row = await SupabaseService().client
        .from('delivery_service_coverage')
        .select('config')
        .eq('id', true)
        .single();
    return DeliveryServiceCoverage.fromConfig(row['config']);
  }

  factory DeliveryServiceCoverage.fromConfig(Object? config) {
    if (config is! Map ||
        config['strictMode'] is! bool ||
        config['zones'] is! List ||
        config['outsideMessage'] is! String) {
      throw const FormatException('Invalid delivery coverage');
    }
    final areas = <_Area>[];
    for (final zone in config['zones'] as List) {
      if (zone is! Map || zone['active'] is! bool) {
        throw const FormatException('Invalid delivery zone');
      }
      if (zone['active'] != true) continue;
      final center = _point(zone['center']);
      final radius = zone['radiusMeters'];
      final type = zone['type'];
      if (radius is! num ||
          !radius.isFinite ||
          radius <= 0 ||
          (type != 'circle' && type != 'polygon')) {
        throw const FormatException('Invalid delivery zone');
      }
      List<LatLng>? polygon;
      if (type == 'polygon') {
        final vertices = zone['polygon'];
        if (vertices is! List || vertices.length < 3) {
          throw const FormatException('Invalid delivery polygon');
        }
        polygon = vertices.map(_point).toList(growable: false);
      }
      areas.add((
        name: zone['name'] is String ? (zone['name'] as String).trim() : '',
        center: center,
        radius: radius.toDouble(),
        polygon: polygon,
        fee: _fee(zone['deliveryFee']),
      ));
    }
    final label = (config['outsideMessage'] as String).trim();
    final pricing = config['pricing'];
    double? setting(String key) {
      final value = pricing is Map ? pricing[key] : null;
      return value is num && value.isFinite ? value.toDouble() : null;
    }

    final near = setting('nearMeters');
    final far = setting('farMeters');
    final ratio = setting('extraStopRatio');
    final perKm = setting('pricePerKm');
    final validPerKm = perKm != null && perKm >= 0 && perKm <= 200 ? perKm : 0.0;
    final validPricing =
        near != null &&
        far != null &&
        ratio != null &&
        near >= 0 &&
        far > near &&
        ratio >= 0 &&
        ratio <= 2;
    return DeliveryServiceCoverage._(
      config['strictMode'] as bool,
      label.isEmpty ? 'خارج النطاق' : label,
      areas,
      nearMeters: validPricing ? near : 1500,
      farMeters: validPricing ? far : 10000,
      extraStopRatio: validPricing ? ratio : 0.4,
      pricePerKm: validPerKm,
    );
  }

  static ({double min, double max})? _fee(Object? raw) {
    if (raw is! Map || raw['min'] is! num || raw['max'] is! num) return null;
    final min = (raw['min'] as num).toDouble();
    final max = (raw['max'] as num).toDouble();
    if (!min.isFinite || !max.isFinite || min < 0 || max < min || max > 1000) {
      return null;
    }
    return (min: min, max: max);
  }

  _Area? _areaAt(LatLng point) {
    for (final area in _areas) {
      final polygon = area.polygon;
      final inside = polygon == null
          ? _distance(point, area.center) <= area.radius
          : _insidePolygon(point, polygon);
      if (inside) return area;
    }
    return null;
  }

  _Area? _nearestArea(LatLng point) {
    _Area? best;
    var bestDistance = double.infinity;
    for (final area in _areas) {
      final d = _distance(point, area.center);
      if (d < bestDistance) {
        bestDistance = d;
        best = area;
      }
    }
    return best;
  }

  /// The delivery fee from [pickups] to [destination], or null when the
  /// destination is outside every priced zone (unless !strictMode with pricePerKm).
  DeliveryFareQuote? quote(List<LatLng?> pickups, LatLng destination) {
    if (pickups.isEmpty || pickups.length > 4) return null;
    double? route;
    if (pickups.every((point) => point != null)) {
      route = _shortestRoute(pickups.cast<LatLng>(), destination) * _roadFactor;
    }

    final area = _areaAt(destination);
    final range = area?.fee;
    if (area != null && range != null) {
      final double base;
      if (pricePerKm > 0 && range.max > range.min) {
        if (route == null) {
          base = ((range.min + range.max) / 2).ceilToDouble();
        } else {
          final extraKm = math.max(0.0, (route - nearMeters) / 1000.0);
          base = math.min(
            range.max,
            (range.min + extraKm * pricePerKm).ceilToDouble(),
          );
        }
      } else {
        final share = route == null
            ? 0.5
            : ((route - nearMeters) / (farMeters - nearMeters)).clamp(0.0, 1.0);
        base = (range.min + (range.max - range.min) * share).ceilToDouble();
      }
      final extra =
          (range.min * extraStopRatio).ceilToDouble() * (pickups.length - 1);
      return DeliveryFareQuote(
        zoneName: area.name,
        min: range.min,
        max: range.max,
        fee: base + extra,
        routeMeters: route?.roundToDouble(),
      );
    }

    if (area == null && !strictMode && pricePerKm > 0) {
      final nearest = _nearestArea(destination);
      final nearestRange = nearest?.fee;
      if (nearest != null && nearestRange != null) {
        final effectiveMeters = route ?? nearMeters;
        final extraKm = math.max(0.0, (effectiveMeters - nearMeters) / 1000.0);
        final base =
            (nearestRange.min + extraKm * pricePerKm).ceilToDouble();
        final extra =
            (nearestRange.min * extraStopRatio).ceilToDouble() *
            (pickups.length - 1);
        return DeliveryFareQuote(
          zoneName: nearest.name,
          min: nearestRange.min,
          max: base,
          fee: base + extra,
          routeMeters: route?.roundToDouble(),
        );
      }
    }

    return null;
  }

  static double _shortestRoute(List<LatLng> pickups, LatLng destination) {
    if (pickups.length == 1) return _distance(pickups.first, destination);
    var best = double.infinity;
    void visit(LatLng current, List<LatLng> left, double total) {
      if (total >= best) return;
      if (left.isEmpty) {
        best = math.min(best, total + _distance(current, destination));
        return;
      }
      for (var i = 0; i < left.length; i++) {
        visit(
          left[i],
          [...left]..removeAt(i),
          total + _distance(current, left[i]),
        );
      }
    }

    for (var i = 0; i < pickups.length; i++) {
      visit(pickups[i], [...pickups]..removeAt(i), 0);
    }
    return best;
  }

  bool covers(LatLng point) => _areaAt(point) != null;

  /// The name of the zone containing [point]: empty for an unnamed zone,
  /// null outside every zone.
  String? zoneNameAt(LatLng point) => _areaAt(point)?.name;

  /// The active zones, for drawing them on a map.
  List<({LatLng center, double radius, List<LatLng>? polygon})> get shapes => [
    for (final area in _areas)
      (center: area.center, radius: area.radius, polygon: area.polygon),
  ];

  static LatLng _point(Object? raw) {
    if (raw is! List || raw.length != 2 || raw[0] is! num || raw[1] is! num) {
      throw const FormatException('Invalid coverage coordinates');
    }
    final lat = (raw[0] as num).toDouble();
    final lng = (raw[1] as num).toDouble();
    if (!lat.isFinite || !lng.isFinite || lat.abs() > 90 || lng.abs() > 180) {
      throw const FormatException('Invalid coverage coordinates');
    }
    return LatLng(lat, lng);
  }

  static double _distance(LatLng a, LatLng b) {
    const toRadians = math.pi / 180;
    final lat = math.sin((b.latitude - a.latitude) * toRadians / 2);
    final lng = math.sin((b.longitude - a.longitude) * toRadians / 2);
    final distance =
        lat * lat +
        math.cos(a.latitude * toRadians) *
            math.cos(b.latitude * toRadians) *
            lng *
            lng;
    return 2 *
        6371000 *
        math.atan2(math.sqrt(distance), math.sqrt(1 - distance));
  }

  static bool _insidePolygon(LatLng point, List<LatLng> polygon) {
    var inside = false;
    for (int i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      final a = polygon[i];
      final b = polygon[j];
      if ((a.longitude > point.longitude) != (b.longitude > point.longitude) &&
          point.latitude <
              (b.latitude - a.latitude) *
                      (point.longitude - a.longitude) /
                      (b.longitude - a.longitude + 1e-12) +
                  a.latitude) {
        inside = !inside;
      }
    }
    return inside;
  }
}
