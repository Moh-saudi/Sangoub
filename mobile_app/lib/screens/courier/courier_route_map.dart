import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../core/services/courier_service.dart';
import '../../design/design.dart';
import '../../widgets/courier_photo.dart';

/// The order on a map: the stores to pick up from under their own pictures,
/// the customer, and the courier, with the next leg of the trip between them.
class CourierRouteMap extends StatefulWidget {
  const CourierRouteMap({
    super.key,
    required this.task,
    this.courier,
    this.avatarUrl,
  });

  final CourierTask task;

  /// The courier's last shared position, when they are available.
  final Position? courier;

  /// The courier's own photo.
  final String? avatarUrl;

  @override
  State<CourierRouteMap> createState() => _CourierRouteMapState();
}

class _CourierRouteMapState extends State<CourierRouteMap> {
  LatLng? _here;

  @override
  void initState() {
    super.initState();
    final shared = widget.courier;
    if (shared != null) {
      _here = LatLng(shared.latitude, shared.longitude);
    } else {
      _locate();
    }
  }

  /// Uses the phone's last known position only if location is already
  /// allowed; the map never asks for permission itself.
  Future<void> _locate() async {
    try {
      final permission = await Geolocator.checkPermission();
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        return;
      }
      final position = await Geolocator.getLastKnownPosition();
      if (position != null && mounted) {
        setState(() => _here = LatLng(position.latitude, position.longitude));
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.task;
    final stores = [
      for (final point in task.pickupPoints)
        if (point.latitude != null && point.longitude != null)
          (point: point, at: LatLng(point.latitude!, point.longitude!)),
    ];
    final customer = task.latitude != null && task.longitude != null
        ? LatLng(task.latitude!, task.longitude!)
        : null;
    final points = [?_here, for (final store in stores) store.at, ?customer];
    if (stores.isEmpty && customer == null) return const SizedBox.shrink();

    // The next leg: to the stores still to visit, then to the customer.
    final route = <LatLng>[
      ?_here,
      if (!task.onTheWay && !task.received)
        for (final store in stores)
          if (!store.point.pickedUp) store.at,
      ?customer,
    ];
    final distance = _roadKm(route);

    return AppCard(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            height: 200,
            // Dragging the map must not turn the page.
            child: AppSwipeShield(
              child: FlutterMap(
                options: MapOptions(
                  initialCenter: points.first,
                  initialZoom: 15,
                  initialCameraFit: points.length > 1
                      ? CameraFit.coordinates(
                          coordinates: points,
                          padding: const EdgeInsets.all(40),
                          maxZoom: 16,
                        )
                      : null,
                  interactionOptions: const InteractionOptions(
                    flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
                  ),
                ),
                children: [
                  TileLayer(
                    urlTemplate:
                        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    userAgentPackageName: 'com.el7lm.sangoub',
                  ),
                  if (route.length > 1)
                    PolylineLayer(
                      polylines: [
                        Polyline(
                          points: route,
                          strokeWidth: 4,
                          color: Palette.primary,
                        ),
                      ],
                    ),
                  MarkerLayer(
                    markers: [
                      for (final store in stores)
                        Marker(
                          point: store.at,
                          width: 48,
                          height: 48,
                          child: Opacity(
                            opacity: store.point.pickedUp ? 0.6 : 1,
                            child: StoreLogo.pin(url: store.point.logoUrl),
                          ),
                        ),
                      if (customer != null)
                        Marker(
                          point: customer,
                          width: 42,
                          height: 42,
                          child: const _CustomerPin(),
                        ),
                      if (_here != null)
                        Marker(
                          point: _here!,
                          width: 46,
                          height: 46,
                          child: CourierPhoto.pin(
                            url: widget.avatarUrl,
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
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: Gap.m,
              vertical: Gap.s,
            ),
            child: Wrap(
              spacing: Gap.m,
              runSpacing: Gap.xs,
              children: [
                const _MapKey(color: Palette.primary, label: 'المحل'),
                const _MapKey(color: Palette.success, label: 'العميل'),
                if (_here != null)
                  const _MapKey(color: Palette.info, label: 'إنت'),
                if (distance != null)
                  Text(
                    'حوالي ${distance.toStringAsFixed(1)} كم، '
                    '${math.max(3, (distance * 2.5 + 3).round())} دقيقة',
                    style: context.type.note(color: Palette.ink, strong: true),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Straight-line distance along the route, stretched to roads as the web
  /// portal does.
  static double? _roadKm(List<LatLng> route) {
    if (route.length < 2) return null;
    const meters = Distance();
    var total = 0.0;
    for (var index = 1; index < route.length; index++) {
      total += meters.as(LengthUnit.Meter, route[index - 1], route[index]);
    }
    return math.max(0.4, total / 1000 * 1.35);
  }
}

class _CustomerPin extends StatelessWidget {
  const _CustomerPin();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'العميل',
    child: Container(
      decoration: BoxDecoration(
        color: Palette.success,
        shape: BoxShape.circle,
        border: Border.all(color: Palette.surface, width: 3),
        boxShadow: const [BoxShadow(color: Palette.shade, blurRadius: 6)],
      ),
      child: const Icon(Icons.person_rounded, color: Palette.surface, size: 22),
    ),
  );
}

class _MapKey extends StatelessWidget {
  const _MapKey({required this.color, required this.label});
  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 10,
        height: 10,
        decoration: BoxDecoration(color: color, shape: BoxShape.circle),
      ),
      const SizedBox(width: Gap.xs),
      Text(label, style: context.type.note()),
    ],
  );
}
