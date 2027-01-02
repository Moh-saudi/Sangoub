import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../../design/design.dart';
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
    this.storeLogo,
  });

  final Future<CourierOnTheWay?> Function() locate;
  final Duration every;

  /// Tests leave the map tiles out.
  final bool showMap;

  /// The picture that marks the store on the map.
  final String? storeLogo;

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

  static String distance(int meters) =>
      meters < 1000 ? '$meters م' : '${(meters / 1000).toStringAsFixed(1)} كم';

  static String freshness(DateTime? at, DateTime now) {
    if (at == null) return '';
    final seconds = now.difference(at).inSeconds;
    if (seconds < 60) return 'محدّث الآن';
    final minutes = seconds ~/ 60;
    return minutes < 60
        ? 'آخر تحديث منذ $minutes دقيقة'
        : 'آخر تحديث منذ وقت طويل';
  }

  @override
  Widget build(BuildContext context) {
    final position = _position;
    if (!_loaded) return const SizedBox.shrink();
    if (position == null) {
      return Text(
        'لم يصل موقع المندوب بعد. اتصل به إذا تأخر.',
        key: const ValueKey('cashier-courier-no-position'),
        style: AppType.work.note(color: Palette.muted),
      );
    }
    final stale =
        position.updatedAt != null &&
        DateTime.now().difference(position.updatedAt!).inMinutes >= 3;
    final meters = position.storeDistanceMeters;
    final headline = meters == null
        ? 'المندوب في الطريق'
        : meters <= 80
        ? 'المندوب على وشك الوصول إلى المتجر'
        : 'المندوب على بعد ${distance(meters)} من المتجر';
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
                style: AppType.work.body(strong: true),
              ),
            ),
            Text(
              freshness(position.updatedAt, DateTime.now()),
              style: AppType.work.note(
                color: stale ? Palette.warning : Palette.muted,
              ),
            ),
          ],
        ),
        if (widget.showMap) ...[
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: Corner.large,
            child: SizedBox(
              height: 170,
              child: AppSwipeShield(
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
                            width: 46,
                            height: 46,
                            child: StoreLogo.pin(
                              url: widget.storeLogo,
                              size: 46,
                            ),
                          ),
                        Marker(
                          point: courier,
                          width: 46,
                          height: 46,
                          child: CourierPhoto.pin(
                            url: position.avatarUrl,
                            color: Palette.info,
                            size: 46,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
