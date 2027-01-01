import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';

import '../../widgets/courier_photo.dart';

/// Where the courier who took an order is, as the server reports it to the
/// store.
class CourierOnTheWay {
  const CourierOnTheWay({
    required this.latitude,
    required this.longitude,
    required this.updatedAt,
    this.comingToStore = true,
    this.avatarUrl,
    this.storeLatitude,
    this.storeLongitude,
    this.storeDistanceMeters,
  });

  /// Null when the server has no usable position for the courier yet.
  static CourierOnTheWay? fromMap(Object? value) {
    if (value is! Map) return null;
    final point = value['coordinates'];
    if (point is! Map) return null;
    final latitude = (point['latitude'] as num?)?.toDouble();
    final longitude = (point['longitude'] as num?)?.toDouble();
    if (latitude == null || longitude == null) return null;
    final store = value['store'];
    final photo = '${value['avatarUrl'] ?? ''}';
    return CourierOnTheWay(
      latitude: latitude,
      longitude: longitude,
      updatedAt: DateTime.tryParse('${value['updatedAt']}')?.toLocal(),
      comingToStore: value['comingToStore'] != false,
      avatarUrl: photo.startsWith('https://') ? photo : null,
      storeLatitude: store is Map
          ? (store['latitude'] as num?)?.toDouble()
          : null,
      storeLongitude: store is Map
          ? (store['longitude'] as num?)?.toDouble()
          : null,
      storeDistanceMeters: (value['storeDistanceMeters'] as num?)?.round(),
    );
  }

  final double latitude;
  final double longitude;
  final DateTime? updatedAt;
  final bool comingToStore;

  /// The courier's own photo, when he added one.
  final String? avatarUrl;
  final double? storeLatitude;
  final double? storeLongitude;
  final int? storeDistanceMeters;

  bool get hasStore => storeLatitude != null && storeLongitude != null;
}

/// "المندوب فين دلوقتي": a small map with the store and the courier, the
/// distance between them and how fresh the position is, renewed every few
/// seconds while it is on screen.
class CashierCourierTracker extends StatefulWidget {
  const CashierCourierTracker({
    super.key,
    required this.locate,
    this.every = const Duration(seconds: 10),
    this.showMap = true,
  });

  final Future<CourierOnTheWay?> Function() locate;
  final Duration every;

  /// Tests leave the map tiles out.
  final bool showMap;

  @override
  State<CashierCourierTracker> createState() => _CashierCourierTrackerState();
}

class _CashierCourierTrackerState extends State<CashierCourierTracker> {
  CourierOnTheWay? _position;
  bool _loaded = false;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
    _timer = Timer.periodic(widget.every, (_) => unawaited(_load()));
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final position = await widget.locate();
      if (!mounted) return;
      setState(() {
        _position = position;
        _loaded = true;
      });
    } catch (_) {
      if (mounted) setState(() => _loaded = true);
    }
  }

  static TextStyle _text(
    double size, {
    Color color = const Color(0xFF0F172A),
    FontWeight weight = FontWeight.w600,
  }) => GoogleFonts.cairo(fontSize: size, color: color, fontWeight: weight);

  static String distance(int meters) =>
      meters < 1000 ? '$meters م' : '${(meters / 1000).toStringAsFixed(1)} كم';

  static String freshness(DateTime? at, DateTime now) {
    if (at == null) return '';
    final seconds = now.difference(at).inSeconds;
    if (seconds < 60) return 'محدّث دلوقتي';
    final minutes = seconds ~/ 60;
    return minutes < 60 ? 'آخر تحديث من $minutes دقيقة' : 'آخر تحديث من بدري';
  }

  @override
  Widget build(BuildContext context) {
    final position = _position;
    if (!_loaded) return const SizedBox.shrink();
    if (position == null) {
      return Text(
        'لسه موقع المندوب ماوصلش. لو اتأخر كلّمه.',
        key: const ValueKey('cashier-courier-no-position'),
        style: _text(12.5, color: const Color(0xFF64748B)),
      );
    }
    final stale =
        position.updatedAt != null &&
        DateTime.now().difference(position.updatedAt!).inMinutes >= 3;
    final meters = position.storeDistanceMeters;
    final headline = meters == null
        ? 'المندوب في الطريق'
        : meters <= 80
        ? 'المندوب وصل المحل تقريبًا'
        : 'المندوب على بعد ${distance(meters)} من المحل';
    final courier = LatLng(position.latitude, position.longitude);
    final store = position.hasStore
        ? LatLng(position.storeLatitude!, position.storeLongitude!)
        : null;
    return Column(
      key: const ValueKey('cashier-courier-tracker'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                headline,
                key: const ValueKey('cashier-courier-distance'),
                style: _text(14, weight: FontWeight.w800),
              ),
            ),
            Text(
              freshness(position.updatedAt, DateTime.now()),
              style: _text(
                12,
                color: stale
                    ? const Color(0xFFB45309)
                    : const Color(0xFF64748B),
              ),
            ),
          ],
        ),
        if (widget.showMap) ...[
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: SizedBox(
              height: 170,
              child: FlutterMap(
                options: MapOptions(
                  initialCameraFit: store == null
                      ? null
                      : CameraFit.coordinates(
                          coordinates: [courier, store],
                          padding: const EdgeInsets.all(36),
                          maxZoom: 17,
                        ),
                  initialCenter: courier,
                  initialZoom: 15,
                  interactionOptions: const InteractionOptions(
                    flags: InteractiveFlag.pinchZoom | InteractiveFlag.drag,
                  ),
                ),
                children: [
                  TileLayer(
                    urlTemplate:
                        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    userAgentPackageName: 'com.el7lm.sangoub',
                  ),
                  MarkerLayer(
                    markers: [
                      if (store != null)
                        Marker(
                          point: store,
                          width: 34,
                          height: 34,
                          child: const _Pin(
                            icon: Icons.storefront_rounded,
                            color: Color(0xFF0F172A),
                          ),
                        ),
                      Marker(
                        point: courier,
                        width: 46,
                        height: 46,
                        child: CourierPhoto.pin(
                          url: position.avatarUrl,
                          color: const Color(0xFFFF5900),
                          size: 46,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _Pin extends StatelessWidget {
  const _Pin({required this.icon, required this.color});

  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      color: color,
      shape: BoxShape.circle,
      border: Border.all(color: Colors.white, width: 2.5),
      boxShadow: const [
        BoxShadow(
          color: Color(0x33000000),
          blurRadius: 6,
          offset: Offset(0, 2),
        ),
      ],
    ),
    child: Icon(icon, color: Colors.white, size: 18),
  );
}
