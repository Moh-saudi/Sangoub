import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../../core/services/courier_service.dart';
import '../../design/design.dart';
import '../../widgets/courier_photo.dart';

/// The order on a map: the stores under their own pictures, the customer, and
/// the courier [here], with the way still ahead between them. It fills the
/// space it is given.
class CourierRouteMap extends StatefulWidget {
  const CourierRouteMap({
    super.key,
    required this.task,
    this.here,
    this.avatarUrl,
  });

  final CourierTask task;
  final LatLng? here;

  /// The courier's own photo.
  final String? avatarUrl;

  /// Whether the order has any place to show.
  static bool has(CourierTask task) =>
      customerOf(task) != null || storesOf(task).isNotEmpty;

  static LatLng? customerOf(CourierTask task) =>
      task.latitude != null && task.longitude != null
      ? LatLng(task.latitude!, task.longitude!)
      : null;

  static List<({CourierPickupPoint point, LatLng at})> storesOf(
    CourierTask task,
  ) => [
    for (final point in task.pickupPoints)
      if (point.latitude != null && point.longitude != null)
        (point: point, at: LatLng(point.latitude!, point.longitude!)),
  ];

  /// The stores still to visit, then the customer.
  static List<LatLng> ahead(CourierTask task) => [
    if (!task.onTheWay && !task.received)
      for (final store in storesOf(task))
        if (!store.point.pickedUp) store.at,
    ?customerOf(task),
  ];

  @override
  State<CourierRouteMap> createState() => _CourierRouteMapState();
}

class _CourierRouteMapState extends State<CourierRouteMap> {
  final _map = MapController();

  @override
  void dispose() {
    _map.dispose();
    super.dispose();
  }

  List<LatLng> get _route => [
    ?widget.here,
    ...CourierRouteMap.ahead(widget.task),
  ];

  /// The way ahead, or every known place while the courier's is unknown.
  CameraFit? get _fit {
    final customer = CourierRouteMap.customerOf(widget.task);
    final points = _route.length > 1
        ? _route
        : [
            for (final store in CourierRouteMap.storesOf(widget.task)) store.at,
            ?customer,
          ];
    return points.length < 2
        ? null
        : CameraFit.coordinates(
            coordinates: points,
            padding: const EdgeInsets.all(56),
            maxZoom: 16,
          );
  }

  /// A new leg, or a place just learned, is brought into sight. Between those
  /// the map stays where the courier left it.
  @override
  void didUpdateWidget(CourierRouteMap old) {
    super.didUpdateWidget(old);
    final same =
        CourierRouteMap.ahead(old.task).length ==
            CourierRouteMap.ahead(widget.task).length &&
        (old.here == null) == (widget.here == null);
    if (same) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final fit = _fit;
      if (mounted && fit != null) _map.fitCamera(fit);
    });
  }

  @override
  Widget build(BuildContext context) {
    final stores = CourierRouteMap.storesOf(widget.task);
    final customer = CourierRouteMap.customerOf(widget.task);
    final route = _route;
    return FlutterMap(
      mapController: _map,
      options: MapOptions(
        initialCenter:
            route.firstOrNull ?? stores.firstOrNull?.at ?? const LatLng(30, 31),
        initialZoom: 15,
        initialCameraFit: _fit,
        interactionOptions: const InteractionOptions(
          flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
        ),
      ),
      children: [
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'com.el7lm.sangoub',
          // A street picture that does not load is not an error to report.
          tileProvider: NetworkTileProvider(silenceExceptions: true),
        ),
        if (route.length > 1)
          PolylineLayer(
            polylines: [
              Polyline(points: route, strokeWidth: 4, color: Palette.primary),
            ],
          ),
        // From far away the store and the customer are one point: one stands
        // above its place and the other below it, so neither hides the other.
        CircleLayer(
          circles: [
            for (final (at, color) in [
              for (final store in stores) (store.at, Palette.primary),
              if (customer != null) (customer, Palette.success),
            ])
              CircleMarker(
                point: at,
                radius: 5,
                color: color,
                borderColor: Palette.surface,
                borderStrokeWidth: 2,
              ),
          ],
        ),
        MarkerLayer(
          markers: [
            if (customer != null)
              Marker(
                point: customer,
                width: 42,
                height: 42,
                alignment: Alignment.bottomCenter,
                child: const _CustomerPin(),
              ),
            if (widget.here != null)
              Marker(
                point: widget.here!,
                width: 46,
                height: 46,
                child: CourierPhoto.pin(
                  url: widget.avatarUrl,
                  color: Palette.info,
                  size: 46,
                ),
              ),
            for (final store in stores)
              Marker(
                point: store.at,
                width: 52,
                height: 52,
                alignment: Alignment.topCenter,
                child: Opacity(
                  opacity: store.point.pickedUp ? 0.6 : 1,
                  child: StoreLogo.pin(url: store.point.logoUrl, size: 52),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

class _CustomerPin extends StatelessWidget {
  const _CustomerPin();

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    label: 'العميل',
    child: Container(
      decoration: BoxDecoration(
        color: Palette.success,
        shape: BoxShape.circle,
        border: Border.all(color: Palette.surface, width: 3),
        boxShadow: const [BoxShadow(color: Palette.shade, blurRadius: 6)],
      ),
      child: const Icon(AppIcons.user, color: Palette.surface, size: 22),
    ),
  );
}
