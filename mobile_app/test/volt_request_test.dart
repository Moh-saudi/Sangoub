import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:sangoub_customer_app/models/volt_request.dart';

const _id = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b';

Map<String, dynamic> _row({String state = 'quoted', Object? amount = 45.5}) => {
  'id': _id,
  'state': state,
  'amount': amount,
  'description': ' مفاتيح الشقة ',
  'pickup': {'address': 'برج 1', 'latitude': 30.01, 'longitude': 31.73},
  'destination': {'address': 'مبنى 2'},
  'courierName': 'أحمد',
  'courierId': null,
  'orderId': null,
  'orderNumber': null,
  'expiresAt': '2026-12-10T12:00:00.000Z',
};

void main() {
  test('parses the customer projection returned by volt-customer', () {
    final request = VoltRequest.tryParse(_row())!;
    expect(request.amount, 45.5);
    expect(request.description, 'مفاتيح الشقة');
    expect(request.pickup.hasCoordinates, isTrue);
    // Couriers see addresses only; customers may also get points without
    // coordinates and must still parse.
    expect(request.destination.hasCoordinates, isFalse);
    expect(request.stageLabel, 'وصل عرض السعر');
    expect(request.canAccept, isTrue);
    expect(request.canCancel, isTrue);
  });

  test('rejects rows without a valid id, points or expiry', () {
    expect(VoltRequest.tryParse({..._row(), 'id': 'abc'}), isNull);
    expect(VoltRequest.tryParse({..._row(), 'pickup': null}), isNull);
    expect(VoltRequest.tryParse({..._row(), 'expiresAt': 1}), isNull);
    expect(VoltRequest.parseList([_row(), 'bad', null]), hasLength(1));
    expect(VoltRequest.parseList(null), isEmpty);
  });

  test('maps states to the web progress timeline and actions', () {
    int progress(String state) =>
        VoltRequest.tryParse(_row(state: state))!.progressIndex;
    expect(progress('requested'), 0);
    expect(progress('quoted'), 1);
    expect(progress('cart'), 2);
    expect(progress('awaiting_payment'), 2);
    expect(progress('ready'), 3);
    expect(progress('with_courier'), 3);
    expect(progress('delivered'), 4);
    expect(progress('declined'), -1);

    final cart = VoltRequest.tryParse(_row(state: 'cart'))!;
    expect(cart.needsPayment, isTrue);
    expect(cart.canAccept, isFalse);
    final expired = VoltRequest.tryParse(_row(state: 'expired'))!;
    expect(expired.canRetry, isTrue);
    expect(expired.canCancel, isFalse);
    expect(expired.isFinished, isTrue);
  });

  test('only tracks a courier once the server reveals the courier id', () {
    expect(
      VoltRequest.tryParse(_row(state: 'with_courier'))!.isTracking,
      isFalse,
    );
    final tracked = VoltRequest.tryParse({
      ..._row(state: 'with_courier'),
      'courierId': 'c0ffee00-0000-4000-8000-000000000001',
    })!;
    expect(tracked.isTracking, isTrue);
  });

  test('formats route metrics like the web formatVoltRouteMetrics', () {
    final short = VoltRouteMetrics.tryParse({
      'distanceMeters': 640.4,
      'durationSeconds': 20,
      'polyline': [
        [30.0, 31.0],
        [30.1, 31.1],
      ],
    })!;
    expect(short.distanceLabel, '640 م');
    expect(short.durationLabel, '2 دقيقة');

    final long = VoltRouteMetrics.tryParse({
      'distanceMeters': 4250,
      'durationSeconds': 400,
      'polyline': [
        [30.0, 31.0],
        [30.1, 31.1],
      ],
    })!;
    expect(long.distanceLabel, '4.3 كم');
    expect(long.durationLabel, '7 دقائق');
    expect(
      VoltRouteMetrics.tryParse({
        'distanceMeters': 1,
        'durationSeconds': 1,
        'polyline': [
          [30.0, 31.0],
        ],
      }),
      isNull,
    );
  });

  test('parses anonymised nearby couriers and normalises vehicles', () {
    final courier = VoltNearbyCourier.tryParse({
      'id': 'c-1',
      'latitude': 30.02,
      'longitude': 31.74,
      'vehicleType': 'truck',
      'distanceMeters': 812.6,
      'etaMinutes': 3,
    })!;
    expect(courier.vehicleType, 'motorcycle');
    expect(courier.distanceMeters, 813);
    expect(
      VoltNearbyCourier.tryParse({'latitude': 200, 'longitude': 0}),
      isNull,
    );
  });

  test('without the road service the route is a dashed straight estimate', () {
    const from = LatLng(30.1235, 31.732);
    const to = LatLng(30.1325, 31.732); // about 1 km north
    final route = VoltRouteMetrics.estimate(from, to);
    expect(route.estimated, isTrue);
    expect(route.polyline, [from, to]);
    expect(route.distanceMeters, inInclusiveRange(1280, 1320));
    expect(route.durationMinutes, 3);
  });
}
