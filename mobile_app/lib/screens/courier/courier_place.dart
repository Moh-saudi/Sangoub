import 'dart:math' as math;

import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

/// The phone's last known place, only when location is already allowed: this
/// never asks for the permission itself.
Future<LatLng?> courierLastKnownPlace() async {
  try {
    final permission = await Geolocator.checkPermission();
    if (permission != LocationPermission.always &&
        permission != LocationPermission.whileInUse) {
      return null;
    }
    final position = await Geolocator.getLastKnownPosition();
    return position == null
        ? null
        : LatLng(position.latitude, position.longitude);
  } catch (_) {
    return null;
  }
}

double straightMeters(LatLng from, LatLng to) =>
    const Distance().as(LengthUnit.Meter, from, to);

/// A straight line stretched to roads, as the web portal does.
double roadKm(double meters) => math.max(0.1, meters / 1000 * 1.35);

String courierKm(double km) {
  final text = km.toStringAsFixed(km >= 10 ? 0 : 1);
  return '${text.endsWith('.0') ? text.substring(0, text.length - 2) : text} كم';
}

/// About how long [km] of road takes, parking and stairs included.
String courierMinutes(double km) {
  final minutes = math.max(3, (km * 2.5 + 3).round());
  return minutes <= 10 ? '$minutes دقائق' : '$minutes دقيقة';
}
