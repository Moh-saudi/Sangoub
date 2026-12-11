import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:latlong2/latlong.dart';
import '../core/services/accurate_location.dart';
import '../core/constants/colors.dart';
import '../core/services/api_service.dart';
import '../core/services/delivery_service_coverage.dart';

class PlaceSearchResult {
  final String displayName;
  final double lat;
  final double lng;

  const PlaceSearchResult({
    required this.displayName,
    required this.lat,
    required this.lng,
  });
}

/// شاشة اختيار وتحديد الموقع الحقيقي مباشرة من الخريطة بالـ GPS والإحداثيات الدقيقة (X, Y)
/// مع ميزة البحث الفوري عن المدن والأحياء وأزرار الانتقال السريع لمناطق الشروق والعاصمة
class MapAddressPickerScreen extends StatefulWidget {
  final double? initialLat;
  final double? initialLng;
  final String? initialTitle;
  final String? initialDetails;
  final bool? initialIsDefault;

  /// Overrides the app-bar title, e.g. for Volt pickup and drop-off points.
  final String? heading;

  /// Hides the address-book fields (label, notes, default) when the caller
  /// only needs a point and its address.
  final bool compact;

  /// When given, the service zones are drawn on the map and the pin says
  /// which zone it is in, or that it is outside the service area.
  final DeliveryServiceCoverage? coverage;

  const MapAddressPickerScreen({
    super.key,
    this.initialLat,
    this.initialLng,
    this.initialTitle,
    this.initialDetails,
    this.initialIsDefault,
    this.heading,
    this.compact = false,
    this.coverage,
  });

  @override
  State<MapAddressPickerScreen> createState() => _MapAddressPickerScreenState();
}

class _MapAddressPickerScreenState extends State<MapAddressPickerScreen> {
  // Map viewport only; an address cannot be saved until the user confirms a
  // GPS fix, search result, or an explicit map position.
  static const LatLng _serviceAreaCenter = LatLng(30.075, 31.6);

  late final MapController _mapController;
  late LatLng _selectedLocation;
  bool _isLocating = false;
  bool _isGeocoding = false;
  bool _hasConfirmedCoordinates = false;
  int _searchRequestId = 0;
  int _reverseRequestId = 0;
  Timer? _debounceTimer;

  // البحث عن العناوين والأماكن
  final TextEditingController _searchController = TextEditingController();
  List<PlaceSearchResult> _searchResults = [];
  bool _isSearching = false;
  Timer? _searchDebounceTimer;

  String _detectedAddressText = '';
  String _detectedCity = '';
  String _detectedDistrict = '';
  String _detectedStreet = '';
  final TextEditingController _titleController = TextEditingController(
    text: 'المنزل',
  );
  final TextEditingController _detailsController = TextEditingController();
  final TextEditingController _notesController = TextEditingController();
  bool _isDefault = true;

  final List<String> _quickLabels = ['المنزل', 'العمل', 'استراحة', 'أخرى'];

  @override
  void initState() {
    super.initState();
    _mapController = MapController();

    // مركز عرض مؤقت فقط حتى يحدد GPS أو المستخدم موقعاً مؤكداً.
    _selectedLocation = widget.initialLat != null && widget.initialLng != null
        ? LatLng(widget.initialLat!, widget.initialLng!)
        : _serviceAreaCenter;
    _hasConfirmedCoordinates =
        widget.initialLat != null && widget.initialLng != null;
    _isDefault = widget.initialIsDefault ?? true;

    if (widget.initialTitle != null && widget.initialTitle!.isNotEmpty) {
      _titleController.text = widget.initialTitle!;
    }
    if (widget.initialDetails != null && widget.initialDetails!.isNotEmpty) {
      _detailsController.text = widget.initialDetails!;
      _detectedAddressText = widget.initialDetails!;
    }

    // إذا لم تُمرر إحداثيات سابقة صريحة، نطلب الموقع الحي مباشرة بالـ GPS الحقيقي
    if (!_hasConfirmedCoordinates) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _getCurrentLocation(animate: true);
      });
    } else {
      _reverseGeocode(_selectedLocation.latitude, _selectedLocation.longitude);
    }
  }

  @override
  void dispose() {
    _debounceTimer?.cancel();
    _searchDebounceTimer?.cancel();
    _searchController.dispose();
    _titleController.dispose();
    _detailsController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  /// البحث الحي عن الأماكن والمدن والأحياء
  void _onSearchChanged(String query) {
    final requestId = ++_searchRequestId;
    _searchDebounceTimer?.cancel();
    final trimmed = query.trim();
    if (trimmed.isEmpty) {
      setState(() {
        _searchResults = [];
        _isSearching = false;
      });
      return;
    }

    _searchDebounceTimer = Timer(const Duration(milliseconds: 400), () async {
      if (!mounted) return;
      setState(() => _isSearching = true);
      try {
        final rows = await ApiService().searchOsm(query: trimmed);
        if (mounted && requestId == _searchRequestId) {
          final results = rows
              .map((m) {
                return PlaceSearchResult(
                  displayName: m['display_name'] as String? ?? '',
                  lat: double.tryParse(m['lat']?.toString() ?? '') ?? 0.0,
                  lng: double.tryParse(m['lon']?.toString() ?? '') ?? 0.0,
                );
              })
              .where((r) => r.lat != 0.0 && r.lng != 0.0)
              .toList();

          setState(() {
            _searchResults = results;
            _isSearching = false;
          });
        }
      } catch (e) {
        debugPrint('Search error: $e');
        if (mounted && requestId == _searchRequestId) {
          setState(() => _isSearching = false);
        }
      }
    });
  }

  void _selectSearchResult(PlaceSearchResult result) {
    final location = LatLng(result.lat, result.lng);
    _clearResolvedAddress();
    setState(() {
      _selectedLocation = location;
      _hasConfirmedCoordinates = true;
      _searchResults = [];
      _searchController.clear();
      FocusScope.of(context).unfocus();
    });
    _mapController.move(location, 16.0);
    _reverseGeocode(result.lat, result.lng);
  }

  /// التقاط موقع المستخدم الحقيقي عبر الـ GPS بدقة عالية
  Future<void> _getCurrentLocation({bool animate = true}) async {
    setState(() => _isLocating = true);
    try {
      LocationPermission permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.deniedForever) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'يرجى تفعيل إذن الموقع من إعدادات الهاتف لتحديد موقعك تلقائياً',
              style: GoogleFonts.cairo(),
            ),
            backgroundColor: Colors.red.shade700,
          ),
        );
        setState(() => _isLocating = false);
        return;
      }

      // Several GPS samples, keeping the most accurate one (web parity with
      // browserGeolocation.ts). The cached last-known position is skipped
      // because it is often stale and far from the customer.
      final fix = await currentAccurateLocation();
      if (mounted && fix.isApproximate) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              fix.isVeryApproximate
                  ? 'الجهاز يحدد موقعًا تقريبيًا فقط (${fix.accuracyLabel}). حرّك الخريطة إلى موقعك الصحيح أو ابحث باسم المكان.'
                  : 'تم تحديد موقعك بدقة تقريبية (${fix.accuracyLabel}). حرّك الخريطة لتعديل النقطة بدقة.',
              style: GoogleFonts.cairo(),
            ),
          ),
        );
      }

      final newLocation = LatLng(fix.latitude, fix.longitude);

      if (mounted) {
        _clearResolvedAddress();
        setState(() {
          _selectedLocation = newLocation;
          _hasConfirmedCoordinates = true;
          _isLocating = false;
        });

        if (animate) {
          _mapController.move(newLocation, fix.isVeryApproximate ? 14.0 : 16.0);
        }

        _reverseGeocode(newLocation.latitude, newLocation.longitude);
      }
    } catch (e) {
      debugPrint('Geolocator error or timeout: $e');
      if (mounted) {
        setState(() => _isLocating = false);
        if (e is LocationUnavailable) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.message, style: GoogleFonts.cairo())),
          );
        }
      }
    }
  }

  /// جلب اسم الشارع / الحي / المدينة تلقائياً من خريطة OpenStreetMap الحقيقية بدون أي تعديل أو اختلاق
  Future<void> _reverseGeocode(double lat, double lng) async {
    final requestId = ++_reverseRequestId;
    _debounceTimer?.cancel();
    _debounceTimer = Timer(const Duration(milliseconds: 500), () async {
      if (!mounted) return;
      setState(() => _isGeocoding = true);
      try {
        final rows = await ApiService().searchOsm(
          latitude: lat,
          longitude: lng,
        );
        if (rows.isNotEmpty && mounted && requestId == _reverseRequestId) {
          final data = rows.first;
          final address = data['address'] is Map
              ? Map<String, dynamic>.from(data['address'] as Map)
              : null;

          String generated = '';
          if (address != null) {
            _detectedStreet =
                (address['road'] ??
                        address['street'] ??
                        address['amenity'] ??
                        address['building'] ??
                        '')
                    .toString()
                    .trim();
            _detectedDistrict =
                (address['suburb'] ??
                        address['neighbourhood'] ??
                        address['quarter'] ??
                        address['residential'] ??
                        address['city_district'] ??
                        '')
                    .toString()
                    .trim();
            _detectedCity =
                (address['city'] ??
                        address['town'] ??
                        address['village'] ??
                        address['municipality'] ??
                        address['county'] ??
                        address['state'] ??
                        '')
                    .toString()
                    .trim();

            final parts = [
              _detectedStreet,
              _detectedDistrict,
              _detectedCity,
            ].where((s) => s.isNotEmpty).toSet().toList();
            if (parts.isNotEmpty) {
              generated = parts.join('، ');
            }
          }

          if (generated.isEmpty) {
            generated = (data['display_name'] as String?) ?? '';
          }

          if (generated.isNotEmpty) {
            setState(() {
              _detectedAddressText = generated;
              _detailsController.text = generated;
            });
          }
        }
      } catch (e) {
        debugPrint('Reverse geocode error: $e');
      } finally {
        if (mounted && requestId == _reverseRequestId) {
          setState(() => _isGeocoding = false);
        }
      }
    });
  }

  void _clearResolvedAddress() {
    _detectedAddressText = '';
    _detectedCity = '';
    _detectedDistrict = '';
    _detectedStreet = '';
    _detailsController.clear();
  }

  /// The pin label: the zone the pin is in, or a warning outside coverage.
  ({String text, Color color}) get _pinLabel {
    final coverage = widget.coverage;
    if (coverage == null || !_hasConfirmedCoordinates) {
      return (text: 'الموقع المحدد للتوصيل', color: AppColors.navy);
    }
    final zone = coverage.zoneNameAt(_selectedLocation);
    if (zone == null) {
      return (text: 'خارج النطاق', color: const Color(0xFFB91C1C));
    }
    return (
      text: zone.isEmpty ? 'داخل منطقة التغطية' : 'داخل $zone',
      color: const Color(0xFF047857),
    );
  }

  void _onConfirmAddress() {
    if (!_hasConfirmedCoordinates) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'حدد موقعك الدقيق باستخدام GPS أو حرّك الخريطة إلى موقعك.',
            style: GoogleFonts.cairo(),
          ),
        ),
      );
      return;
    }
    final details = _detailsController.text.trim().isNotEmpty
        ? _detailsController.text.trim()
        : (_detectedAddressText.isNotEmpty
              ? _detectedAddressText
              : 'الموقع المحدد على الخريطة');

    final title = _titleController.text.trim().isNotEmpty
        ? _titleController.text.trim()
        : (_detectedDistrict.isNotEmpty
              ? _detectedDistrict
              : (_detectedCity.isNotEmpty ? _detectedCity : details));

    final result = {
      'title': title,
      'city': _detectedCity,
      'district': _detectedDistrict,
      'street': _detectedStreet,
      'address': details,
      'details': details,
      'lat': _selectedLocation.latitude, // Y
      'lng': _selectedLocation.longitude, // X
      'notes': _notesController.text.trim(),
      'isDefault': _isDefault,
    };

    Navigator.of(context).pop(result);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back_ios_new_rounded,
            color: AppColors.navy,
            size: 20,
          ),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Text(
          widget.heading ?? 'تحديد موقع التوصيل على الخريطة',
          style: GoogleFonts.cairo(
            fontSize: 16,
            fontWeight: FontWeight.bold,
            color: AppColors.navy,
          ),
        ),
        actions: [
          IconButton(
            icon: _isLocating
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: AppColors.primary,
                    ),
                  )
                : const Icon(
                    Icons.my_location_rounded,
                    color: AppColors.primary,
                  ),
            tooltip: 'موقعي الحالي (GPS)',
            onPressed: _isLocating
                ? null
                : () => _getCurrentLocation(animate: true),
          ),
        ],
      ),
      body: Column(
        children: [
          // ─── الجزء العلوي: خريطة تفاعلية حية مع شريط البحث والمناطق السريعة ───
          Expanded(
            flex: widget.compact ? 7 : 6,
            child: Stack(
              children: [
                FlutterMap(
                  mapController: _mapController,
                  options: MapOptions(
                    initialCenter: _selectedLocation,
                    initialZoom: 15.0,
                    minZoom: 5.0,
                    maxZoom: 18.0,
                    onPositionChanged: (camera, hasGesture) {
                      if (hasGesture) {
                        _clearResolvedAddress();
                        setState(() {
                          _selectedLocation = camera.center;
                          _hasConfirmedCoordinates = true;
                        });
                        _reverseGeocode(
                          camera.center.latitude,
                          camera.center.longitude,
                        );
                      }
                    },
                  ),
                  children: [
                    TileLayer(
                      urlTemplate:
                          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                      userAgentPackageName: 'com.capitaltalabat.app',
                    ),
                    if (widget.coverage case final coverage?) ...[
                      CircleLayer(
                        circles: [
                          for (final zone in coverage.shapes)
                            if (zone.polygon == null)
                              CircleMarker(
                                point: zone.center,
                                radius: zone.radius,
                                useRadiusInMeter: true,
                                color: AppColors.primary.withValues(alpha: .08),
                                borderColor: AppColors.primary.withValues(
                                  alpha: .7,
                                ),
                                borderStrokeWidth: 2,
                              ),
                        ],
                      ),
                      PolygonLayer(
                        polygons: [
                          for (final zone in coverage.shapes)
                            if (zone.polygon case final points?)
                              Polygon(
                                points: points,
                                color: AppColors.primary.withValues(alpha: .08),
                                borderColor: AppColors.primary.withValues(
                                  alpha: .7,
                                ),
                                borderStrokeWidth: 2,
                              ),
                        ],
                      ),
                    ],
                  ],
                ),

                // دبوس التوصيل الثابت في المنتصف (مع توجيه رأس الدبوس لمركز الخريطة بدقة 100%)
                Center(
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      // نقطة ظل الارتكاز على الأرض
                      Container(
                        width: 8,
                        height: 5,
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.35),
                          borderRadius: BorderRadius.circular(5),
                        ),
                      ),
                      // رأس الدبوس ينتهي تماماً عند مركز الشاشة
                      FractionalTranslation(
                        translation: const Offset(0.0, -0.5),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: _pinLabel.color,
                                borderRadius: BorderRadius.circular(20),
                                boxShadow: const [
                                  BoxShadow(
                                    color: Colors.black26,
                                    blurRadius: 8,
                                    offset: Offset(0, 3),
                                  ),
                                ],
                              ),
                              child: Text(
                                _pinLabel.text,
                                style: GoogleFonts.cairo(
                                  color: Colors.white,
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                            const SizedBox(height: 4),
                            const Icon(
                              Icons.location_on_rounded,
                              size: 46,
                              color: AppColors.primary,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                // ─── شريط البحث السريع عن الأماكن والمدن ───
                Positioned(
                  top: 10,
                  left: 12,
                  right: 12,
                  child: Column(
                    children: [
                      Container(
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(12),
                          boxShadow: const [
                            BoxShadow(
                              color: Colors.black12,
                              blurRadius: 8,
                              offset: Offset(0, 2),
                            ),
                          ],
                        ),
                        child: TextField(
                          controller: _searchController,
                          onChanged: _onSearchChanged,
                          style: GoogleFonts.cairo(
                            fontSize: 12.5,
                            color: AppColors.navy,
                          ),
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: 'ابحث عن حي أو شارع أو مكان',
                            hintStyle: GoogleFonts.cairo(
                              fontSize: 12,
                              color: AppColors.textMuted,
                            ),
                            prefixIcon: const Icon(
                              Icons.search_rounded,
                              color: AppColors.primary,
                              size: 19,
                            ),
                            prefixIconConstraints: const BoxConstraints(
                              minWidth: 38,
                              minHeight: 38,
                            ),
                            suffixIcon: _searchController.text.isNotEmpty
                                ? IconButton(
                                    icon: const Icon(
                                      Icons.clear_rounded,
                                      size: 18,
                                      color: AppColors.textMuted,
                                    ),
                                    onPressed: () {
                                      _searchController.clear();
                                      setState(() => _searchResults = []);
                                    },
                                  )
                                : (_isSearching
                                      ? const Padding(
                                          padding: EdgeInsets.all(12),
                                          child: SizedBox(
                                            width: 16,
                                            height: 16,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                              color: AppColors.primary,
                                            ),
                                          ),
                                        )
                                      : null),
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            disabledBorder: InputBorder.none,
                            errorBorder: InputBorder.none,
                            focusedErrorBorder: InputBorder.none,
                            filled: false,
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 10,
                            ),
                          ),
                        ),
                      ),

                      // نتائج البحث المقترحة
                      if (_searchResults.isNotEmpty)
                        Container(
                          margin: const EdgeInsets.only(top: 6),
                          constraints: const BoxConstraints(maxHeight: 200),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(14),
                            boxShadow: const [
                              BoxShadow(
                                color: Colors.black26,
                                blurRadius: 12,
                                offset: Offset(0, 4),
                              ),
                            ],
                          ),
                          child: ListView.separated(
                            shrinkWrap: true,
                            padding: const EdgeInsets.symmetric(vertical: 4),
                            itemCount: _searchResults.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1),
                            itemBuilder: (context, index) {
                              final item = _searchResults[index];
                              return ListTile(
                                dense: true,
                                leading: const Icon(
                                  Icons.location_on_outlined,
                                  color: AppColors.primary,
                                  size: 20,
                                ),
                                title: Text(
                                  item.displayName,
                                  style: GoogleFonts.cairo(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                  ),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                onTap: () => _selectSearchResult(item),
                              );
                            },
                          ),
                        ),
                    ],
                  ),
                ),

                // شارة توثيق الموقع الجغرافي دون إظهار أرقام X, Y التقنية
                Positioned(
                  bottom: 12,
                  right: 12,
                  left: 64,
                  child: Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.95),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                        boxShadow: const [
                          BoxShadow(
                            color: Colors.black12,
                            blurRadius: 6,
                            offset: Offset(0, 2),
                          ),
                        ],
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 8,
                            height: 8,
                            decoration: const BoxDecoration(
                              color: Colors.green,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 6),
                          const Icon(
                            Icons.location_on_outlined,
                            size: 14,
                            color: AppColors.primary,
                          ),
                          const SizedBox(width: 3),
                          Flexible(
                            child: Text(
                              _detectedDistrict.isNotEmpty
                                  ? '$_detectedDistrict${_detectedCity.isNotEmpty ? '، $_detectedCity' : ''}'
                                  : (_detectedCity.isNotEmpty
                                        ? _detectedCity
                                        : 'حرّك الخريطة لتحديد النقطة'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.cairo(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: AppColors.navy,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),

                // زر موقعي الحالي
                Positioned(
                  bottom: 10,
                  left: 12,
                  child: Material(
                    color: Colors.white,
                    shape: const CircleBorder(),
                    elevation: 3,
                    child: IconButton(
                      tooltip: 'موقعي الحالي',
                      constraints: const BoxConstraints.tightFor(
                        width: 44,
                        height: 44,
                      ),
                      padding: EdgeInsets.zero,
                      onPressed: _isLocating
                          ? null
                          : () => _getCurrentLocation(animate: true),
                      icon: _isLocating
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: AppColors.primary,
                              ),
                            )
                          : const Icon(
                              Icons.my_location_rounded,
                              color: AppColors.primary,
                              size: 20,
                            ),
                    ),
                  ),
                ),
              ],
            ),
          ),

          // ─── الجزء السفلي: تفاصيل العنوان واسمه وتأكيد الحفظ ───
          Expanded(
            flex: widget.compact ? 3 : 5,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black12,
                    blurRadius: 16,
                    offset: Offset(0, -4),
                  ),
                ],
              ),
              child: SingleChildScrollView(
                physics: const BouncingScrollPhysics(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Keep delivery fees and ETA server-owned; this screen only
                    // confirms the selected coordinates and address text.
                    if (!widget.compact)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.primaryContainer.withValues(
                            alpha: 0.4,
                          ),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: AppColors.primary.withValues(alpha: 0.2),
                          ),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.location_searching_rounded,
                              color: AppColors.primary,
                              size: 22,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'حدد موقع التسليم بدقة على الخريطة',
                                    style: GoogleFonts.cairo(
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                      color: AppColors.navy,
                                    ),
                                  ),
                                  Text(
                                    'رسوم ووقت التوصيل يظهران في عرض السعر النهائي',
                                    style: GoogleFonts.cairo(
                                      fontSize: 11,
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    if (!widget.compact) const SizedBox(height: 12),

                    // اختيار تسمية العنوان
                    if (!widget.compact) ...[
                      Text(
                        'تسمية العنوان',
                        style: GoogleFonts.cairo(
                          fontSize: 12.5,
                          fontWeight: FontWeight.bold,
                          color: AppColors.navy,
                        ),
                      ),
                      const SizedBox(height: 6),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: _quickLabels.map((lbl) {
                            final isSelected =
                                _titleController.text.trim() == lbl;
                            return Padding(
                              padding: const EdgeInsets.only(left: 8),
                              child: ChoiceChip(
                                label: Text(lbl),
                                selected: isSelected,
                                selectedColor: AppColors.primary,
                                labelStyle: GoogleFonts.cairo(
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                  color: isSelected
                                      ? Colors.white
                                      : AppColors.navy,
                                ),
                                backgroundColor: const Color(0xFFF1F5F9),
                                onSelected: (_) {
                                  setState(() => _titleController.text = lbl);
                                },
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],

                    // حقل العنوان بالتفصيل (اسم الشارع، المبنى، الدور، الشقة/المكتب)
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          widget.compact
                              ? 'وصف المكان (اختياري)'
                              : 'العنوان بالتفصيل',
                          style: GoogleFonts.cairo(
                            fontSize: 12.5,
                            fontWeight: FontWeight.bold,
                            color: AppColors.navy,
                          ),
                        ),
                        if (_isGeocoding)
                          Row(
                            children: [
                              const SizedBox(
                                width: 12,
                                height: 12,
                                child: CircularProgressIndicator(
                                  strokeWidth: 1.5,
                                  color: AppColors.primary,
                                ),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                'جاري كشف اسم المنطقة...',
                                style: GoogleFonts.cairo(
                                  fontSize: 10.5,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                            ],
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    TextField(
                      controller: _detailsController,
                      minLines: 1,
                      maxLines: 2,
                      decoration: InputDecoration(
                        hintText:
                            'اسم الشارع، رقم المبنى/الفيلا، الدور، رقم الشقة أو المكتب...',
                        hintStyle: GoogleFonts.cairo(
                          fontSize: 12,
                          color: const Color(0xFF94A3B8),
                        ),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(
                            color: Color(0xFFE2E8F0),
                          ),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(
                            color: Color(0xFFE2E8F0),
                          ),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(
                            color: AppColors.primary,
                            width: 1.5,
                          ),
                        ),
                        filled: true,
                        fillColor: const Color(0xFFF8FAFC),
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 12,
                        ),
                      ),
                      style: GoogleFonts.cairo(
                        fontSize: 13,
                        color: AppColors.navy,
                      ),
                    ),
                    const SizedBox(height: 10),

                    // ملاحظات إضافية للمندوب
                    if (!widget.compact) ...[
                      Text(
                        'ملاحظات إضافية لمندوب التوصيل (اختياري)',
                        style: GoogleFonts.cairo(
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                          color: AppColors.navy,
                        ),
                      ),
                      const SizedBox(height: 6),
                      TextField(
                        controller: _notesController,
                        decoration: InputDecoration(
                          hintText:
                              'مثال: رن الجرس، الاتصال عند البوابة، ترك الطلب عند الأمن...',
                          hintStyle: GoogleFonts.cairo(
                            fontSize: 12,
                            color: const Color(0xFF94A3B8),
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(14),
                            borderSide: const BorderSide(
                              color: Color(0xFFE2E8F0),
                            ),
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(14),
                            borderSide: const BorderSide(
                              color: Color(0xFFE2E8F0),
                            ),
                          ),
                          focusedBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(14),
                            borderSide: const BorderSide(
                              color: AppColors.primary,
                              width: 1.5,
                            ),
                          ),
                          filled: true,
                          fillColor: const Color(0xFFF8FAFC),
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                        ),
                        style: GoogleFonts.cairo(fontSize: 12.5),
                      ),
                      const SizedBox(height: 8),

                      // تعيين كعنوان رئيسي
                      Row(
                        children: [
                          Checkbox(
                            value: _isDefault,
                            activeColor: AppColors.primary,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(4),
                            ),
                            onChanged: (val) =>
                                setState(() => _isDefault = val ?? false),
                          ),
                          Text(
                            'تعيين كعنوان رئيسي للتوصيل',
                            style: GoogleFonts.cairo(
                              fontSize: 12.5,
                              fontWeight: FontWeight.bold,
                              color: AppColors.navy,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                    ],

                    // زر حفظ وتأكيد العنوان
                    SizedBox(
                      width: double.infinity,
                      height: 46,
                      child: ElevatedButton(
                        onPressed: _onConfirmAddress,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                          elevation: 0,
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(
                              Icons.check_circle_rounded,
                              color: Colors.white,
                              size: 20,
                            ),
                            const SizedBox(width: 8),
                            Text(
                              widget.compact
                                  ? 'تأكيد النقطة'
                                  : 'تأكيد وحفظ العنوان',
                              style: GoogleFonts.cairo(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
