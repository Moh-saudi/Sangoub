import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/providers/courier_picker_controller.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_courier_tracker.dart';
import 'package:sangoub_customer_app/screens/cashier/courier_picker_screen.dart';
import 'package:sangoub_customer_app/widgets/app_image.dart';
import 'package:sangoub_customer_app/widgets/courier_photo.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

/// The Sangoub courier, shown in place of a missing photo.
final _defaults = find.image(const AssetImage(CourierPhoto.defaultAsset));

class _Service extends CashierService {
  _Service(this.state) : super(token: () async => 'token');
  final DispatchState state;

  @override
  Future<DispatchState> dispatchState(String orderId, String storeId) async =>
      state;
}

/// A drawn face, standing in for a courier's photo in the screenshots.
Future<String> _face(Color shirt, Color wall) async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  void circle(double x, double y, double r, Color color) =>
      canvas.drawCircle(Offset(x, y), r, Paint()..color = color);
  canvas.drawRect(const Rect.fromLTWH(0, 0, 200, 200), Paint()..color = wall);
  circle(100, 215, 75, shirt);
  circle(100, 78, 44, const Color(0xFF3B2314));
  circle(100, 92, 38, const Color(0xFFC68642));
  circle(86, 90, 4, Colors.black);
  circle(114, 90, 4, Colors.black);
  final image = await recorder.endRecording().toImage(200, 200);
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  return 'data:image/png;base64,${base64Encode(bytes!.buffer.asUint8List())}';
}

Widget _screen(DispatchState state) => MaterialApp(
  debugShowCheckedModeBanner: false,
  home: CourierPickerScreen(
    controller: CourierPickerController(
      orderId: 'o',
      storeId: 's',
      service: _Service(state),
      refreshEvery: const Duration(hours: 1),
    ),
    order: CashierOrder.fromMap({
      'id': 'o',
      'orderNumber': '77',
      'orderStatus': 'ready',
      'createdAt': '2026-12-28T10:00:00Z',
      'items': const [],
      'paymentReady': true,
    }, 's'),
  ),
);

void main() {
  setUpAll(loadBundledTestFonts);

  test('the photo is read for every place a cashier sees the courier', () {
    const photo = 'https://x.test/a.jpg';
    final state = DispatchState.fromMap({
      'couriers': [
        {'id': 'a', 'name': 'A', 'avatarUrl': photo},
        {'id': 'b', 'name': 'B', 'avatarUrl': 'http://x.test/b.jpg'},
        {'id': 'c', 'name': 'C'},
      ],
      'assigned': {'courierId': 'a', 'name': 'A', 'avatarUrl': photo},
    });
    expect(state.couriers.map((c) => c.avatarUrl), [photo, null, null]);
    expect(state.assignedAvatarUrl, photo);
    final order = CashierOrder.fromMap({'courierAvatarUrl': photo}, 's');
    expect(order.courierAvatarUrl, photo);
    expect(CashierOrder.fromMap({}, 's').courierAvatarUrl, isNull);
    final position = CourierOnTheWay.fromMap({
      'coordinates': {'latitude': 30.0, 'longitude': 31.0},
      'avatarUrl': photo,
    })!;
    expect(position.avatarUrl, photo);
  });

  testWidgets(
    'no photo, or one that does not load, shows the Sangoub courier',
    (tester) async {
      for (final url in [null, '', 'data:image/png;base64,AAAA']) {
        await tester.pumpWidget(
          MaterialApp(
            home: CourierPhoto(key: UniqueKey(), url: url),
          ),
        );
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 200)),
        );
        await tester.pump(const Duration(seconds: 1));
        expect(_defaults, findsOneWidget);
      }
    },
  );

  testWidgets('the cashier sees the courier himself in the list, on the map '
      'and on his way', (tester) async {
    // The map tiles cannot load in a test; anything else still fails it.
    final report = FlutterError.onError;
    FlutterError.onError = (details) {
      if (!'${details.exception}'.contains('tile.openstreetmap.org')) {
        report?.call(details);
      }
    };
    addTearDown(() => FlutterError.onError = report);
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final faces = (await tester.runAsync(
      () => Future.wait([
        _face(const Color(0xFF047857), const Color(0xFFCBD5E1)),
        _face(const Color(0xFF1D4ED8), const Color(0xFFFDE68A)),
      ]),
    ))!;

    Future<void> show(DispatchState state, String shot) async {
      await tester.pumpWidget(_screen(state));
      await tester.pump();
      await tester.runAsync(
        () => precacheImage(
          const AssetImage(CourierPhoto.defaultAsset),
          tester.element(find.byType(CourierPickerScreen)),
        ),
      );
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 300)),
      );
      await tester.pump(const Duration(milliseconds: 300));
      if (_shots) {
        await expectLater(
          find.byType(MaterialApp),
          matchesGoldenFile('volt_shots/$shot.png'),
        );
      }
    }

    await show(
      DispatchState(
        ready: true,
        storeLatitude: 30.0,
        storeLongitude: 31.0,
        couriers: [
          DispatchCourier(
            id: 'a',
            name: 'سامح',
            own: true,
            avatarUrl: faces[0],
            distanceMeters: 120,
            latitude: 30.001,
            longitude: 31.0012,
          ),
          DispatchCourier(
            id: 'b',
            name: 'كريم',
            own: false,
            avatarUrl: faces[1],
            distanceMeters: 300,
            latitude: 29.9985,
            longitude: 31.002,
          ),
          const DispatchCourier(
            id: 'c',
            name: 'محمود',
            own: false,
            distanceMeters: 450,
            latitude: 30.002,
            longitude: 30.998,
          ),
        ],
      ),
      'courier_photos_list',
    );
    // Two photos, each in the list and on the map; the third has the default.
    expect(find.byType(CourierPhoto), findsNWidgets(6));
    expect(
      find.descendant(
        of: find.byType(CourierPhoto),
        matching: find.byType(AppImage),
      ),
      findsNWidgets(4),
    );
    expect(_defaults, findsNWidgets(2));

    await tester.pumpWidget(const SizedBox());
    await show(
      DispatchState(
        ready: true,
        storeLatitude: 30.0,
        storeLongitude: 31.0,
        couriers: const [],
        assignedName: 'كريم',
        assignedPhone: '010',
        assignedAvatarUrl: faces[1],
        assignedVehicle: 'motorcycle',
        assignedOrderStatus: 'ready',
        assignedLatitude: 29.9985,
        assignedLongitude: 31.002,
        assignedDistanceMeters: 300,
      ),
      'courier_photos_tracking',
    );
    expect(find.byType(CourierPhoto), findsNWidgets(2));
    expect(_defaults, findsNothing);
    await tester.pumpWidget(const SizedBox());
    FlutterError.onError = report;
  });
}
