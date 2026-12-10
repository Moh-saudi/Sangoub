import 'dart:math' as math;

import 'package:latlong2/latlong.dart' show LatLng;

import 'supabase_service.dart';

class DeliveryServiceCoverage {
  const DeliveryServiceCoverage._(
    this.strictMode,
    this.outsideMessage,
    this._areas,
  );

  final bool strictMode;
  final String outsideMessage;
  final List<({LatLng center, double radius, List<LatLng>? polygon})> _areas;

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
    final areas = <({LatLng center, double radius, List<LatLng>? polygon})>[];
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
      areas.add((center: center, radius: radius.toDouble(), polygon: polygon));
    }
    final label = (config['outsideMessage'] as String).trim();
    return DeliveryServiceCoverage._(
      config['strictMode'] as bool,
      label.isEmpty ? 'خارج النطاق' : label,
      areas,
    );
  }

  bool covers(LatLng point) => _areas.any((area) {
    final polygon = area.polygon;
    return polygon == null
        ? _distance(point, area.center) <= area.radius
        : _insidePolygon(point, polygon);
  });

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
