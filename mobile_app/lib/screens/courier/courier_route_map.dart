import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../core/services/courier_service.dart';
import 'courier_ui.dart';

/// The order on a map: the stores to pick up from, the customer, and the
/// courier, with the next leg of the trip drawn between them.
class CourierRouteMap extends StatefulWidget {
  const CourierRouteMap({super.key, required this.task, this.courier});

  final CourierTask task;

  /// The courier's last shared position, when they are available.
  final Position? courier;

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

    return CourierPanel(
      padding: const EdgeInsets.all(6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: SizedBox(
              height: 220,
              child: FlutterMap(
                options: MapOptions(
                  initialCenter: points.first,
                  initialZoom: 15,
                  initialCameraFit: points.length > 1
                      ? CameraFit.coordinates(
                          coordinates: points,
                          padding: const EdgeInsets.all(36),
                          maxZoom: 16,
                        )
                      : null,
                  interactionOptions: const InteractionOptions(
                    flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
                  ),
                ),
                children: [
                  TileLayer(
                    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    userAgentPackageName: 'com.el7lm.sangoub',
                  ),
                  if (route.length > 1)
                    PolylineLayer(
                      polylines: [
                        Polyline(
                          points: route,
                          strokeWidth: 4,
                          color: CourierColors.orange.withValues(alpha: 0.8),
                        ),
                      ],
                    ),
                  MarkerLayer(
                    markers: [
                      for (final store in stores)
                        Marker(
                          point: store.at,
                          width: 40,
                          height: 40,
                          child: _Pin(
                            icon: Icons.storefront_rounded,
                            color: store.point.pickedUp
                                ? CourierColors.muted
                                : CourierColors.orange,
                          ),
                        ),
                      if (customer != null)
                        Marker(
                          point: customer,
                          width: 40,
                          height: 40,
                          child: const _Pin(
                            icon: Icons.home_rounded,
                            color: CourierColors.green,
                          ),
                        ),
                      if (_here != null)
                        Marker(
                          point: _here!,
                          width: 40,
                          height: 40,
                          child: const _Pin(
                            icon: Icons.two_wheeler_rounded,
                            color: CourierColors.navy,
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 10, 10, 6),
            child: Row(
              children: [
                const _Key(color: CourierColors.orange, label: 'المتجر'),
                const SizedBox(width: 12),
                const _Key(color: CourierColors.green, label: 'العميل'),
                if (_here != null) ...[
                  const SizedBox(width: 12),
                  const _Key(color: CourierColors.navy, label: 'أنت'),
                ],
                const Spacer(),
                if (distance != null)
                  Text(
                    'نحو ${distance.toStringAsFixed(1)} كم - ${math.max(3, (distance * 2.5 + 3).round())} د',
                    style: courierText(12, weight: FontWeight.w800),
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

class _Pin extends StatelessWidget {
  const _Pin({required this.icon, required this.color});
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      color: color,
      shape: BoxShape.circle,
      border: Border.all(color: Colors.white, width: 3),
      boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 6)],
    ),
    child: Icon(icon, color: Colors.white, size: 18),
  );
}

class _Key extends StatelessWidget {
  const _Key({required this.color, required this.label});
  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(width: 10, height: 10, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
      const SizedBox(width: 4),
      Text(label, style: courierText(11, color: CourierColors.muted)),
    ],
  );
}
