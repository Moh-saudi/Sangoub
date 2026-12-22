import 'dart:async';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart' show LatLng;

import '../../providers/cart_provider.dart';
import 'api_service.dart';
import 'delivery_service_coverage.dart';

/// Finds the customer's location once when the app opens, so the header
/// shows where they are and prices use it before they choose an address.
/// The customer confirms it, with its details, when they order.
class AutoDeliveryLocation {
  AutoDeliveryLocation._();

  static bool _tried = false;

  /// Runs once per app start, and only while no delivery location is chosen.
  /// [hasChosenLocation] is read again after the slow steps, so a location
  /// the customer picks meanwhile is never overwritten.
  static Future<void> detect(
    CartProvider cart, {
    required bool Function() hasChosenLocation,
  }) async {
    if (_tried || kIsWeb || hasChosenLocation()) return;
    _tried = true;
    try {
      if (!await Geolocator.isLocationServiceEnabled()) return;
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission != LocationPermission.whileInUse &&
          permission != LocationPermission.always) {
        return;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
      if (position.isMocked || hasChosenLocation()) return;
      final point = LatLng(position.latitude, position.longitude);

      var zone = '';
      try {
        final coverage = await DeliveryServiceCoverage.load();
        zone = coverage.zoneNameAt(point) ?? '';
      } catch (_) {
        // The zone name is only a nicer label; the street name still works.
      }

      var street = '';
      var area = '';
      try {
        final results = await ApiService().searchOsm(
          latitude: point.latitude,
          longitude: point.longitude,
        );
        final place = results.isEmpty ? null : results.first;
        final address = place?['address'];
        if (address is Map) {
          String pick(List<String> keys) {
            for (final key in keys) {
              final value = address[key];
              if (value is String && value.trim().isNotEmpty) {
                return value.trim();
              }
            }
            return '';
          }

          final road = pick(['road', 'pedestrian', 'street']);
          area = pick([
            'neighbourhood',
            'quarter',
            'suburb',
            'city_district',
            'town',
            'city',
          ]);
          street = [
            pick(['house_number']),
            road,
            area,
            pick(['city', 'town', 'village']),
          ].where((part) => part.isNotEmpty).toSet().join('، ');
        }
      } catch (_) {
        // Without a street name the zone name is used as the address.
      }

      final placeName = zone.isNotEmpty ? zone : area;
      final address = street.isNotEmpty ? street : placeName;
      if (address.isEmpty || hasChosenLocation()) return;
      cart.setDetectedLocation(
        placeName: placeName,
        address: address,
        latitude: point.latitude,
        longitude: point.longitude,
      );
    } on TimeoutException {
      // No GPS fix in time: the header keeps asking the customer to choose.
    } catch (_) {
      // Location is optional here; the customer can always choose it.
    }
  }
}
