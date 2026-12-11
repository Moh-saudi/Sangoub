import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:sangoub_customer_app/core/services/delivery_service_coverage.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/widgets/store_delivery_label.dart';

// Same cases as src/utils/deliveryPricing.test.ts: the card must show what the
// order API charges.
const customer = LatLng(30.1235, 31.732);
LatLng metersNorth(double meters) =>
    LatLng(customer.latitude + meters / 111195, customer.longitude);

Map<String, dynamic> config({Map<String, dynamic>? pricing}) => {
  'strictMode': true,
  'outsideMessage': 'خارج النطاق',
  'zones': [
    {
      'id': 'zahra-1',
      'name': 'زهرة العاصمة - المرحلة الأولى',
      'city': 'زهرة العاصمة',
      'type': 'circle',
      'center': [customer.latitude, customer.longitude],
      'radiusMeters': 2200,
      'active': true,
      'deliveryFee': {'min': 15, 'max': 20},
    },
    {
      'id': 'unpriced',
      'name': 'بلا تسعير',
      'city': 'بدر',
      'type': 'circle',
      'center': [30.2, 31.8],
      'radiusMeters': 2000,
      'active': true,
    },
  ],
  'pricing': ?pricing,
};

StoreModel store({double? latitude, double? longitude, double? fee = 10}) =>
    StoreModel.fromMap({
      'id': 's1',
      'name': 'متجر',
      'status': 'open',
      'delivery_fee': fee,
      'latitude': latitude,
      'longitude': longitude,
    });

void main() {
  final coverage = DeliveryServiceCoverage.fromConfig(config());

  group('zone delivery fee', () {
    test('next door pays the minimum', () {
      final quote = coverage.quote([metersNorth(80)], customer)!;
      expect(quote.fee, 15);
      expect(quote.zoneName, 'زهرة العاصمة - المرحلة الأولى');
    });

    test('a distant store pays the maximum, never more', () {
      expect(
        coverage.quote([const LatLng(30.1629, 31.6256)], customer)!.fee,
        20,
      );
    });

    test('rises with road distance between the bounds', () {
      final quote = coverage.quote([metersNorth(4000)], customer)!;
      expect(quote.fee, 18);
      expect(quote.routeMeters, 5200);
    });

    test('a store without a location pays the middle of the range', () {
      expect(coverage.quote([null], customer)!.fee, 18);
    });

    test('an extra pickup adds a share of the minimum', () {
      expect(
        coverage.quote([metersNorth(80), metersNorth(150)], customer)!.fee,
        21,
      );
    });

    test('admin distance bounds and stop share apply', () {
      final custom = DeliveryServiceCoverage.fromConfig(
        config(
          pricing: {'nearMeters': 0, 'farMeters': 1000, 'extraStopRatio': 1},
        ),
      );
      expect(
        custom.quote([metersNorth(80), metersNorth(2000)], customer)!.fee,
        35,
      );
    });

    test('no quote outside priced zones', () {
      expect(
        coverage.quote([metersNorth(80)], const LatLng(30.2, 31.8)),
        isNull,
      );
      expect(
        coverage.quote([metersNorth(80)], const LatLng(30.0444, 31.2357)),
        isNull,
      );
      expect(coverage.covers(const LatLng(30.2, 31.8)), isTrue);
    });
  });

  group('store card delivery label', () {
    final near = metersNorth(80);

    test('shows the exact zone fee for the saved address', () {
      expect(
        storeDeliveryLabel(
          store: store(latitude: near.latitude, longitude: near.longitude),
          coverage: coverage,
          latitude: customer.latitude,
          longitude: customer.longitude,
        ),
        contains('15'),
      );
    });

    test('asks for the area while no address is chosen', () {
      expect(
        storeDeliveryLabel(store: store(), coverage: coverage),
        'التوصيل حسب منطقتك',
      );
    });

    test(
      'keeps the store fee outside priced zones and without zone prices',
      () {
        final outside = storeDeliveryLabel(
          store: store(),
          coverage: coverage,
          latitude: 30.2,
          longitude: 31.8,
        );
        expect(outside, contains('10'));
        expect(storeDeliveryLabel(store: store(fee: 0)), 'توصيل مجاني');
        expect(storeDeliveryLabel(store: store(fee: null)), isNull);
      },
    );
  });

  test('names the zone under a map pin and lists zones for drawing', () {
    expect(coverage.zoneNameAt(customer), 'زهرة العاصمة - المرحلة الأولى');
    expect(coverage.zoneNameAt(const LatLng(30.0, 31.2)), isNull);
    expect(coverage.shapes, hasLength(2));
    expect(coverage.shapes.first.radius, 2200);
    expect(coverage.shapes.first.polygon, isNull);
  });
}
