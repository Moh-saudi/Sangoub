import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';

import '../../core/services/cashier_service.dart';
import '../../providers/courier_picker_controller.dart';

const _ink = Color(0xFF111827);
const _muted = Color(0xFF6B7280);
const _orange = Color(0xFFFF5900);
const _own = Color(0xFF047857);
const _sangoub = Color(0xFF1D4ED8);
const _line = Color(0xFFE5E7EB);

TextStyle _text(
  double size, {
  Color color = _ink,
  FontWeight weight = FontWeight.w700,
}) => GoogleFonts.cairo(fontSize: size, color: color, fontWeight: weight);

/// The cashier chooses who delivers a ready order: the store's own couriers
/// or the nearby Sangoub couriers, on a map and in a list. The courier asked
/// has 60 seconds to accept; the screen counts them down and moves on to the
/// next courier when one does not answer.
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
      Navigator.of(context).maybePop(true);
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
        backgroundColor: const Color(0xFFF7F7F8),
        appBar: AppBar(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.white,
          title: Text(
            'اختيار مندوب للطلب #${widget.order.orderNumber}',
            style: _text(16, weight: FontWeight.w800),
          ),
        ),
        body: state == null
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
                      remaining: _controller.remaining,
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
  const _Waiting({required this.name, required this.remaining});

  final String name;
  final Duration remaining;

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
                    value: seconds / 60,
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
                  'بانتظار موافقة المندوب',
                  style: _text(15, weight: FontWeight.w800),
                ),
                Text(
                  '${name.isEmpty ? 'المندوب' : name} عنده $seconds ثانية يقبل الطلب.',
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
    final asking = controller.askingId == courier.id;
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
      leading: CircleAvatar(
        backgroundColor: color.withValues(alpha: 0.12),
        child: Icon(Icons.delivery_dining_rounded, color: color),
      ),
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
                  coordinates: [store, for (final p in points) p.$2],
                  padding: const EdgeInsets.all(40),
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
                  width: 36,
                  height: 36,
                  child: Icon(
                    Icons.delivery_dining_rounded,
                    size: courier.id == asking ? 36 : 28,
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
