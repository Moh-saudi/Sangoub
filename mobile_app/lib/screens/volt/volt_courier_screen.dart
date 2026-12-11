import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/delivery_service_coverage.dart';
import '../../core/services/geidea_checkout_launcher.dart';
import '../../core/services/volt_draft_store.dart';
import '../../core/services/volt_service.dart';
import '../../models/volt_request.dart';
import '../../providers/auth_provider.dart';
import '../../widgets/map_address_picker.dart';
import '../../widgets/volt_fare_guide.dart';
import '../auth/customer_auth_gate.dart';

/// Route line colour shared with the web Volt redesign (green polyline).
const _routeColor = Color(0xFF08766B);
const _ink = Color(0xFF0F172A);
const _muted = Color(0xFF64748B);
const _line = Color(0xFFE2E8F0);
const _fallbackCenter = LatLng(30.0175, 31.7375);

/// "مندوب سنجوب": the customer asks a nearby Sangoub courier to carry a
/// parcel from one point to another, receives a price, pays, and follows the
/// trip. Mirrors the courier screen of the web `VoltAssistant`.
class VoltCourierScreen extends StatefulWidget {
  const VoltCourierScreen({super.key, this.service});

  final VoltService? service;

  @override
  State<VoltCourierScreen> createState() => _VoltCourierScreenState();
}

class _VoltCourierScreenState extends State<VoltCourierScreen>
    with WidgetsBindingObserver {
  late final VoltService _service = widget.service ?? VoltService();
  final _description = TextEditingController();
  final _map = MapController();

  VoltDraftStore _store = VoltDraftStore(null);
  VoltCourierDraft _draft = VoltCourierDraft.empty;
  String? _ownerId;
  bool _ready = false;
  bool _mapReady = false;

  StreamSubscription<List<VoltRequest>>? _requests;
  VoltRequest? _latest;
  String? _loadError;

  DeliveryServiceCoverage? _coverage;
  VoltRouteMetrics? _route;
  String _routeKey = '';
  List<VoltNearbyCourier> _couriers = const [];
  ({int count, int? nearestEtaMinutes, bool dispatchEnabled})? _guestSummary;
  bool _dispatchEnabled = true;
  Timer? _nearbyTimer;
  LatLng? _courierPoint;
  Timer? _courierTimer;

  bool _busy = false;
  String? _error;

  VoltRequest? get _active {
    final latest = _latest;
    if (_ownerId == null || latest == null) return null;
    return latest.id == _draft.dismissedRequestId ? null : latest;
  }

  VoltPoint? get _pickup => _active?.pickup ?? _draft.pickup;
  VoltPoint? get _destination => _active?.destination ?? _draft.destination;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_start());
  }

  Future<void> _start() async {
    SharedPreferences? preferences;
    try {
      preferences = await SharedPreferences.getInstance();
    } catch (_) {
      // The trip still works for this session without saved drafts.
    }
    if (!mounted) return;
    _store = VoltDraftStore(preferences);
    final owner = context.read<AuthProvider>().authenticatedUserId;
    await _switchOwner(owner);
    unawaited(_loadCoverage());
    if (mounted) setState(() => _ready = true);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final owner = Provider.of<AuthProvider>(context).authenticatedUserId;
    if (_ready && owner != _ownerId) unawaited(_switchOwner(owner));
  }

  Future<void> _switchOwner(String? owner) async {
    _ownerId = owner;
    await _requests?.cancel();
    _requests = null;
    _latest = null;
    _loadError = null;
    final draft = owner == null
        ? _store.read(null)
        : await _store.adoptGuestDraft(owner);
    if (!mounted || owner != _ownerId) return;
    _draft = draft;
    _description.text = draft.description;
    if (owner != null) {
      _requests = _service
          .watchCustomerRequests(owner)
          .listen(_onRequests, onError: _onRequestsError);
    }
    _refreshSideEffects();
    setState(() {});
  }

  void _onRequests(List<VoltRequest> requests) {
    if (!mounted) return;
    setState(() {
      _latest = requests.isEmpty ? null : requests.first;
      _loadError = null;
    });
    _refreshSideEffects();
  }

  void _onRequestsError(Object error) {
    if (!mounted) return;
    setState(
      () => _loadError = error is ApiRequestException
          ? error.message
          : 'تعذر تحديث حالة الطلب. سنعيد المحاولة تلقائيًا.',
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Coming back from the Geidea page: the stream polls every 4 s, but the
    // customer should not wait to see the paid state.
    if (state == AppLifecycleState.resumed && _ownerId != null) {
      unawaited(_reloadNow());
    }
  }

  Future<void> _reloadNow() async {
    try {
      _onRequests(await _service.customerRequests());
    } catch (error) {
      _onRequestsError(error);
    }
  }

  Future<void> _loadCoverage() async {
    try {
      final coverage = await DeliveryServiceCoverage.load();
      if (mounted) setState(() => _coverage = coverage);
    } catch (_) {
      // The server re-checks coverage when the request is sent.
    }
  }

  void _refreshSideEffects() {
    unawaited(_updateRoute());
    _scheduleNearby();
    _scheduleCourierTracking();
    _fitMap();
  }

  Future<void> _updateRoute() async {
    final from = _pickup;
    final to = _destination;
    final key = from == null || to == null
        ? ''
        : '${from.latitude},${from.longitude}>${to.latitude},${to.longitude}';
    if (key == _routeKey) return;
    _routeKey = key;
    if (key.isEmpty) {
      if (mounted) setState(() => _route = null);
      return;
    }
    try {
      final route = await _service.route(from!, to!);
      if (mounted && key == _routeKey) setState(() => _route = route);
    } catch (_) {
      if (mounted && key == _routeKey) setState(() => _route = null);
    }
  }

  void _scheduleNearby() {
    final wanted = _active == null;
    if (!wanted) {
      _nearbyTimer?.cancel();
      _nearbyTimer = null;
      if (_couriers.isNotEmpty) setState(() => _couriers = const []);
      return;
    }
    if (_nearbyTimer != null) return;
    unawaited(_loadNearby());
    _nearbyTimer = Timer.periodic(
      const Duration(seconds: 15),
      (_) => unawaited(_loadNearby()),
    );
  }

  Future<void> _loadNearby() async {
    final center = _pickup?.latLng ?? _fallbackCenter;
    if (_ownerId == null) {
      final summary = await _service.nearbySummary(
        center.latitude,
        center.longitude,
      );
      if (!mounted) return;
      setState(() {
        _guestSummary = summary;
        if (summary != null) _dispatchEnabled = summary.dispatchEnabled;
      });
      return;
    }
    try {
      final result = await _service.nearbyCouriers(
        center.latitude,
        center.longitude,
      );
      if (!mounted) return;
      setState(() {
        _couriers = result.couriers;
        _dispatchEnabled = result.dispatchEnabled;
      });
    } catch (_) {
      if (mounted && _couriers.isNotEmpty) {
        setState(() => _couriers = const []);
      }
    }
  }

  void _scheduleCourierTracking() {
    final active = _active;
    if (active == null || !active.isTracking) {
      _courierTimer?.cancel();
      _courierTimer = null;
      if (_courierPoint != null) setState(() => _courierPoint = null);
      return;
    }
    if (_courierTimer != null) return;
    final courierId = active.courierId!;
    Future<void> load() async {
      final point = await _service.courierPoint(courierId);
      if (mounted && _active?.courierId == courierId) {
        setState(() => _courierPoint = point);
      }
    }

    unawaited(load());
    _courierTimer = Timer.periodic(
      const Duration(seconds: 8),
      (_) => unawaited(load()),
    );
  }

  void _fitMap() {
    if (!_mapReady) return;
    final points = <LatLng>[
      ?_pickup?.latLng,
      ?_destination?.latLng,
      ?_courierPoint,
    ];
    if (points.length >= 2) {
      _map.fitCamera(
        CameraFit.bounds(
          bounds: LatLngBounds.fromPoints(points),
          padding: const EdgeInsets.fromLTRB(56, 96, 56, 56),
          maxZoom: 16,
        ),
      );
    } else if (points.length == 1) {
      _map.move(points.single, 15.5);
    }
  }

  Future<void> _saveDraft(VoltCourierDraft draft) async {
    setState(() => _draft = draft);
    await _store.write(_ownerId, draft);
  }

  Future<void> _choosePoint({required bool pickup}) async {
    final current = pickup ? _draft.pickup : _draft.destination;
    final seed = current?.latLng ?? _draft.pickup?.latLng;
    final result = await Navigator.of(context).push<Map<String, dynamic>>(
      MaterialPageRoute(
        builder: (_) => MapAddressPickerScreen(
          initialLat: seed?.latitude,
          initialLng: seed?.longitude,
          heading: pickup ? 'من أين يستلم المندوب؟' : 'إلى أين يوصّل المندوب؟',
          compact: true,
          coverage: _coverage,
        ),
      ),
    );
    if (!mounted || result == null) return;
    final lat = result['lat'];
    final lng = result['lng'];
    final address = (result['address'] ?? result['title'] ?? '').toString();
    if (lat is! num || lng is! num || address.trim().isEmpty) return;
    final point = VoltPoint(
      address: address.trim().length > 300
          ? address.trim().substring(0, 300)
          : address.trim(),
      latitude: lat.toDouble(),
      longitude: lng.toDouble(),
    );
    // A point outside the zones stays on the map, marked out of range, so the
    // customer sees where it is; sending stays blocked until it is moved.
    setState(() => _error = null);
    await _saveDraft(
      pickup
          ? _draft.copyWith(pickup: () => point, requestId: () => null)
          : _draft.copyWith(destination: () => point, requestId: () => null),
    );
    _refreshSideEffects();
  }

  /// True when [point] is outside every service zone.
  bool _outside(VoltPoint? point) {
    final coverage = _coverage;
    final position = point?.latLng;
    return coverage != null && position != null && !coverage.covers(position);
  }

  String get _outsideMessage {
    final custom = _coverage?.outsideMessage.trim() ?? '';
    return custom.isNotEmpty
        ? custom
        : 'نقطة خارج النطاق. حرّكها داخل المناطق الملوّنة على الخريطة لتطلب مندوبًا.';
  }

  Future<void> _swapPoints() async {
    await _saveDraft(
      _draft.copyWith(
        pickup: () => _draft.destination,
        destination: () => _draft.pickup,
        requestId: () => null,
      ),
    );
    _refreshSideEffects();
  }

  Future<void> _sendRequest() async {
    FocusScope.of(context).unfocus();
    if (_outside(_draft.pickup) || _outside(_draft.destination)) {
      setState(() => _error = _outsideMessage);
      return;
    }
    if (_draft.pickup?.samePlaceAs(_draft.destination) == true) {
      setState(() => _error = 'اختر نقطتين مختلفتين للاستلام والتسليم.');
      return;
    }
    if (!_draft.readyToSend) {
      setState(
        () => _error = 'حدد نقطتي الاستلام والتسليم واكتب ما سيحمله المندوب.',
      );
      return;
    }
    if (_ownerId == null) {
      if (!await ensureCustomerSignIn(context) || !mounted) return;
    }
    final id = _draft.requestId ?? VoltService.newRequestId();
    await _saveDraft(_draft.copyWith(requestId: () => id));
    await _act(
      () => _service.request(
        requestId: id,
        pickup: _draft.pickup!,
        destination: _draft.destination!,
        description: _draft.description,
      ),
    );
  }

  Future<void> _act(
    Future<void> Function() action, {
    bool clear = false,
  }) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
      if (clear) {
        _description.clear();
        await _saveDraft(_draft.cleared());
      }
      await _reloadNow();
    } on ApiRequestException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'تعذر الاتصال بالخادم. حاول مجددًا.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pay(VoltRequest request) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final payment = await _service.pay(request.id);
      if (!payment.alreadyPaid) {
        final uri = ApiService.geideaCheckoutUri(
          sessionId: payment.sessionId,
          redirectUrl: payment.redirectUrl,
        );
        if (uri == null || !await launchGeideaCheckout(uri)) {
          throw const ApiRequestException('تعذر فتح صفحة الدفع. حاول مجددًا.');
        }
      }
      await _reloadNow();
    } on ApiRequestException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'تعذر بدء الدفع. حاول مجددًا.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _startOver(VoltRequest finished) async {
    _description.clear();
    _routeKey = '';
    await _saveDraft(VoltCourierDraft(dismissedRequestId: finished.id));
    setState(() => _error = null);
    _refreshSideEffects();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_requests?.cancel());
    _nearbyTimer?.cancel();
    _courierTimer?.cancel();
    _description.dispose();
    _map.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final active = _active;
    return Scaffold(
      backgroundColor: AppColors.background,
      body: Stack(
        children: [
          Positioned.fill(child: _buildMap()),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: SafeArea(bottom: false, child: _TopBar(active: active)),
          ),
          Align(
            alignment: Alignment.bottomCenter,
            child: _Sheet(
              child: !_ready
                  ? const Padding(
                      padding: EdgeInsets.all(32),
                      child: Center(
                        child: CircularProgressIndicator(
                          color: AppColors.primary,
                        ),
                      ),
                    )
                  : active == null
                  ? _buildComposer()
                  : _buildTrip(active),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMap() {
    final pickup = _pickup?.latLng;
    final destination = _destination?.latLng;
    return FlutterMap(
      mapController: _map,
      options: MapOptions(
        initialCenter: pickup ?? _fallbackCenter,
        initialZoom: 14,
        interactionOptions: const InteractionOptions(
          flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
        ),
        onMapReady: () {
          _mapReady = true;
          _fitMap();
        },
      ),
      children: [
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'com.el7lm.sangoub',
        ),
        if (_coverage case final coverage?) ...[
          CircleLayer(
            circles: [
              for (final zone in coverage.shapes)
                if (zone.polygon == null)
                  CircleMarker(
                    point: zone.center,
                    radius: zone.radius,
                    useRadiusInMeter: true,
                    color: AppColors.primary.withValues(alpha: .07),
                    borderColor: AppColors.primary.withValues(alpha: .6),
                    borderStrokeWidth: 1.5,
                  ),
            ],
          ),
          PolygonLayer(
            polygons: [
              for (final zone in coverage.shapes)
                if (zone.polygon case final points?)
                  Polygon(
                    points: points,
                    color: AppColors.primary.withValues(alpha: .07),
                    borderColor: AppColors.primary.withValues(alpha: .6),
                    borderStrokeWidth: 1.5,
                  ),
            ],
          ),
        ],
        if (_route != null)
          PolylineLayer(
            polylines: [
              Polyline(
                points: _route!.polyline,
                color: _routeColor,
                strokeWidth: 5,
                pattern: _route!.estimated
                    ? const StrokePattern.dotted()
                    : const StrokePattern.solid(),
                borderColor: Colors.white,
                borderStrokeWidth: 2,
              ),
            ],
          ),
        MarkerLayer(
          markers: [
            for (final courier in _couriers)
              Marker(
                point: courier.position,
                width: 30,
                height: 30,
                child: _CourierDot(vehicle: courier.vehicleType),
              ),
            if (_courierPoint != null)
              Marker(
                point: _courierPoint!,
                width: 40,
                height: 40,
                child: const _CourierDot(vehicle: 'motorcycle', live: true),
              ),
            if (pickup != null)
              _pinMarker(
                pickup,
                const _Pin(label: 'أ', color: AppColors.primary),
                outside: _outside(_pickup),
              ),
            if (destination != null)
              _pinMarker(
                destination,
                const _Pin(label: 'ب', color: _ink),
                outside: _outside(_destination),
              ),
          ],
        ),
        const RichAttributionWidget(
          alignment: AttributionAlignment.bottomLeft,
          attributions: [TextSourceAttribution('OpenStreetMap')],
        ),
      ],
    );
  }

  /// A stop pin whose tip sits on [point]; outside the zones it carries an
  /// "out of range" tag above it.
  Marker _pinMarker(LatLng point, _Pin pin, {required bool outside}) {
    return Marker(
      point: point,
      width: outside ? 104 : 40,
      height: outside ? 76 : 48,
      alignment: Alignment.topCenter,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.end,
        children: [
          if (outside)
            Container(
              margin: const EdgeInsets.only(bottom: 4),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFB91C1C),
                borderRadius: BorderRadius.circular(12),
                boxShadow: const [
                  BoxShadow(color: Colors.black26, blurRadius: 4),
                ],
              ),
              child: Text(
                'خارج النطاق',
                style: GoogleFonts.cairo(
                  fontSize: 11,
                  height: 1.4,
                  fontWeight: FontWeight.w800,
                  color: Colors.white,
                ),
              ),
            ),
          pin,
        ],
      ),
    );
  }

  /// The zone price for a trip, so the customer can judge a courier's offer.
  DeliveryFareQuote? _fareFor(VoltPoint? pickup, VoltPoint? destination) {
    final coverage = _coverage;
    if (coverage == null ||
        destination == null ||
        !destination.hasCoordinates) {
      return null;
    }
    return coverage.quote([
      pickup != null && pickup.hasCoordinates
          ? LatLng(pickup.latitude!, pickup.longitude!)
          : null,
    ], LatLng(destination.latitude!, destination.longitude!));
  }

  Widget _buildComposer() {
    final signedIn = _ownerId != null;
    final fare = _draft.pickup != null
        ? _fareFor(_draft.pickup, _draft.destination)
        : null;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'وصّل أي شيء داخل منطقتك',
          style: GoogleFonts.cairo(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: _ink,
            height: 1.35,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          signedIn && _couriers.isNotEmpty
              ? 'مناديب سنجوب متاحون قربك الآن، وأقربهم على بعد حوالي ${_couriers.first.etaMinutes} دقيقة.'
              : 'حدد مكان الاستلام والتسليم، ويرسل لك أقرب مندوب سعر المشوار.',
          style: GoogleFonts.cairo(fontSize: 12.5, color: _muted, height: 1.6),
        ),
        if (signedIn && !_dispatchEnabled) ...[
          const SizedBox(height: 8),
          const _Notice(
            text:
                'خدمة مناديب سنجوب متوقفة حاليًا. يمكنك تجهيز الطلب وإرساله لاحقًا.',
            tone: _NoticeTone.warning,
          ),
        ],
        const SizedBox(height: 14),
        _StopRail(
          pickup: _draft.pickup,
          destination: _draft.destination,
          progress: -1,
          onPickup: _busy ? null : () => _choosePoint(pickup: true),
          onDestination: _busy ? null : () => _choosePoint(pickup: false),
          onSwap: _draft.pickup != null && _draft.destination != null && !_busy
              ? _swapPoints
              : null,
        ),
        if (_outside(_draft.pickup) || _outside(_draft.destination)) ...[
          const SizedBox(height: 10),
          _Notice(text: _outsideMessage, tone: _NoticeTone.error),
        ],
        const SizedBox(height: 10),
        _NearbyStrip(
          signedIn: signedIn,
          couriers: _couriers,
          guestSummary: _guestSummary,
          dispatchEnabled: _dispatchEnabled,
        ),
        if (_route != null) ...[
          const SizedBox(height: 10),
          _RouteSummary(route: _route!),
        ],
        if (fare != null) ...[
          const SizedBox(height: 12),
          VoltFareGuide(fare: fare),
        ],
        const SizedBox(height: 12),
        TextField(
          controller: _description,
          enabled: !_busy,
          maxLength: 300,
          minLines: 1,
          maxLines: 3,
          textInputAction: TextInputAction.done,
          onChanged: (value) => unawaited(
            _saveDraft(
              _draft.copyWith(description: value, requestId: () => null),
            ),
          ),
          style: GoogleFonts.cairo(fontSize: 14, color: _ink),
          decoration: InputDecoration(
            labelText: 'ماذا سيحمل المندوب؟',
            hintText: 'مثال: مفاتيح، أوراق، شنطة صغيرة',
            counterText: '',
            filled: true,
            fillColor: AppColors.background,
            labelStyle: GoogleFonts.cairo(fontSize: 13, color: _muted),
            hintStyle: GoogleFonts.cairo(
              fontSize: 13,
              color: AppColors.textMuted,
            ),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: _line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: _line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(
                color: AppColors.primary,
                width: 1.5,
              ),
            ),
          ),
        ),
        if (_error != null) ...[
          const SizedBox(height: 10),
          _Notice(text: _error!, tone: _NoticeTone.error),
        ],
        const SizedBox(height: 12),
        _PrimaryButton(
          label: signedIn ? 'اطلب سعر المشوار' : 'سجّل الدخول لطلب مندوب',
          busy: _busy,
          onPressed: _sendRequest,
        ),
      ],
    );
  }

  Widget _buildTrip(VoltRequest request) {
    final fare = request.state == 'requested' || request.canAccept
        ? _fareFor(request.pickup, request.destination)
        : null;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Text(
                request.stageLabel,
                style: GoogleFonts.cairo(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                  color: request.isFinished && request.state != 'delivered'
                      ? AppColors.statusCancelled
                      : _ink,
                  height: 1.3,
                ),
              ),
            ),
            if (request.amount != null)
              Text(
                '${_money(request.amount!)} ج.م',
                style: GoogleFonts.cairo(
                  fontSize: 18,
                  fontWeight: FontWeight.w800,
                  color: _routeColor,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
          ],
        ),
        const SizedBox(height: 2),
        Text(
          _stageHint(request),
          style: GoogleFonts.cairo(fontSize: 12.5, color: _muted, height: 1.6),
        ),
        if (fare != null) ...[
          const SizedBox(height: 12),
          VoltFareGuide(
            fare: fare,
            offer: request.canAccept ? request.amount : null,
          ),
        ],
        if (request.progressIndex >= 0) ...[
          const SizedBox(height: 12),
          _ProgressSteps(current: request.progressIndex),
        ],
        const SizedBox(height: 14),
        _StopRail(
          pickup: request.pickup,
          destination: request.destination,
          progress: request.progressIndex,
        ),
        const SizedBox(height: 10),
        _DetailLine(label: 'محتوى الطرد', value: request.description),
        if (request.courierName != null)
          _DetailLine(label: 'المندوب', value: request.courierName!),
        if (request.orderNumber != null)
          _DetailLine(label: 'رقم الطلب', value: request.orderNumber!),
        if (_route != null) ...[
          const SizedBox(height: 6),
          _RouteSummary(route: _route!),
        ],
        if (_loadError != null) ...[
          const SizedBox(height: 10),
          _Notice(text: _loadError!, tone: _NoticeTone.warning),
        ],
        if (_error != null) ...[
          const SizedBox(height: 10),
          _Notice(text: _error!, tone: _NoticeTone.error),
        ],
        const SizedBox(height: 14),
        if (request.canAccept)
          _PrimaryButton(
            label: 'وافق على السعر',
            busy: _busy,
            onPressed: () => _act(() => _service.accept(request.id)),
          ),
        if (request.needsPayment)
          _PrimaryButton(
            label: 'ادفع رسوم المندوب بالبطاقة',
            busy: _busy,
            onPressed: () => _pay(request),
          ),
        if (request.canRetry)
          _PrimaryButton(
            label: 'اطلب عرضًا من مندوب آخر',
            busy: _busy,
            onPressed: () => _act(() => _service.retry(request.id)),
          ),
        if (request.isFinished) ...[
          if (request.canRetry) const SizedBox(height: 8),
          _SecondaryButton(
            label: 'طلب مشوار جديد',
            onPressed: _busy ? null : () => _startOver(request),
          ),
        ],
        if (request.canCancel) ...[
          const SizedBox(height: 8),
          _SecondaryButton(
            label: 'إلغاء الطلب',
            destructive: true,
            onPressed: _busy ? null : () => _confirmCancel(request),
          ),
        ],
      ],
    );
  }

  Future<void> _confirmCancel(VoltRequest request) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text(
            'إلغاء طلب المندوب؟',
            style: GoogleFonts.cairo(fontWeight: FontWeight.w800),
          ),
          content: Text(
            'سيُلغى المشوار ولن يصل المندوب إلى نقطة الاستلام.',
            style: GoogleFonts.cairo(height: 1.6),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: Text('تراجع', style: GoogleFonts.cairo()),
            ),
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: Text(
                'إلغاء الطلب',
                style: GoogleFonts.cairo(
                  color: AppColors.statusCancelled,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ),
      ),
    );
    if (confirmed == true && mounted) {
      await _act(() => _service.cancel(request.id), clear: true);
    }
  }

  static String _money(double amount) => amount == amount.roundToDouble()
      ? amount.toStringAsFixed(0)
      : amount.toStringAsFixed(2);

  static String _stageHint(VoltRequest request) => switch (request.state) {
    'requested' => 'أرسلنا طلبك لأقرب مندوب. يصلك السعر خلال دقائق.',
    'quoted' => 'راجع السعر ووافق عليه ليبدأ المندوب المشوار.',
    'cart' || 'awaiting_payment' =>
      'ادفع رسوم المشوار بالبطاقة، وبعدها يتجه المندوب لنقطة الاستلام.',
    'ready' => 'تم الدفع. المندوب في طريقه لاستلام الطرد.',
    'with_courier' => 'الطرد مع المندوب الآن في طريقه إلى نقطة التسليم.',
    'delivered' => 'وصل الطرد إلى نقطة التسليم.',
    'declined' => 'المندوب غير متاح لهذا المشوار. اطلب عرضًا من مندوب آخر.',
    'expired' => 'لم يكتمل الطلب في الوقت المحدد. اطلب عرضًا جديدًا.',
    'cancelled' => 'أُلغي هذا المشوار.',
    _ => 'نتابع حالة طلبك.',
  };
}

class _TopBar extends StatelessWidget {
  const _TopBar({required this.active});

  final VoltRequest? active;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      child: Row(
        children: [
          Material(
            color: Colors.white,
            shape: const CircleBorder(side: BorderSide(color: _line)),
            child: IconButton(
              tooltip: 'رجوع',
              icon: const Icon(Icons.arrow_back_rounded, color: _ink),
              onPressed: () => Navigator.of(context).maybePop(),
            ),
          ),
          const SizedBox(width: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: _line),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(
                  Icons.electric_moped_rounded,
                  size: 18,
                  color: AppColors.primary,
                ),
                const SizedBox(width: 6),
                Text(
                  'مندوب سنجوب',
                  style: GoogleFonts.cairo(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: _ink,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Sheet extends StatelessWidget {
  const _Sheet({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final maxHeight = MediaQuery.sizeOf(context).height * 0.72;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: maxHeight),
      child: Material(
        color: Colors.white,
        elevation: 12,
        shadowColor: Colors.black26,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        child: SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: EdgeInsets.fromLTRB(
              18,
              10,
              18,
              16 + MediaQuery.viewInsetsOf(context).bottom,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    margin: const EdgeInsets.only(bottom: 12),
                    decoration: BoxDecoration(
                      color: _line,
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
                child,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Pickup and drop-off joined by a rail; the rail turns solid green once
/// the courier is on the way, so the trip state reads at a glance.
class _StopRail extends StatelessWidget {
  const _StopRail({
    required this.pickup,
    required this.destination,
    required this.progress,
    this.onPickup,
    this.onDestination,
    this.onSwap,
  });

  final VoltPoint? pickup;
  final VoltPoint? destination;
  final int progress;
  final VoidCallback? onPickup;
  final VoidCallback? onDestination;
  final VoidCallback? onSwap;

  @override
  Widget build(BuildContext context) {
    final moving = progress >= 3;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _line),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 22,
            height: 92,
            child: CustomPaint(
              painter: _RailPainter(
                color: moving ? _routeColor : AppColors.primary,
                solid: moving,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              children: [
                _StopTile(
                  label: 'الاستلام',
                  placeholder: 'اختر مكان الاستلام',
                  point: pickup,
                  onTap: onPickup,
                ),
                const Divider(height: 8, color: _line),
                _StopTile(
                  label: 'التسليم',
                  placeholder: 'اختر مكان التسليم',
                  point: destination,
                  onTap: onDestination,
                ),
              ],
            ),
          ),
          if (onSwap != null)
            IconButton(
              tooltip: 'تبديل الاستلام والتسليم',
              onPressed: onSwap,
              icon: const Icon(Icons.swap_vert_rounded, color: _muted),
            ),
        ],
      ),
    );
  }
}

class _RailPainter extends CustomPainter {
  const _RailPainter({required this.color, required this.solid});

  final Color color;
  final bool solid;

  @override
  void paint(Canvas canvas, Size size) {
    final x = size.width / 2;
    const top = 22.0;
    final bottom = size.height - 22;
    final line = Paint()
      ..color = color
      ..strokeWidth = 2.5
      ..strokeCap = StrokeCap.round;
    if (solid) {
      canvas.drawLine(Offset(x, top), Offset(x, bottom), line);
    } else {
      for (var y = top; y < bottom; y += 8) {
        canvas.drawLine(
          Offset(x, y),
          Offset(x, (y + 4).clamp(top, bottom)),
          line,
        );
      }
    }
    canvas.drawCircle(
      Offset(x, top - 8),
      7,
      Paint()..color = AppColors.primary,
    );
    canvas.drawCircle(Offset(x, top - 8), 3, Paint()..color = Colors.white);
    canvas.drawRect(
      Rect.fromCenter(center: Offset(x, bottom + 8), width: 13, height: 13),
      Paint()..color = _ink,
    );
  }

  @override
  bool shouldRepaint(_RailPainter old) =>
      old.color != color || old.solid != solid;
}

class _StopTile extends StatelessWidget {
  const _StopTile({
    required this.label,
    required this.placeholder,
    required this.point,
    this.onTap,
  });

  final String label;
  final String placeholder;
  final VoltPoint? point;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final address = point?.address;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    style: GoogleFonts.cairo(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: _muted,
                    ),
                  ),
                  Text(
                    address ?? placeholder,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.cairo(
                      fontSize: 13.5,
                      fontWeight: address == null
                          ? FontWeight.w600
                          : FontWeight.w700,
                      color: address == null ? AppColors.primary : _ink,
                      height: 1.4,
                    ),
                  ),
                ],
              ),
            ),
            if (onTap != null)
              const Icon(Icons.chevron_right_rounded, color: _muted, size: 20),
          ],
        ),
      ),
    );
  }
}

class _ProgressSteps extends StatelessWidget {
  const _ProgressSteps({required this.current});

  final int current;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label:
          'تقدم الطلب: ${VoltRequest.progressSteps[current]}، الخطوة ${current + 1} من ${VoltRequest.progressSteps.length}',
      child: ExcludeSemantics(
        child: Row(
          children: [
            for (var i = 0; i < VoltRequest.progressSteps.length; i++)
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  child: Column(
                    children: [
                      AnimatedContainer(
                        duration: const Duration(milliseconds: 300),
                        height: 5,
                        decoration: BoxDecoration(
                          color: i <= current
                              ? (current >= 3 ? _routeColor : AppColors.primary)
                              : _line,
                          borderRadius: BorderRadius.circular(3),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        VoltRequest.progressSteps[i],
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.cairo(
                          fontSize: 10,
                          fontWeight: i == current
                              ? FontWeight.w800
                              : FontWeight.w600,
                          color: i == current ? _ink : _muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// How many Sangoub couriers are near the pickup and how soon the nearest
/// can arrive; their positions are the scooter markers on the map.
class _NearbyStrip extends StatelessWidget {
  const _NearbyStrip({
    required this.signedIn,
    required this.couriers,
    required this.guestSummary,
    required this.dispatchEnabled,
  });

  final bool signedIn;
  final List<VoltNearbyCourier> couriers;
  final ({int count, int? nearestEtaMinutes, bool dispatchEnabled})?
  guestSummary;
  final bool dispatchEnabled;

  @override
  Widget build(BuildContext context) {
    final guest = guestSummary;
    final nearbyCount = signedIn ? couriers.length : guest?.count ?? 0;
    final (String text, Color ink) = !signedIn
        ? guest == null
              ? ('مناديب سنجوب يغطون المناطق الملوّنة على الخريطة', _muted)
              : !guest.dispatchEnabled
              ? ('الخدمة متوقفة الآن', _muted)
              : guest.count == 0
              ? ('لا يوجد مندوب قريب الآن، سنرسل طلبك لأقرب مندوب يتاح', _muted)
              : (
                  '${guest.count == 1 ? 'مندوب واحد قريب منك' : '${guest.count} مناديب قريبون منك'} · خلال ${guest.nearestEtaMinutes} د تقريبًا',
                  const Color(0xFF047857),
                )
        : !dispatchEnabled
        ? ('الخدمة متوقفة الآن', _muted)
        : couriers.isEmpty
        ? ('لا يوجد مندوب قريب الآن، سنرسل طلبك لأقرب مندوب يتاح', _muted)
        : (
            couriers.length == 1
                ? 'مندوب واحد قريب منك · يصل خلال ${couriers.first.etaMinutes} د تقريبًا'
                : '${couriers.length} مناديب قريبون منك · أقربهم خلال ${couriers.first.etaMinutes} د',
            const Color(0xFF047857),
          );
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: _line),
        ),
        child: Row(
          children: [
            Icon(
              Icons.two_wheeler_rounded,
              size: 18,
              color: nearbyCount == 0 ? _muted : _routeColor,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                text,
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  height: 1.45,
                  fontWeight: FontWeight.w700,
                  color: ink,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _RouteSummary extends StatelessWidget {
  const _RouteSummary({required this.route});

  final VoltRouteMetrics route;

  @override
  Widget build(BuildContext context) {
    final style = GoogleFonts.cairo(
      fontSize: 12.5,
      fontWeight: FontWeight.w700,
      color: _routeColor,
    );
    return Row(
      children: [
        const Icon(Icons.route_rounded, size: 18, color: _routeColor),
        const SizedBox(width: 6),
        Text('المسافة ${route.distanceLabel}', style: style),
        const SizedBox(width: 14),
        const Icon(Icons.schedule_rounded, size: 16, color: _routeColor),
        const SizedBox(width: 4),
        Text('حوالي ${route.durationLabel}', style: style),
        if (route.estimated) ...[
          const SizedBox(width: 8),
          Text(
            '(تقديري)',
            style: style.copyWith(color: _muted, fontWeight: FontWeight.w600),
          ),
        ],
      ],
    );
  }
}

class _DetailLine extends StatelessWidget {
  const _DetailLine({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 92,
            child: Text(
              label,
              style: GoogleFonts.cairo(fontSize: 12.5, color: _muted),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: GoogleFonts.cairo(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: _ink,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

enum _NoticeTone { warning, error }

class _Notice extends StatelessWidget {
  const _Notice({required this.text, required this.tone});

  final String text;
  final _NoticeTone tone;

  @override
  Widget build(BuildContext context) {
    final error = tone == _NoticeTone.error;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: error ? const Color(0xFFFFF1F2) : const Color(0xFFFFFBEB),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Text(
          text,
          style: GoogleFonts.cairo(
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
            height: 1.5,
            color: error ? const Color(0xFFBE123C) : const Color(0xFFB45309),
          ),
        ),
      ),
    );
  }
}

class _PrimaryButton extends StatelessWidget {
  const _PrimaryButton({
    required this.label,
    required this.busy,
    required this.onPressed,
  });

  final String label;
  final bool busy;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 50,
      child: FilledButton(
        onPressed: busy ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: AppColors.primary,
          disabledBackgroundColor: AppColors.primary.withValues(alpha: 0.55),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
        child: busy
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2.4,
                  color: Colors.white,
                ),
              )
            : Text(
                label,
                style: GoogleFonts.cairo(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: Colors.white,
                ),
              ),
      ),
    );
  }
}

class _SecondaryButton extends StatelessWidget {
  const _SecondaryButton({
    required this.label,
    required this.onPressed,
    this.destructive = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final color = destructive ? AppColors.statusCancelled : _ink;
    return SizedBox(
      height: 46,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          side: const BorderSide(color: _line),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
        child: Text(
          label,
          style: GoogleFonts.cairo(
            fontSize: 14,
            fontWeight: FontWeight.w700,
            color: color,
          ),
        ),
      ),
    );
  }
}

class _Pin extends StatelessWidget {
  const _Pin({required this.label, required this.color});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 32,
          height: 32,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: color,
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white, width: 3),
            boxShadow: const [
              BoxShadow(
                color: Colors.black26,
                blurRadius: 6,
                offset: Offset(0, 2),
              ),
            ],
          ),
          child: Text(
            label,
            style: GoogleFonts.cairo(
              fontSize: 13,
              fontWeight: FontWeight.w900,
              color: Colors.white,
              height: 1.1,
            ),
          ),
        ),
        Container(width: 3, height: 12, color: color),
      ],
    );
  }
}

class _CourierDot extends StatelessWidget {
  const _CourierDot({required this.vehicle, this.live = false});

  final String vehicle;
  final bool live;

  @override
  Widget build(BuildContext context) {
    final icon = switch (vehicle) {
      'car' => Icons.directions_car_rounded,
      'bicycle' => Icons.pedal_bike_rounded,
      _ => Icons.two_wheeler_rounded,
    };
    return DecoratedBox(
      decoration: BoxDecoration(
        color: live ? _routeColor : Colors.white,
        shape: BoxShape.circle,
        border: Border.all(
          color: live ? Colors.white : _routeColor,
          width: live ? 3 : 1.5,
        ),
        boxShadow: const [BoxShadow(color: Colors.black26, blurRadius: 4)],
      ),
      child: Icon(
        icon,
        size: live ? 20 : 16,
        color: live ? Colors.white : _routeColor,
      ),
    );
  }
}
