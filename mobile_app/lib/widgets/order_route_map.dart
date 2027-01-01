import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';
import '../core/constants/colors.dart';
import '../core/services/api_service.dart';
import '../models/order_model.dart';
import 'courier_photo.dart';

class OrderRouteMap extends StatefulWidget {
  const OrderRouteMap({
    super.key,
    required this.order,
    this.showLiveCourier = true,
  });
  final OrderModel order;
  final bool showLiveCourier;
  @override
  State<OrderRouteMap> createState() => _OrderRouteMapState();
}

class _OrderRouteMapState extends State<OrderRouteMap> {
  final _controller = MapController();
  List<LatLng> _route = const [];
  String? _requestKey;
  int? _distance;
  bool _loading = false;
  bool _mapReady = false;

  bool get _hasLiveCourier =>
      widget.showLiveCourier &&
      widget.order.status == OrderStatus.withCourier &&
      widget.order.hasLiveCourierLocation;

  LatLng get _from => _hasLiveCourier
      ? LatLng(widget.order.courierLat!, widget.order.courierLng!)
      : LatLng(widget.order.storeLat!, widget.order.storeLng!);
  LatLng get _to =>
      LatLng(widget.order.customerLat!, widget.order.customerLng!);

  @override
  void initState() {
    super.initState();
    _loadRoute();
  }

  @override
  void didUpdateWidget(covariant OrderRouteMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    _loadRoute();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _fitRoute() {
    if (!_mapReady) return;
    if (_from == _to) {
      _controller.move(_to, 15);
      return;
    }
    _controller.fitCamera(
      CameraFit.bounds(
        bounds: LatLngBounds.fromPoints([_from, _to]),
        padding: const EdgeInsets.all(44),
      ),
    );
  }

  Future<void> _loadRoute({bool retry = false}) async {
    if (!widget.order.hasCustomerLocation || !widget.order.hasStoreLocation) {
      return;
    }
    final from = _from;
    final to = _to;
    final key =
        '${from.latitude.toStringAsFixed(4)},${from.longitude.toStringAsFixed(4)}>'
        '${to.latitude.toStringAsFixed(4)},${to.longitude.toStringAsFixed(4)}';
    if (!retry && key == _requestKey) return;
    _requestKey = key;
    _loading = true;
    _route = const [];
    _distance = null;
    try {
      final result = await ApiService().getOsmRoute(
        fromLatitude: from.latitude,
        fromLongitude: from.longitude,
        toLatitude: to.latitude,
        toLongitude: to.longitude,
      );
      final raw = result['polyline'];
      final route = raw is List
          ? raw
                .whereType<List>()
                .where((p) => p.length >= 2)
                .map((p) {
                  final lat = p[0];
                  final lng = p[1];
                  return lat is num &&
                          lng is num &&
                          lat.isFinite &&
                          lng.isFinite &&
                          lat.abs() <= 90 &&
                          lng.abs() <= 180
                      ? LatLng(lat.toDouble(), lng.toDouble())
                      : null;
                })
                .whereType<LatLng>()
                .toList()
          : <LatLng>[];
      if (!mounted || key != _requestKey) return;
      setState(() {
        _route = route.length >= 2 ? route : const [];
        _distance = result['distanceMeters'] is num
            ? (result['distanceMeters'] as num).toInt()
            : null;
        _loading = false;
      });
    } catch (_) {
      if (mounted && key == _requestKey) setState(() => _loading = false);
    }
  }

  Widget _pin(IconData icon, String label, Color color, {Widget? picture}) =>
      Semantics(
        label: label,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            picture ??
                Container(
                  padding: const EdgeInsets.all(7),
                  decoration: BoxDecoration(
                    color: color,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(icon, size: 20, color: Colors.white),
                ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
              color: Colors.white,
              child: Text(
                label,
                style: GoogleFonts.cairo(fontSize: 9),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    final order = widget.order;
    if (!order.hasCustomerLocation || !order.hasStoreLocation) {
      return const SizedBox.shrink();
    }
    return Column(
      children: [
        SizedBox(
          height: 220,
          child: Stack(
            children: [
              FlutterMap(
                mapController: _controller,
                options: MapOptions(
                  initialCenter: _from,
                  initialZoom: 14,
                  minZoom: 6,
                  maxZoom: 18,
                  onMapReady: () {
                    _mapReady = true;
                    _fitRoute();
                  },
                ),
                children: [
                  TileLayer(
                    urlTemplate:
                        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    userAgentPackageName: 'com.el7lm.sangoub',
                  ),
                  if (_route.length >= 2)
                    PolylineLayer(
                      polylines: [
                        Polyline(
                          points: _route,
                          strokeWidth: 4,
                          color: AppColors.primary,
                        ),
                      ],
                    ),
                  MarkerLayer(
                    markers: [
                      Marker(
                        point: LatLng(order.storeLat!, order.storeLng!),
                        width: 90,
                        height: 65,
                        child: _pin(
                          Icons.storefront_outlined,
                          'المتجر',
                          AppColors.navy,
                        ),
                      ),
                      Marker(
                        point: _to,
                        width: 90,
                        height: 65,
                        child: _pin(
                          Icons.location_on_outlined,
                          'عنوان التوصيل',
                          AppColors.primary,
                        ),
                      ),
                      if (_hasLiveCourier)
                        Marker(
                          point: _from,
                          width: 90,
                          height: 65,
                          child: _pin(
                            Icons.two_wheeler_outlined,
                            'المندوب',
                            const Color(0xFF059669),
                            picture: CourierPhoto.pin(
                              url: order.courierAvatarUrl,
                              color: const Color(0xFF059669),
                              size: 42,
                              icon: Icons.two_wheeler_outlined,
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SimpleAttributionWidget(source: Text('OpenStreetMap')),
                ],
              ),
              Positioned(
                top: 4,
                left: 4,
                child: IconButton.filledTonal(
                  tooltip: 'عرض مسار التوصيل كاملًا',
                  onPressed: _fitRoute,
                  icon: const Icon(
                    Icons.center_focus_strong_outlined,
                    size: 18,
                  ),
                ),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  _loading
                      ? 'جارٍ تحميل مسار الطريق...'
                      : _route.isEmpty
                      ? 'تعذر تحميل مسار الطريق. نعرض المواقع المتاحة فقط.'
                      : _distance == null
                      ? 'مسار التوصيل عبر الطريق'
                      : 'المسافة عبر الطريق: ${(_distance! / 1000).toStringAsFixed(1)} كم',
                  style: GoogleFonts.cairo(
                    fontSize: 10,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
              if (!_loading && _route.isEmpty)
                IconButton(
                  tooltip: 'إعادة تحميل المسار',
                  onPressed: () {
                    setState(() {});
                    _loadRoute(retry: true);
                  },
                  icon: const Icon(Icons.refresh_rounded, size: 18),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
