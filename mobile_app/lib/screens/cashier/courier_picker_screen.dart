import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_service.dart';
import '../../providers/courier_picker_controller.dart';
import '../../widgets/courier_photo.dart';
import '../../design/design.dart';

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
    this.storeLogo,
    this.dock,
  });

  final CashierOrder order;
  final CourierPickerController controller;

  /// Tests leave out the map, which loads tiles from the network.
  final bool showMap;

  /// The picture that marks the store on the map.
  final String? storeLogo;

  /// The sections of the app, which stay at the bottom of this page too.
  final WidgetBuilder? dock;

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
      showAppMessage(
        context,
        '${name.isEmpty ? 'المندوب' : name} قبل الطلب وجاي يستلم.',
        type: AppType.work,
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
    void back() => Navigator.of(context).maybePop(true);
    final number = '\u2066#${widget.order.shortNumber}\u2069';
    return DesignScope(
      type: AppType.work,
      child: ColoredBox(
        color: Palette.canvas,
        child: AppSwipe(
          leavesRoute: true,
          onBack: back,
          child: Scaffold(
            backgroundColor: Palette.canvas,
            appBar: AppBar(
              backgroundColor: Palette.surface,
              surfaceTintColor: Palette.surface,
              titleSpacing: 0,
              centerTitle: false,
              leading: AppIconButton(
                icon: AppIcons.arrowLeft,
                tooltip: 'رجوع',
                onPressed: back,
              ),
              title: Text(
                state != null && state.assigned
                    ? 'مندوب الطلب $number'
                    : 'اختار مندوب للطلب $number',
                style: AppType.work.title(),
              ),
            ),
            bottomNavigationBar: widget.dock?.call(context),
            body: state == null
                ? _controller.error == null
                      ? const AppLoading()
                      : Center(
                          child: AppNotice(
                            icon: AppIcons.wifiOff,
                            title: _controller.error!,
                            action: 'حاول تاني',
                            onAction: _controller.refresh,
                          ),
                        )
                : _page(state, back),
          ),
        ),
      ),
    );
  }

  Widget _page(DispatchState state, VoidCallback back) {
    final children = state.assigned
        ? [_Tracking(state: state, onBack: back)]
        : _choices(state);
    if (!widget.showMap || state.storeLatitude == null) {
      return ListView(
        padding: const EdgeInsets.only(bottom: Gap.xl),
        children: children,
      );
    }
    final seconds = _controller.remaining.inSeconds;
    return AppMapSheet(
      title: state.assigned
          ? state.assignedName.isEmpty
                ? 'المندوب'
                : state.assignedName
          : _controller.askingId != null
          ? 'مستنيين الموافقة: $seconds ثانية'
          : state.couriers.isEmpty
          ? 'مفيش مناديب متاحين دلوقتي'
          : 'اختار من ${couriersCount(state.couriers.length)}',
      map: state.assigned
          ? _TrackingMap(state: state, storeLogo: widget.storeLogo)
          : _CourierMap(
              state: state,
              asking: _controller.askingId,
              storeLogo: widget.storeLogo,
            ),
      children: children,
    );
  }

  List<Widget> _choices(DispatchState state) => [
    if (_controller.askingId != null)
      _Waiting(
        name: _controller.askingName,
        count: _controller.askingCount,
        remaining: _controller.remaining,
        total: _controller.askingTime,
      ),
    for (final note in [
      if (_controller.notice != null) AppNote.warning(_controller.notice!),
      if (_controller.error != null) AppNote.problem(_controller.error!),
      if (!state.ready)
        const AppNote('الطلب لازم يكون جاهز ومدفوع قبل إرساله للمندوب.'),
    ])
      Padding(
        padding: const EdgeInsets.fromLTRB(Gap.m, Gap.m, Gap.m, 0),
        child: note,
      ),
    AppSwitchRow(
      key: const ValueKey('picker-auto-next'),
      value: _controller.autoNext,
      onChanged: (value) => _controller.autoNext = value,
      title: 'لو المندوب مقبلش، ابعت للي بعده تلقائيًا',
    ),
    _Section(
      title: 'مناديب المتجر',
      empty: 'مفيش مندوب من مناديب المتجر فاضي دلوقتي.',
      couriers: [
        for (final courier in state.couriers)
          if (courier.own) courier,
      ],
      color: Palette.success,
      controller: _controller,
      canAsk: state.ready,
    ),
    _Section(
      title: 'مناديب سنجوب القريبين',
      empty: 'مفيش مندوب سنجوب قريب متاح دلوقتي. القائمة بتتحدث كل 3 ثواني.',
      couriers: [
        for (final courier in state.couriers)
          if (!courier.own) courier,
      ],
      color: Palette.info,
      controller: _controller,
      canAsk: state.ready,
    ),
  ];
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
        color: Palette.primarySoft,
        borderRadius: Corner.large,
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
                    color: Palette.primary,
                    backgroundColor: Palette.surface,
                  ),
                ),
                Text('$seconds', style: AppType.work.page()),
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
                  style: AppType.work.body(strong: true),
                ),
                Text(
                  count > 1
                      ? 'أول واحد يوافق هياخد الطلب.'
                      : '${name.isEmpty ? 'المندوب' : name} عنده $seconds ثانية يقبل الطلب.',
                  style: AppType.work.note(),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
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
        color: Palette.surface,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: Corner.large,
          side: const BorderSide(color: Palette.line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
              child: Text(
                '$title (${couriers.length})',
                style: AppType.work.body(color: color, strong: true),
              ),
            ),
            if (couriers.isEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                child: Text(empty, style: AppType.work.note()),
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
        style: AppType.work.body(),
      ),
      subtitle: details.isEmpty
          ? null
          : Text(details, style: AppType.work.note()),
      trailing: asking
          ? Text(
              'بانتظار الرد',
              style: AppType.work.note(color: Palette.primary),
            )
          : AppButton(
              'اطلبه',
              color: color,
              onPressed:
                  canAsk && controller.askingId == null && !controller.sending
                  ? () => controller.ask(courier)
                  : null,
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
  const _CourierMap({
    required this.state,
    required this.asking,
    this.storeLogo,
  });

  final String? storeLogo;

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
    return FlutterMap(
      options: MapOptions(
        initialCameraFit: points.isEmpty
            ? null
            : CameraFit.coordinates(
                coordinates: aroundStore(store, [for (final p in points) p.$2]),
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
              width: 48,
              height: 48,
              child: StoreLogo.pin(url: storeLogo),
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
                      ? Palette.primary
                      : courier.own
                      ? Palette.success
                      : Palette.info,
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// The accepted courier on his way to the store: how far, how long, and
/// whether he arrived or collected the order.
class _Tracking extends StatelessWidget {
  const _Tracking({required this.state, required this.onBack});

  final DispatchState state;
  final VoidCallback onBack;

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
      color = Palette.success;
    } else if (state.courierAtStore) {
      headline = 'وصل المحل';
      detail = '$name عند المحل دلوقتي. سلّمه الطلب بالكود.';
      color = Palette.success;
    } else if (distance == null || eta == null) {
      headline = 'في الطريق للمحل';
      detail = 'مستنيين موقع $name. هيظهر على الخريطة أول ما تطبيقه يبعته.';
      color = Palette.primary;
    } else {
      final minutes = switch (eta) {
        <= 1 => 'دقيقة',
        2 => 'دقيقتين',
        <= 10 => '$eta دقايق',
        _ => '$eta دقيقة',
      };
      headline = 'يوصل خلال $minutes تقريبًا';
      detail = '$name على بعد ${_distanceText(distance)} من المحل.';
      color = Palette.primary;
    }
    final seen = state.assignedLocationAt;
    final age = seen == null ? null : DateTime.now().difference(seen);
    return Container(
      key: const ValueKey('picker-tracking'),
      margin: const EdgeInsets.fromLTRB(12, 12, 12, 0),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Palette.surface,
        borderRadius: Corner.large,
        border: Border.all(color: Palette.line),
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
                      style: AppType.work.body(color: color, strong: true),
                    ),
                    Text(detail, style: AppType.work.note()),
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
              style: AppType.work.note(),
            ),
          ],
          const SizedBox(height: Gap.m),
          AppButtonRow(
            first: AppButton(
              'اتصل بالمندوب',
              key: const ValueKey('picker-tracking-call'),
              icon: AppIcons.phone,
              color: Palette.ink,
              onPressed: state.assignedPhone.isEmpty
                  ? null
                  : () => launchUrl(
                      Uri(scheme: 'tel', path: state.assignedPhone),
                    ),
            ),
            second: AppButton.outlined(
              'رجوع للطلبات',
              key: const ValueKey('picker-tracking-done'),
              onPressed: onBack,
            ),
          ),
        ],
      ),
    );
  }
}

String _distanceText(int meters) =>
    meters < 1000 ? '$meters م' : '${(meters / 1000).toStringAsFixed(1)} كم';

class _TrackingMap extends StatelessWidget {
  const _TrackingMap({required this.state, this.storeLogo});

  final String? storeLogo;

  final DispatchState state;

  @override
  Widget build(BuildContext context) {
    final store = LatLng(state.storeLatitude!, state.storeLongitude!);
    final courier =
        state.assignedLatitude == null || state.assignedLongitude == null
        ? null
        : LatLng(state.assignedLatitude!, state.assignedLongitude!);
    return FlutterMap(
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
                color: Palette.primary.withValues(alpha: 0.6),
                pattern: StrokePattern.dashed(segments: const [10, 8]),
              ),
            ],
          ),
        MarkerLayer(
          markers: [
            Marker(
              point: store,
              width: 48,
              height: 48,
              child: StoreLogo.pin(url: storeLogo),
            ),
            if (courier != null)
              Marker(
                point: courier,
                width: 48,
                height: 48,
                child: CourierPhoto.pin(
                  url: state.assignedAvatarUrl,
                  color: Palette.info,
                  size: 48,
                ),
              ),
          ],
        ),
      ],
    );
  }
}
