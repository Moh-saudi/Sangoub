import 'dart:async';
import 'dart:ui' show ImageFilter;

import 'package:flutter/foundation.dart' show kDebugMode, kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart' show LatLng;
import 'package:url_launcher/url_launcher.dart';

import '../core/services/api_service.dart';
import '../core/services/delivery_service_coverage.dart';
import 'customer_skeleton.dart';

typedef DeliveryLocation = ({
  String address,
  String details,
  double? lat,
  double? lng,
});

extension DeliveryLocationText on DeliveryLocation {
  String get formattedAddress => details.isEmpty || address.contains(details)
      ? address
      : '$address ($details)';
}

Future<DeliveryLocation?> showDeliveryLocationDialog(
  BuildContext context, {
  required String address,
  String details = '',
  double? lat,
  double? lng,
  Future<void> Function(DeliveryLocation)? saveAccountAddress,
  bool requireAccountSave = false,
}) => showGeneralDialog<DeliveryLocation>(
  context: context,
  barrierLabel: 'عنوان التوصيل',
  barrierDismissible: true,
  barrierColor: const Color(0xB3000000),
  transitionDuration: const Duration(milliseconds: 150),
  pageBuilder: (context, _, _) => _DeliveryLocationDialog(
    address: address,
    details: details,
    point: lat != null && lng != null ? LatLng(lat, lng) : null,
    saveAccountAddress: saveAccountAddress,
    requireAccountSave: requireAccountSave,
  ),
  transitionBuilder: (context, animation, _, child) => FadeTransition(
    opacity: animation,
    child: ScaleTransition(
      scale: Tween(begin: .95, end: 1.0).animate(animation),
      child: child,
    ),
  ),
);

String _uniqueAddress(Iterable<Object?> parts) => parts
    .whereType<String>()
    .expand((part) => part.split(RegExp('[,،]')))
    .map((part) => part.trim())
    .where((part) => part.isNotEmpty)
    .toSet()
    .join('، ');

String _placeAddress(Map<String, dynamic> place) {
  final address = place['address'];
  final a = address is Map ? address : const {};
  final resolved = _uniqueAddress([
    a['office'] ?? a['amenity'] ?? a['shop'] ?? a['building'],
    a['house_number'],
    a['road'] ?? a['pedestrian'] ?? a['street'],
    a['neighbourhood'] ?? a['quarter'],
    a['suburb'] ?? a['city_district'],
    a['city'] ?? a['town'] ?? a['village'] ?? a['municipality'],
    a['state'] ?? a['governorate'],
  ]);
  return resolved.isEmpty ? _uniqueAddress([place['display_name']]) : resolved;
}

class _DeliveryLocationDialog extends StatefulWidget {
  const _DeliveryLocationDialog({
    required this.address,
    required this.details,
    required this.point,
    required this.saveAccountAddress,
    required this.requireAccountSave,
  });

  final String address;
  final String details;
  final LatLng? point;
  final Future<void> Function(DeliveryLocation)? saveAccountAddress;
  final bool requireAccountSave;

  @override
  State<_DeliveryLocationDialog> createState() =>
      _DeliveryLocationDialogState();
}

class _DeliveryLocationDialogState extends State<_DeliveryLocationDialog> {
  static const _orange = Color(0xFFFF5900);
  static const _outside = Color(0xFFDC2626);
  static const _ink = Color(0xFF111827);
  static const _muted = Color(0xFF6B7280);
  static const _border = Color(0xFFE5E7EB);
  static const _canvas = Color(0xFFF9FAFB);
  static const _initialCenter = LatLng(30.025, 31.725);
  static const _debounce = Duration(milliseconds: 1100);
  static const _usesSimulatedLocation =
      kDebugMode && bool.fromEnvironment('SANGOUB_SIMULATED_LOCATION');

  final _map = MapController();
  final _search = TextEditingController();
  late final _address = TextEditingController(text: widget.address);
  late final _details = TextEditingController(text: widget.details);
  late LatLng _center = widget.point ?? _initialCenter;
  late LatLng? _point = widget.point;
  List<Map<String, dynamic>> _results = [];
  Timer? _searchTimer;
  Timer? _reverseTimer;
  int _searchRequest = 0;
  int _reverseRequest = 0;
  int _pointRevision = 0;
  bool _searching = false;
  bool _searchExpanded = false;
  bool _resolving = false;
  bool _locating = false;
  bool _saving = false;
  bool _mapReady = false;
  String _city = '';
  String? _searchError;
  String? _addressError;
  String? _gpsError;
  Future<bool> Function()? _openGpsSettings;
  DeliveryServiceCoverage? _coverage;
  bool _coverageUnavailable = false;

  bool get _outsideCoverage {
    final coverage = _coverage;
    final point = _point ?? _center;
    return coverage != null && !coverage.covers(point);
  }

  @override
  void initState() {
    super.initState();
    unawaited(_loadCoverage());
  }

  Future<void> _loadCoverage() async {
    setState(() => _coverageUnavailable = false);
    try {
      final coverage = await DeliveryServiceCoverage.load();
      if (mounted) setState(() => _coverage = coverage);
    } catch (_) {
      if (mounted) setState(() => _coverageUnavailable = true);
    }
  }

  @override
  void dispose() {
    _searchTimer?.cancel();
    _reverseTimer?.cancel();
    _map.dispose();
    _search.dispose();
    _address.dispose();
    _details.dispose();
    super.dispose();
  }

  static TextStyle _text(
    double size,
    FontWeight weight, [
    Color color = _ink,
  ]) => GoogleFonts.cairo(
    fontSize: size,
    fontWeight: weight,
    color: color,
    height: 1.4,
  );

  void _lookup(String query) {
    final id = ++_searchRequest;
    final term = query.trim();
    _searchTimer?.cancel();
    setState(() {
      _results = [];
      _searching = term.length >= 3;
      _searchError = null;
    });
    if (!_searching) return;
    _searchTimer = Timer(_debounce, () async {
      try {
        final results = await ApiService().searchOsm(query: term);
        if (!mounted || id != _searchRequest) return;
        setState(() {
          _results = results.where((row) => _coordinates(row) != null).toList();
          _searching = false;
          if (_results.isEmpty) {
            _searchError =
                'لا توجد نتائج داخل نطاق الخدمة؛ اكتب عنوانك يدويًا.';
          }
        });
      } catch (_) {
        if (!mounted || id != _searchRequest) return;
        setState(() {
          _searching = false;
          _searchError =
              'تعذر البحث عن العنوان. جرّب مرة أخرى أو اكتبه يدويًا.';
        });
      }
    });
  }

  static LatLng? _coordinates(Map<String, dynamic> row) {
    final lat = double.tryParse(row['lat'].toString());
    final lng = double.tryParse(row['lon'].toString());
    if (lat == null ||
        lng == null ||
        !lat.isFinite ||
        !lng.isFinite ||
        lat.abs() > 90 ||
        lng.abs() > 180) {
      return null;
    }
    return LatLng(lat, lng);
  }

  void _setResolved(Map<String, dynamic> row) {
    _address.text = _placeAddress(row);
    final address = row['address'];
    final fields = address is Map ? address : const {};
    _city = (fields['city'] ?? fields['town'] ?? fields['state'] ?? '')
        .toString();
    _addressError = _address.text.isEmpty
        ? 'لم يُعثر على اسم الشارع؛ اكتب عنوان التوصيل يدويًا.'
        : null;
  }

  void _reverse(LatLng point) {
    final id = ++_reverseRequest;
    _reverseTimer?.cancel();
    setState(() {
      _address.clear();
      _city = '';
      _addressError = null;
      _resolving = true;
    });
    _reverseTimer = Timer(_debounce, () async {
      try {
        final results = await ApiService().searchOsm(
          latitude: point.latitude,
          longitude: point.longitude,
        );
        if (!mounted || id != _reverseRequest) return;
        setState(() {
          _setResolved(results.firstOrNull ?? const {});
          _resolving = false;
        });
      } catch (_) {
        if (!mounted || id != _reverseRequest) return;
        setState(() {
          _addressError =
              'تعذر قراءة عنوان النقطة. اكتب الشارع والمنطقة يدويًا.';
          _resolving = false;
        });
      }
    });
  }

  void _selectPoint(LatLng point, {double? zoom}) {
    _pointRevision++;
    _point = _center = point;
    _gpsError = null;
    if (zoom != null) _map.move(point, zoom);
    _reverse(point);
  }

  void _selectResult(Map<String, dynamic> row) {
    final point = _coordinates(row);
    if (point == null) return;
    _searchRequest++;
    _reverseRequest++;
    _searchTimer?.cancel();
    _reverseTimer?.cancel();
    _pointRevision++;
    FocusScope.of(context).unfocus();
    setState(() {
      _search.clear();
      _searchExpanded = false;
      _results = [];
      _searching = _resolving = false;
      _searchError = _gpsError = null;
      _point = _center = point;
      _setResolved(row);
    });
    _map.move(point, 16);
    if (_address.text.isEmpty) _reverse(point);
  }

  void _closeSearch() {
    _searchRequest++;
    _searchTimer?.cancel();
    FocusScope.of(context).unfocus();
    setState(() {
      _search.clear();
      _searchExpanded = _searching = false;
      _results = [];
      _searchError = null;
    });
  }

  Future<void> _locate() async {
    if (_locating) return;
    final revision = _pointRevision;
    setState(() {
      _locating = true;
      _gpsError = null;
      _openGpsSettings = null;
    });
    void showGpsError(String message, [Future<bool> Function()? settings]) {
      if (!mounted || revision != _pointRevision) return;
      setState(() {
        _gpsError = message;
        _openGpsSettings = settings;
      });
    }

    try {
      if (_usesSimulatedLocation) {
        showGpsError(
          'هذا المحاكي يعطي موقعًا افتراضيًا. حدّد نقطة التوصيل على الخريطة.',
        );
        return;
      }
      bool serviceEnabled = true;
      try {
        serviceEnabled = await Geolocator.isLocationServiceEnabled();
      } on UnsupportedError {
        serviceEnabled = true;
      }
      if (!serviceEnabled) {
        showGpsError(
          'فعّل خدمة الموقع ثم اضغط «موقعي الحالي».',
          kIsWeb ? null : Geolocator.openLocationSettings,
        );
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (!mounted) return;
      if (permission != LocationPermission.whileInUse &&
          permission != LocationPermission.always) {
        showGpsError(
          'اسمح للتطبيق بالوصول إلى الموقع أو حدّد النقطة على الخريطة.',
          !kIsWeb && permission == LocationPermission.deniedForever
              ? Geolocator.openAppSettings
              : null,
        );
        return;
      }
      if (!kIsWeb) {
        try {
          if (await Geolocator.getLocationAccuracy() ==
              LocationAccuracyStatus.reduced) {
            showGpsError(
              'الموقع المسموح به تقريبي. فعّل «الموقع الدقيق» أو حدّد النقطة على الخريطة.',
              Geolocator.openAppSettings,
            );
            return;
          }
        } on UnsupportedError {
          // Platform does not expose reduced accuracy status.
        }
      }
      if (!mounted || revision != _pointRevision) return;
      final position = kIsWeb
          ? await _webCurrentPosition()
          : await _freshPrecisePosition();
      if (!mounted || revision != _pointRevision) return;
      if (!kIsWeb && position.isMocked) {
        showGpsError(
          'الموقع المتاح من الجهاز افتراضي. حدّد نقطة التوصيل على الخريطة.',
        );
        return;
      }
      if (!position.latitude.isFinite || !position.longitude.isFinite) {
        showGpsError(
          'تعذر الوصول إلى GPS؛ اسمح بالموقع أو حدّد النقطة على الخريطة.',
        );
        return;
      }
      _selectPoint(LatLng(position.latitude, position.longitude), zoom: 16);
    } on TimeoutException {
      showGpsError(
        'لم يصل GPS إلى دقة كافية. أعد المحاولة أو حدّد نقطة التسليم على الخريطة.',
      );
    } catch (_) {
      showGpsError(
        'تعذر الوصول إلى GPS؛ اسمح بالموقع أو حدّد النقطة على الخريطة.',
      );
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<Position> _webCurrentPosition() async {
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
    } on TimeoutException {
      return Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 10),
        ),
      );
    }
  }

  Future<Position> _freshPrecisePosition() async {
    final updates = StreamIterator(
      Geolocator.getPositionStream(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.best,
        ),
      ),
    );
    final started = Stopwatch()..start();
    const timeout = Duration(seconds: 14);
    try {
      while (started.elapsed < timeout &&
          await updates.moveNext().timeout(timeout - started.elapsed)) {
        final position = updates.current;
        final age = DateTime.now().difference(position.timestamp);
        if (age >= const Duration(seconds: -5) &&
            age <= const Duration(seconds: 15) &&
            position.accuracy.isFinite &&
            position.accuracy >= 0 &&
            position.accuracy <= 50) {
          return position;
        }
      }
      throw TimeoutException('No precise position');
    } finally {
      await updates.cancel();
    }
  }

  bool get _canConfirm {
    final value = _address.text.trim();
    return !_saving &&
        _coverage != null &&
        !(_coverage!.strictMode && _outsideCoverage) &&
        !_locating &&
        !_resolving &&
        value.length >= 5 &&
        value.length <= 500 &&
        !RegExp(
          r'^(موقع محدد على الخريطة|تعذر البحث|قم بتحريك الخريطة)',
        ).hasMatch(value);
  }

  Future<void> _confirm() async {
    if (!_canConfirm) return;
    final address = _uniqueAddress([_address.text]);
    final details = _details.text.trim();
    if (address.length < 5) {
      setState(
        () => _addressError = 'اكتب اسم الشارع والمنطقة وتفاصيل التوصيل.',
      );
      return;
    }
    // The map opens on a fixed spot. Until the customer picks a point, that
    // spot is not where they live: the fee and the courier would follow it.
    if (_point == null) {
      final confirmed = await _askIfPinIsRight();
      if (!mounted || !confirmed) return;
      setState(() => _point ??= _center);
    }
    final chosen = _point!;
    final result = (
      address: address,
      details: details,
      lat: chosen.latitude,
      lng: chosen.longitude,
    );
    final save = widget.saveAccountAddress;
    if (save != null) {
      setState(() {
        _saving = true;
        _addressError = null;
      });
      try {
        final saving = save(result);
        if (widget.requireAccountSave) {
          await saving;
        } else {
          await saving.timeout(const Duration(seconds: 8));
        }
      } catch (_) {
        if (widget.requireAccountSave) {
          if (mounted) {
            setState(() {
              _saving = false;
              _addressError = 'تعذّر حفظ العنوان. حاول مرة أخرى.';
            });
          }
          return;
        }
      }
    }
    if (mounted && ModalRoute.of(context)?.isCurrent == true) {
      Navigator.of(context).pop(result);
    }
  }

  Future<bool> _askIfPinIsRight() async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('الدبوس على مكانك بالظبط؟'),
            content: const Text(
              'لسه ما حددتش مكانك على الخريطة. المندوب هيوصل لمكان الدبوس، '
              'ورسوم التوصيل بتتحسب عليه.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(true),
                child: const Text('أيوه، ده مكاني'),
              ),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: _orange),
                onPressed: () => Navigator.of(context).pop(false),
                child: const Text('هحدد مكاني'),
              ),
            ],
          ),
        ),
      ) ??
      false;

  Future<void> _showMapLicense() async {
    if (_saving) return;
    final open = await showDialog<bool>(
      context: context,
      builder: (context) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('ترخيص الخريطة'),
          content: const Text(
            '© OpenStreetMap contributors\nOpen Database License (ODbL)',
            textDirection: TextDirection.ltr,
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('إغلاق'),
            ),
            TextButton(
              onPressed: () => Navigator.of(context).pop(true),
              child: const Text('فتح في المتصفح'),
            ),
          ],
        ),
      ),
    );
    if (open == true && mounted) {
      await launchUrl(Uri.https('www.openstreetmap.org', '/copyright'));
    }
  }

  Widget _spinner(double size) => SizedBox.square(
    dimension: size,
    child: const CircularProgressIndicator(strokeWidth: 1.8, color: _orange),
  );

  Widget _input(
    TextEditingController controller,
    String hint, {
    required ValueChanged<String> onChanged,
    _LocationGlyph? icon,
    Widget? suffix,
    int? maxLength,
    bool compact = false,
    bool autofocus = false,
    Color fill = Colors.white,
  }) {
    final borderColor = switch (icon) {
      _LocationGlyph.search => const Color(0xFFD1D5DB),
      _LocationGlyph.building => _border,
      _ => const Color(0xFFD1D5DB),
    };
    final fieldHeight = compact
        ? 36.0
        : (icon == _LocationGlyph.building ? 47.0 : 44.0);
    final style = _text(
      compact ? 12 : (icon == _LocationGlyph.building ? 14 : 13),
      compact ? FontWeight.w600 : FontWeight.w700,
    );
    return SizedBox(
      height: fieldHeight,
      child: TextField(
        controller: controller,
        autofocus: autofocus,
        onChanged: onChanged,
        maxLength: maxLength,
        style: style,
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: style.copyWith(color: const Color(0xFF888D99)),
          isDense: true,
          filled: true,
          fillColor: fill,
          counterText: '',
          contentPadding: EdgeInsets.symmetric(
            horizontal: 12,
            vertical: compact ? 7 : 10,
          ),
          prefixIcon: icon == null
              ? null
              : Center(
                  widthFactor: 1,
                  child: _LocationIcon(
                    icon,
                    size: icon == _LocationGlyph.search ? 15 : 14,
                    color: const Color(0xFF9CA3AF),
                  ),
                ),
          prefixIconConstraints: const BoxConstraints(minWidth: 36),
          suffixIcon: suffix,
          suffixIconConstraints: const BoxConstraints(minWidth: 32),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: BorderSide(color: borderColor),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: _orange, width: 1.5),
          ),
        ),
      ),
    );
  }

  Widget _header() => Container(
    padding: const EdgeInsets.all(14),
    decoration: const BoxDecoration(
      border: Border(bottom: BorderSide(color: _border)),
    ),
    child: Row(
      children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: const Color(0xFFFFF2EC),
            borderRadius: BorderRadius.circular(16),
          ),
          child: const Center(
            child: _LocationIcon(
              _LocationGlyph.compass,
              size: 20,
              color: _orange,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'حدد عنوان التوصيل',
                style: _text(14, FontWeight.w900).copyWith(height: 20 / 14),
              ),
              Text(
                'اختر نقطة التوصيل وأكمل اسم الشارع ورقم المبنى',
                style: _text(10, FontWeight.w400, _muted).copyWith(height: 1.8),
              ),
            ],
          ),
        ),
        _action(
          'إغلاق',
          30,
          () => Navigator.of(context).maybePop(),
          const _LocationIcon(_LocationGlyph.close, size: 18, color: _muted),
        ),
      ],
    ),
  );

  Widget _mapCanvas() => SizedBox(
    height: 220,
    child: Stack(
      fit: StackFit.expand,
      children: [
        FlutterMap(
          mapController: _map,
          options: MapOptions(
            initialCenter: _center,
            initialZoom: 15,
            maxZoom: 19,
            backgroundColor: _border,
            interactionOptions: const InteractionOptions(
              flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
            ),
            onMapReady: () {
              _mapReady = true;
              final point = _point;
              if (point != null &&
                  _address.text.trim().isEmpty &&
                  !_resolving) {
                _reverse(point);
              }
            },
            onTap: (_, point) => _selectPoint(point, zoom: _map.camera.zoom),
            onPositionChanged: (camera, gesture) {
              if (!gesture) return;
              final point = camera.center;
              if ((point.latitude - _center.latitude).abs() < .000001 &&
                  (point.longitude - _center.longitude).abs() < .000001) {
                return;
              }
              _selectPoint(point);
            },
          ),
          children: [
            TileLayer(
              urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
              userAgentPackageName: 'com.el7lm.sangoub',
            ),
          ],
        ),
        Align(
          alignment: Alignment.center,
          child: IgnorePointer(
            child: FractionalTranslation(
              translation: const Offset(0, -.5),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    constraints: const BoxConstraints(maxWidth: 220),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: _outsideCoverage ? _outside : _ink,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: Colors.white24),
                      boxShadow: const [
                        BoxShadow(color: Colors.black26, blurRadius: 8),
                      ],
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        CircleAvatar(
                          radius: 3,
                          backgroundColor: _outsideCoverage
                              ? Colors.white
                              : _orange,
                        ),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            _outsideCoverage
                                ? _coverage!.outsideMessage
                                : _locating
                                ? 'جاري تحديد موقعك...'
                                : _resolving
                                ? 'جاري قراءة العنوان...'
                                : 'نقطة توصيل طلبك',
                            style: _text(
                              10,
                              FontWeight.w900,
                              Colors.white,
                            ).copyWith(height: 1.8),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 4),
                  _LocationIcon(
                    _LocationGlyph.centerPin,
                    size: 36,
                    color: _outsideCoverage ? _outside : _orange,
                  ),
                ],
              ),
            ),
          ),
        ),
        Positioned(
          left: 16,
          bottom: 16,
          child: Material(
            color: Colors.white,
            elevation: 4,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: const BorderSide(color: _border),
            ),
            child: _action(
              'الانتقال إلى موقعي الحالي',
              38,
              _locating ? null : _locate,
              _locating
                  ? _spinner(14)
                  : const _LocationIcon(
                      _LocationGlyph.navigation,
                      size: 16,
                      color: _orange,
                    ),
            ),
          ),
        ),
        Positioned(
          right: 10,
          bottom: 27,
          child: Material(
            color: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(4),
              side: const BorderSide(color: Colors.black26, width: 2),
            ),
            child: Padding(
              padding: const EdgeInsets.all(2),
              child: Column(
                children: [
                  _action(
                    'تكبير',
                    30,
                    () => _zoom(1),
                    const Icon(Icons.add, size: 22, color: Colors.black),
                  ),
                  const SizedBox(
                    width: 30,
                    child: Divider(height: 1, color: Color(0xFFCCCCCC)),
                  ),
                  _action(
                    'تصغير',
                    30,
                    () => _zoom(-1),
                    const Icon(Icons.remove, size: 22, color: Colors.black),
                  ),
                ],
              ),
            ),
          ),
        ),
        Positioned(
          right: 0,
          bottom: 0,
          child: Material(
            color: const Color(0xEEFFFFFF),
            child: InkWell(
              onTap: _saving ? null : _showMapLicense,
              child: const Padding(
                padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                child: Text(
                  '© OpenStreetMap contributors',
                  textDirection: TextDirection.ltr,
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.4,
                    color: Color(0xFF0078A8),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );

  void _zoom(int amount) {
    if (_mapReady) {
      _map.move(
        _map.camera.center,
        (_map.camera.zoom + amount).clamp(1.0, 19.0),
      );
    }
  }

  Widget _action(
    String tooltip,
    double size,
    VoidCallback? onTap,
    Widget child,
  ) => Tooltip(
    message: tooltip,
    child: Semantics(
      button: true,
      enabled: onTap != null,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(4),
        child: SizedBox.square(
          dimension: size,
          child: Center(child: child),
        ),
      ),
    ),
  );

  Widget _searchAndMap() => Stack(
    children: [
      _mapCanvas(),
      if (_searchExpanded)
        Positioned(
          top: 10,
          left: 12,
          right: 12,
          child: Material(
            color: Colors.white,
            elevation: 3,
            borderRadius: BorderRadius.circular(12),
            child: _input(
              _search,
              'ابحث عن شارع أو منطقة',
              onChanged: _lookup,
              icon: _LocationGlyph.search,
              compact: true,
              autofocus: true,
              suffix: _action(
                'إخفاء البحث',
                32,
                _closeSearch,
                const _LocationIcon(
                  _LocationGlyph.close,
                  size: 15,
                  color: _muted,
                ),
              ),
            ),
          ),
        )
      else
        PositionedDirectional(
          top: 10,
          start: 12,
          child: Material(
            color: Colors.white,
            elevation: 4,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(13),
              side: const BorderSide(color: _border),
            ),
            child: _action(
              'البحث عن شارع أو منطقة',
              38,
              () => setState(() => _searchExpanded = true),
              const _LocationIcon(
                _LocationGlyph.search,
                size: 17,
                color: _orange,
              ),
            ),
          ),
        ),
      if (_searching || _results.isNotEmpty)
        Positioned(
          top: 48,
          left: 12,
          right: 12,
          child: Material(
            color: Colors.white,
            elevation: 10,
            clipBehavior: Clip.antiAlias,
            borderRadius: BorderRadius.circular(16),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 162),
              child: _searching
                  ? const Padding(
                      padding: EdgeInsets.all(10),
                      child: CustomerSkeleton(
                        layout: CustomerSkeletonLayout.addressResults,
                        label: 'جارٍ البحث عن العنوان…',
                        inline: true,
                      ),
                    )
                  : ListView.separated(
                      primary: false,
                      padding: EdgeInsets.zero,
                      shrinkWrap: true,
                      itemCount: _results.length,
                      separatorBuilder: (_, _) =>
                          const Divider(height: 1, color: Color(0xFFF3F4F6)),
                      itemBuilder: (context, index) {
                        final row = _results[index];
                        return InkWell(
                          onTap: () => _selectResult(row),
                          child: Padding(
                            padding: const EdgeInsets.all(10),
                            child: Row(
                              children: [
                                const _LocationIcon(
                                  _LocationGlyph.mapPin,
                                  size: 14,
                                  color: _orange,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    row['display_name'].toString(),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: _text(
                                      12,
                                      FontWeight.w700,
                                      const Color(0xFF374151),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
          ),
        ),
    ],
  );

  Widget _addressSummary() => Container(
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: const Color(0xFFFFF8F5),
      border: Border.all(color: const Color(0xFFFFD4C2)),
      borderRadius: BorderRadius.circular(16),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 28,
          height: 28,
          decoration: BoxDecoration(
            color: _orange,
            borderRadius: BorderRadius.circular(12),
          ),
          child: const Center(
            child: _LocationIcon(
              _LocationGlyph.mapPin,
              size: 15,
              color: Colors.white,
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'عنوان التوصيل:',
                      style: _text(
                        10,
                        FontWeight.w900,
                        const Color(0xFF9A3412),
                      ),
                    ),
                  ),
                  if (_city.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: const Color(0xFFFFD4C2)),
                      ),
                      child: Text(
                        _city,
                        style: _text(9, FontWeight.w900, _orange),
                      ),
                    ),
                ],
              ),
              if (_resolving)
                Semantics(
                  liveRegion: true,
                  label: 'جارٍ قراءة الشارع والحي من الخريطة…',
                  child: const FractionallySizedBox(
                    widthFactor: .78,
                    alignment: AlignmentDirectional.centerStart,
                    child: SkeletonShape(height: 12),
                  ),
                )
              else
                Text(
                  _address.text.isEmpty
                      ? 'اضغط «موقعي الحالي» أو حدّد النقطة على الخريطة'
                      : _address.text,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: _text(12, FontWeight.w900),
                ),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _form() => Container(
    padding: const EdgeInsets.all(14),
    decoration: const BoxDecoration(
      border: Border(top: BorderSide(color: _border)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _addressSummary(),
        if (_coverageUnavailable)
          Row(
            children: [
              Expanded(
                child: Text(
                  'تعذر تحميل تغطية التوصيل.',
                  style: _text(12, FontWeight.w600, _outside),
                ),
              ),
              TextButton(
                onPressed: _loadCoverage,
                child: const Text('إعادة المحاولة'),
              ),
            ],
          ),
        for (final error in [
          _searchError,
          _addressError,
          _gpsError,
        ].whereType<String>()) ...[
          const SizedBox(height: 10),
          Semantics(
            liveRegion: true,
            child: Text(
              error,
              style: _text(12, FontWeight.w400, const Color(0xFFB91C1C)),
            ),
          ),
        ],
        if (_gpsError != null && _openGpsSettings != null)
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              onPressed: () async => _openGpsSettings?.call(),
              child: Text(
                'فتح إعدادات الموقع',
                style: _text(12, FontWeight.w700, _orange),
              ),
            ),
          ),
        const SizedBox(height: 10),
        Text(
          'الشارع والمنطقة أو أقرب علامة مميزة',
          style: _text(12, FontWeight.w700),
        ),
        const SizedBox(height: 4),
        _input(
          _address,
          'اسم الشارع، المنطقة، وأقرب علامة مميزة',
          maxLength: 350,
          onChanged: (_) {
            _reverseRequest++;
            _pointRevision++;
            _reverseTimer?.cancel();
            setState(() {
              _resolving = false;
              _addressError = null;
            });
          },
        ),
        const SizedBox(height: 10),
        _input(
          _details,
          'رقم المبنى / الدور / رقم الشقة أو المكتب (اختياري)...',
          maxLength: 100,
          icon: _LocationGlyph.building,
          fill: _canvas,
          onChanged: (_) {},
        ),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: _canConfirm ? _confirm : null,
          style: FilledButton.styleFrom(
            minimumSize: const Size(0, 44),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            backgroundColor: _orange,
            foregroundColor: Colors.white,
            disabledBackgroundColor: _orange.withValues(alpha: .5),
            disabledForegroundColor: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const _LocationIcon(
                _LocationGlyph.check,
                size: 15,
                color: Colors.white,
              ),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  _saving
                      ? 'جارٍ حفظ العنوان…'
                      : widget.saveAccountAddress == null
                      ? 'اختيار عنوان التوصيل'
                      : 'تأكيد وحفظ عنوان التوصيل',
                  textAlign: TextAlign.center,
                  style: _text(14, FontWeight.w700, Colors.white),
                ),
              ),
            ],
          ),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) => BackdropFilter(
    filter: ImageFilter.blur(sigmaX: 4, sigmaY: 4),
    child: Directionality(
      textDirection: TextDirection.rtl,
      child: PopScope(
        canPop: !widget.requireAccountSave || !_saving,
        child: SafeArea(
          child: AnimatedPadding(
            duration: const Duration(milliseconds: 150),
            padding: EdgeInsets.only(
              bottom: MediaQuery.viewInsetsOf(context).bottom,
            ),
            child: LayoutBuilder(
              builder: (context, constraints) => Center(
                child: Padding(
                  padding: const EdgeInsets.all(8),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      maxWidth: 512,
                      maxHeight: constraints.maxHeight * .94,
                    ),
                    child: SizedBox(
                      width: double.infinity,
                      child: Material(
                        color: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(24),
                          side: const BorderSide(color: Color(0xFFE7E9EE)),
                        ),
                        clipBehavior: Clip.antiAlias,
                        elevation: 24,
                        child: SingleChildScrollView(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [_header(), _searchAndMap(), _form()],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

enum _LocationGlyph {
  compass,
  close,
  search,
  building,
  navigation,
  mapPin,
  centerPin,
  check,
}

class _LocationIcon extends StatelessWidget {
  const _LocationIcon(this.glyph, {required this.size, required this.color});

  final _LocationGlyph glyph;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => CustomPaint(
    size: Size.square(size),
    painter: _LocationIconPainter(glyph, color),
  );
}

// The outlined shapes follow the Lucide icons used by ServiceAreaModal.
class _LocationIconPainter extends CustomPainter {
  const _LocationIconPainter(this.glyph, this.color);

  final _LocationGlyph glyph;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..strokeWidth = glyph == _LocationGlyph.check ? 2.5 : 2;
    void line(double x1, double y1, double x2, double y2) =>
        canvas.drawLine(Offset(x1, y1), Offset(x2, y2), stroke);
    void circle(double x, double y, double radius) =>
        canvas.drawCircle(Offset(x, y), radius, stroke);
    switch (glyph) {
      case _LocationGlyph.compass:
        circle(12, 12, 10);
        canvas.drawPath(
          Path()
            ..moveTo(16.24, 7.76)
            ..lineTo(14.436, 13.171)
            ..quadraticBezierTo(14.13, 14.13, 13.171, 14.436)
            ..lineTo(7.76, 16.24)
            ..lineTo(9.564, 10.829)
            ..quadraticBezierTo(9.87, 9.87, 10.829, 9.564)
            ..close(),
          stroke,
        );
      case _LocationGlyph.close:
        line(18, 6, 6, 18);
        line(6, 6, 18, 18);
      case _LocationGlyph.search:
        circle(11, 11, 8);
        line(21, 21, 16.66, 16.66);
      case _LocationGlyph.building:
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(4, 2, 16, 20),
            const Radius.circular(2),
          ),
          stroke,
        );
        canvas.drawPath(
          Path()
            ..moveTo(9, 22)
            ..lineTo(9, 19)
            ..quadraticBezierTo(9, 18, 10, 18)
            ..lineTo(14, 18)
            ..quadraticBezierTo(15, 18, 15, 19)
            ..lineTo(15, 22),
          stroke,
        );
        for (final x in [8.0, 12.0, 16.0]) {
          for (final y in [6.0, 10.0, 14.0]) {
            line(x, y, x + .01, y);
          }
        }
      case _LocationGlyph.navigation:
        canvas.drawPath(
          Path()
            ..moveTo(3, 11)
            ..lineTo(22, 2)
            ..lineTo(13, 21)
            ..lineTo(11, 13)
            ..close(),
          stroke,
        );
      case _LocationGlyph.mapPin:
        canvas.drawPath(
          Path()
            ..moveTo(20, 10)
            ..cubicTo(20, 14.993, 14.461, 20.193, 12.601, 21.799)
            ..quadraticBezierTo(12, 22.201, 11.399, 21.799)
            ..cubicTo(9.539, 20.193, 4, 14.993, 4, 10)
            ..arcToPoint(
              const Offset(20, 10),
              radius: const Radius.circular(8),
            ),
          stroke,
        );
        circle(12, 10, 3);
      case _LocationGlyph.centerPin:
        final pin = Path()
          ..fillType = PathFillType.evenOdd
          ..moveTo(12, 0)
          ..cubicTo(7.58, 0, 4, 3.58, 4, 8)
          ..cubicTo(4, 13.25, 11, 21, 12, 21)
          ..cubicTo(13, 21, 20, 13.25, 20, 8)
          ..cubicTo(20, 3.58, 16.42, 0, 12, 0)
          ..close()
          ..addOval(Rect.fromCircle(center: const Offset(12, 8), radius: 3));
        canvas.drawPath(pin, Paint()..color = color);
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(8.7, 22, 6.6, 2),
            const Radius.circular(2),
          ),
          Paint()
            ..color = Colors.black26
            ..maskFilter = const MaskFilter.blur(BlurStyle.normal, .7),
        );
      case _LocationGlyph.check:
        canvas.drawPath(
          Path()
            ..moveTo(20, 6)
            ..lineTo(9, 17)
            ..lineTo(4, 12),
          stroke,
        );
    }
  }

  @override
  bool shouldRepaint(_LocationIconPainter oldDelegate) =>
      oldDelegate.glyph != glyph || oldDelegate.color != color;
}
