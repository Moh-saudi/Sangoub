import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_service.dart';
import '../../providers/courier_picker_controller.dart';
import '../../widgets/courier_photo.dart';
import 'cashier_style.dart';

const _ink = CashierColors.ink;
const _muted = CashierColors.muted;
const _orange = CashierColors.orange;
const _own = CashierColors.green;
const _sangoub = Color(0xFF1D4ED8);
const _line = CashierColors.line;

TextStyle _text(
  double size, {
  Color color = _ink,
  FontWeight weight = FontWeight.w700,
}) => GoogleFonts.cairo(fontSize: size, color: color, fontWeight: weight);

/// The cashier chooses who delivers a ready order: the store's own couriers
/// or the nearby Sangoub couriers, on a map and in a list. The courier asked
/// has 60 seconds to accept; the screen counts them down and moves on to the
/// next courier when one does not answer. After a courier accepts, the
/// screen follows him to the store on the map, with the time he needs.
class CourierPickerScreen extends StatefulWidget {
  const CourierPickerScreen({
    super.key,
    required this.order,
    required this.controller,
    this.showMap = true,
  });

  final CashierOrder order;
  final CourierPickerController controller;

  /// Tests leave out the map, which loads tiles from the network.
  final bool showMap;

  @override
  State<CourierPickerScreen> createState() => _CourierPickerScreenState();
}

class _CourierPickerScreenState extends State<CourierPickerScreen> {
  Timer? _tick;
  bool _closed = false;

  CourierPickerController get _controller => widget.controller;

  @override
  void initState() {
    super.initState();
    _controller.addListener(_changed);
    _controller.start();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  void _changed() {
    if (!mounted) return;
    setState(() {});
    if (_controller.assigned && !_closed) {
      _closed = true;
      final name = _controller.state?.assignedName ?? '';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: _own,
          content: Text(
            '${name.isEmpty ? 'المندوب' : name} قبل الطلب وجاي يستلم.',
            style: _text(13, color: Colors.white),
          ),
        ),
      );
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    _controller.removeListener(_changed);
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = _controller.state;
    final couriers = state?.couriers ?? const <DispatchCourier>[];
    final own = couriers.where((c) => c.own).toList();
    final nearby = couriers.where((c) => !c.own).toList();
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: CashierColors.canvas,
        appBar: AppBar(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.white,
          title: Text(
            state != null && state.assigned
                ? 'متابعة مندوب الطلب #${widget.order.orderNumber}'
                : 'اختيار مندوب للطلب #${widget.order.orderNumber}',
            style: _text(16, weight: FontWeight.w800),
          ),
        ),
        body: state != null && state.assigned
            ? ListView(
                padding: const EdgeInsets.only(bottom: 24),
                children: [
                  if (widget.showMap && state.storeLatitude != null)
                    _TrackingMap(state: state),
                  _Tracking(state: state),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
                    child: OutlinedButton(
                      key: const ValueKey('picker-tracking-done'),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                        side: const BorderSide(color: _line),
                      ),
                      onPressed: () => Navigator.of(context).maybePop(true),
                      child: Text('رجوع للطلبات', style: _text(14)),
                    ),
                  ),
                ],
              )
            : state == null
            ? Center(
                child: _controller.error == null
                    ? const CircularProgressIndicator(color: _orange)
                    : Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          _controller.error!,
                          textAlign: TextAlign.center,
                          style: _text(14, color: _muted),
                        ),
                      ),
              )
            : ListView(
                padding: const EdgeInsets.only(bottom: 24),
                children: [
                  if (widget.showMap && state.storeLatitude != null)
                    _CourierMap(state: state, asking: _controller.askingId),
                  if (_controller.askingId != null)
                    _Waiting(
                      name: _controller.askingName,
                      count: _controller.askingCount,
                      remaining: _controller.remaining,
                      total: _controller.askingTime,
                    ),
                  if (_controller.notice != null)
                    _Banner(
                      _controller.notice!,
                      color: const Color(0xFFB45309),
                    ),
                  if (_controller.error != null)
                    _Banner(_controller.error!, color: const Color(0xFFB91C1C)),
                  if (!state.ready)
                    const _Banner(
                      'الطلب لازم يكون جاهز ومدفوع قبل إرساله للمندوب.',
                      color: _muted,
                    ),
                  SwitchListTile(
                    key: const ValueKey('picker-auto-next'),
                    value: _controller.autoNext,
                    activeThumbColor: _orange,
                    onChanged: (value) => _controller.autoNext = value,
                    title: Text(
                      'لو المندوب مقبلش، ابعت للي بعده تلقائيًا',
                      style: _text(13),
                    ),
                  ),
                  _Section(
                    title: 'مناديب المتجر',
                    empty: 'مفيش مندوب من مناديب المتجر فاضي دلوقتي.',
                    couriers: own,
                    color: _own,
                    controller: _controller,
                    canAsk: state.ready,
                  ),
                  _Section(
                    title: 'مناديب سنجوب القريبين',
                    empty:
                        'مفيش مندوب سنجوب قريب متاح دلوقتي. القائمة بتتحدث كل 3 ثواني.',
                    couriers: nearby,
                    color: _sangoub,
                    controller: _controller,
                    canAsk: state.ready,
                  ),
                ],
              ),
      ),
    );
  }
}

class _Waiting extends StatelessWidget {
  const _Waiting({
    required this.name,
    required this.count,
    required this.remaining,
    required this.total,
  });

  final String name;
  final int count;
  final Duration remaining;
  final Duration total;

  @override
  Widget build(BuildContext context) {
    final seconds = remaining.inSeconds;
    return Container(
      key: const ValueKey('picker-waiting'),
      margin: const EdgeInsets.fromLTRB(12, 12, 12, 0),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF7ED),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFFED7AA)),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 64,
            height: 64,
            child: Stack(
              alignment: Alignment.center,
              children: [
                SizedBox.expand(
                  child: CircularProgressIndicator(
                    value: seconds / total.inSeconds,
                    strokeWidth: 6,
                    color: _orange,
                    backgroundColor: const Color(0xFFFFEDD5),
                  ),
                ),
                Text('$seconds', style: _text(20, weight: FontWeight.w900)),
              ],
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  count > 1
                      ? 'بنسأل ${couriersCount(count)}'
                      : 'بانتظار موافقة المندوب',
                  style: _text(15, weight: FontWeight.w800),
                ),
                Text(
                  count > 1
                      ? 'أول واحد يوافق هياخد الطلب.'
                      : '${name.isEmpty ? 'المندوب' : name} عنده $seconds ثانية يقبل الطلب.',
                  style: _text(13, color: _muted, weight: FontWeight.w600),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner(this.text, {required this.color});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
    child: Text(text, style: _text(13, color: color)),
  );
}

class _Section extends StatelessWidget {
  const _Section({
    required this.title,
    required this.empty,
    required this.couriers,
    required this.color,
    required this.controller,
    required this.canAsk,
  });

  final String title;
  final String empty;
  final List<DispatchCourier> couriers;
  final Color color;
  final CourierPickerController controller;
  final bool canAsk;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
      child: Material(
        color: Colors.white,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: _line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
              child: Text(
                '$title (${couriers.length})',
                style: _text(14, color: color, weight: FontWeight.w800),
              ),
            ),
            if (couriers.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                child: Text(
                  empty,
                  style: _text(13, color: _muted, weight: FontWeight.w600),
                ),
              ),
            for (final courier in couriers) _tile(courier),
          ],
        ),
      ),
    );
  }

  Widget _tile(DispatchCourier courier) {
    final asking = controller.askingId == courier.id || courier.asked;
    final passed = controller.passed.contains(courier.id);
    final distance = courier.distanceMeters;
    final details = [
      if (distance != null)
        distance < 1000
            ? 'على بعد $distance م'
            : 'على بعد ${(distance / 1000).toStringAsFixed(1)} كم',
      if (passed) 'مقبلش الطلب',
    ].join(' - ');
    return ListTile(
      key: ValueKey('picker-courier-${courier.id}'),
      leading: CourierPhoto(url: courier.avatarUrl),
      title: Text(
        courier.name.isEmpty ? 'مندوب' : courier.name,
        style: _text(14),
      ),
      subtitle: details.isEmpty
          ? null
          : Text(
              details,
              style: _text(12, color: _muted, weight: FontWeight.w600),
            ),
      trailing: asking
          ? Text('بانتظار الرد', style: _text(12, color: _orange))
          : FilledButton(
              style: FilledButton.styleFrom(backgroundColor: color),
              onPressed:
                  canAsk && controller.askingId == null && !controller.sending
                  ? () => controller.ask(courier)
                  : null,
              child: Text('اطلبه', style: _text(13, color: Colors.white)),
            ),
    );
  }
}

/// The couriers and their mirror images across the store: a map that fits
/// them all has the store exactly in its middle.
List<LatLng> aroundStore(LatLng store, List<LatLng> couriers) => [
  store,
  for (final point in couriers) ...[
    point,
    LatLng(
      2 * store.latitude - point.latitude,
      2 * store.longitude - point.longitude,
    ),
  ],
];

class _CourierMap extends StatelessWidget {
  const _CourierMap({required this.state, required this.asking});

  final DispatchState state;
  final String? asking;

  @override
  Widget build(BuildContext context) {
    final store = LatLng(state.storeLatitude!, state.storeLongitude!);
    final points = [
      for (final courier in state.couriers)
        if (courier.latitude != null && courier.longitude != null)
          (courier, LatLng(courier.latitude!, courier.longitude!)),
    ];
    return SizedBox(
      height: 230,
      child: FlutterMap(
        options: MapOptions(
          initialCameraFit: points.isEmpty
              ? null
              : CameraFit.coordinates(
                  coordinates: aroundStore(store, [
                    for (final p in points) p.$2,
                  ]),
                  padding: const EdgeInsets.all(32),
                  // A courier far away stays in the list instead of shrinking
                  // the streets around the store.
                  minZoom: 13,
                  maxZoom: 17,
                ),
          initialCenter: store,
          initialZoom: 15,
        ),
        children: [
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            userAgentPackageName: 'com.el7lm.sangoub',
          ),
          MarkerLayer(
            markers: [
              Marker(
                point: store,
                width: 40,
                height: 40,
                child: const Icon(
                  Icons.storefront_rounded,
                  color: _orange,
                  size: 34,
                ),
              ),
              for (final (courier, point) in points)
                Marker(
                  point: point,
                  width: courier.id == asking ? 50 : 40,
                  height: courier.id == asking ? 50 : 40,
                  child: CourierPhoto.pin(
                    key: ValueKey('picker-pin-${courier.id}'),
                    url: courier.avatarUrl,
                    size: courier.id == asking ? 50 : 40,
                    color: courier.id == asking
                        ? _orange
                        : courier.own
                        ? _own
                        : _sangoub,
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The accepted courier on his way to the store: how far, how long, and
/// whether he arrived or collected the order.
class _Tracking extends StatelessWidget {
  const _Tracking({required this.state});

  final DispatchState state;

  @override
  Widget build(BuildContext context) {
    final name = state.assignedName.isEmpty ? 'المندوب' : state.assignedName;
    final distance = state.assignedDistanceMeters;
    final eta = state.etaMinutes;
    final String headline;
    final String detail;
    final Color color;
    if (state.collected) {
      headline = 'استلم الطلب';
      detail = '$name استلم الطلب ومشي للعميل.';
      color = _own;
    } else if (state.courierAtStore) {
      headline = 'وصل المحل';
      detail = '$name عند المحل دلوقتي. سلّمه الطلب بالكود.';
      color = _own;
    } else if (distance == null || eta == null) {
      headline = 'في الطريق للمحل';
      detail = 'مستنيين موقع $name. هيظهر على الخريطة أول ما تطبيقه يبعته.';
      color = _orange;
    } else {
      final minutes = switch (eta) {
        <= 1 => 'دقيقة',
        2 => 'دقيقتين',
        <= 10 => '$eta دقايق',
        _ => '$eta دقيقة',
      };
      headline = 'يوصل خلال $minutes تقريبًا';
      detail = '$name على بعد ${_distanceText(distance)} من المحل.';
      color = _orange;
    }
    final seen = state.assignedLocationAt;
    final age = seen == null ? null : DateTime.now().difference(seen);
    return Container(
      key: const ValueKey('picker-tracking'),
      margin: const EdgeInsets.fromLTRB(12, 12, 12, 0),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CourierPhoto(url: state.assignedAvatarUrl, size: 52),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      headline,
                      key: const ValueKey('picker-tracking-headline'),
                      style: _text(16, color: color, weight: FontWeight.w800),
                    ),
                    Text(
                      detail,
                      style: _text(13, color: _muted, weight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (age != null && !state.collected) ...[
            const SizedBox(height: 8),
            Text(
              age.inSeconds < 60
                  ? 'آخر تحديث للموقع من ${age.inSeconds} ثانية'
                  : 'آخر تحديث للموقع من ${age.inMinutes} دقيقة',
              style: _text(12, color: _muted, weight: FontWeight.w600),
            ),
          ],
          if (state.assignedPhone.isNotEmpty) ...[
            const SizedBox(height: 12),
            FilledButton.icon(
              key: const ValueKey('picker-tracking-call'),
              style: FilledButton.styleFrom(
                backgroundColor: _ink,
                minimumSize: const Size.fromHeight(44),
              ),
              onPressed: () =>
                  launchUrl(Uri(scheme: 'tel', path: state.assignedPhone)),
              icon: const Icon(Icons.call_rounded, color: Colors.white),
              label: Text(
                'اتصل بـ $name',
                style: _text(14, color: Colors.white),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

String _distanceText(int meters) =>
    meters < 1000 ? '$meters م' : '${(meters / 1000).toStringAsFixed(1)} كم';

class _TrackingMap extends StatelessWidget {
  const _TrackingMap({required this.state});

  final DispatchState state;

  @override
  Widget build(BuildContext context) {
    final store = LatLng(state.storeLatitude!, state.storeLongitude!);
    final courier =
        state.assignedLatitude == null || state.assignedLongitude == null
        ? null
        : LatLng(state.assignedLatitude!, state.assignedLongitude!);
    return SizedBox(
      height: 260,
      child: FlutterMap(
        // A new camera when the courier first appears on the map.
        key: ValueKey(courier == null),
        options: MapOptions(
          initialCameraFit: courier == null
              ? null
              : CameraFit.coordinates(
                  coordinates: [store, courier],
                  padding: const EdgeInsets.all(48),
                  maxZoom: 17,
                ),
          initialCenter: store,
          initialZoom: 15,
        ),
        children: [
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            userAgentPackageName: 'com.el7lm.sangoub',
          ),
          if (courier != null)
            PolylineLayer(
              polylines: [
                Polyline(
                  points: [courier, store],
                  strokeWidth: 3,
                  color: _orange.withValues(alpha: 0.6),
                  pattern: StrokePattern.dashed(segments: const [10, 8]),
                ),
              ],
            ),
          MarkerLayer(
            markers: [
              Marker(
                point: store,
                width: 40,
                height: 40,
                child: const Icon(
                  Icons.storefront_rounded,
                  color: _ink,
                  size: 34,
                ),
              ),
              if (courier != null)
                Marker(
                  point: courier,
                  width: 48,
                  height: 48,
                  child: CourierPhoto.pin(
                    url: state.assignedAvatarUrl,
                    color: _orange,
                    size: 48,
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
