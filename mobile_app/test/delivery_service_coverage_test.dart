import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:sangoub_customer_app/core/services/delivery_service_coverage.dart';

void main() {
  const circle = {
    'type': 'circle',
    'active': true,
    'center': [30.0175, 31.7375],
    'radiusMeters': 2800,
  };

  test('matches active circles and polygons from the same coverage config', () {
    final coverage = DeliveryServiceCoverage.fromConfig({
      'strictMode': true,
      'outsideMessage': 'هذا العنوان خارج التغطية',
      'zones': [
        circle,
        {
          ...circle,
          'active': false,
          'center': [31.2, 29.9],
        },
        {
          'type': 'polygon',
          'active': true,
          'center': [30.125, 31.775],
          'radiusMeters': 3000,
          'polygon': [
            [30.12, 31.77],
            [30.12, 31.78],
            [30.13, 31.78],
            [30.13, 31.77],
          ],
        },
      ],
    });
    expect(coverage.strictMode, isTrue);
    expect(coverage.outsideMessage, 'هذا العنوان خارج التغطية');
    expect(coverage.covers(const LatLng(30.0175, 31.7375)), isTrue);
    expect(coverage.covers(const LatLng(30.125, 31.775)), isTrue);
    expect(coverage.covers(const LatLng(30.134, 31.775)), isFalse);
    expect(coverage.covers(const LatLng(31.2, 29.9)), isFalse);
  });

  test('respects warning-only mode and intentionally empty coverage', () {
    final coverage = DeliveryServiceCoverage.fromConfig({
      'strictMode': false,
      'outsideMessage': '',
      'zones': [],
    });
    expect(coverage.strictMode, isFalse);
    expect(coverage.outsideMessage, 'خارج النطاق');
    expect(coverage.covers(const LatLng(30.0175, 31.7375)), isFalse);
  });
}
