import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../core/services/supabase_service.dart';

class AppConfigProvider with ChangeNotifier, WidgetsBindingObserver {
  final SupabaseService _supabase = SupabaseService();

  String _marketName = 'العاصمة والمناطق المجاورة';
  final String _popularSectionTitle = 'الأكثر طلباً وتوفيراً';
  final String _storesSectionTitle = 'المتاجر';
  final String _mealsSectionTitle = 'قائمة المنتجات';
  final String _offersSectionTitle = 'العروض';
  List<Map<String, dynamic>> _offersBanners = [];
  List<Map<String, dynamic>> _homeSections = [];
  Map<String, dynamic> _martBanner = {
    'enabled': true,
    'title': 'سنجوب ماركت وكل طلبات البيت لحد بابك',
    'badge': 'سنجوب بقالة',
    'areaText': '',
    'btnText': 'تسوق الآن',
    'targetCategory': 'سوبرماركت',
  };
  final List<String> _disabledCategories = [];
  final List<String> _disabledStoreTypes = [];
  final List<String> _archivedStoreIds = [];
  List<String> get disabledCategories => List.unmodifiable(_disabledCategories);
  List<String> get disabledStoreTypes => List.unmodifiable(_disabledStoreTypes);
  List<String> get archivedStoreIds => List.unmodifiable(_archivedStoreIds);
  final List<String> _newAppStoreIds = [];

  /// Archived for older app versions only; see CustomerCatalogVisibility.
  List<String> get newAppStoreIds => List.unmodifiable(_newAppStoreIds);
  Map<String, dynamic> _categoryOverrides = {};
  static const List<Map<String, String>> _categoryTemplates = [
    {
      'code': 'CAT-PRODUCE',
      'name': 'الخضروات والفواكه',
      'image': '/categories/fruits_vegetables.jpg',
    },
    {
      'code': 'CAT-BAKERY',
      'name': 'المخبوزات والخبز',
      'image': '/categories/bakery.jpg',
    },
    {
      'code': 'CAT-MEAT',
      'name': 'اللحوم والدواجن',
      'image': '/categories/meat_poultry.jpg',
    },
    {
      'code': 'CAT-DAIRY',
      'name': 'الألبان والبيض',
      'image': '/categories/dairy_eggs.jpg',
    },
    {
      'code': 'CAT-DELI',
      'name': 'الجبن واللانشون',
      'image': '/categories/cheese_deli.jpg',
    },
    {
      'code': 'CAT-PANTRY',
      'name': 'البقالة والمواد الغذائية',
      'image': '/categories/pantry_canned.jpg',
    },
    {
      'code': 'CAT-BREAKFAST',
      'name': 'الفطار',
      'image': '/categories/breakfast.jpg',
    },
    {
      'code': 'CAT-COOKING',
      'name': 'الطبخ والخبز',
      'image': '/categories/cooking_baking.jpg',
    },
    {
      'code': 'CAT-FROZEN',
      'name': 'الأطعمة المجمدة',
      'image': '/categories/frozen_food.jpg',
    },
    {
      'code': 'CAT-DIET',
      'name': 'أغذية الحمية',
      'image': '/categories/special_diet.jpg',
    },
    {
      'code': 'CAT-BEVERAGES',
      'name': 'المشروبات',
      'image': '/categories/beverages.jpg',
    },
    {
      'code': 'CAT-COFFEE-TEA',
      'name': 'القهوة والشاي',
      'image': '/categories/coffee_tea.jpg',
    },
    {
      'code': 'CAT-SNACKS',
      'name': 'التسالي والشوكولاتة',
      'image': '/categories/snacks_chocolate.jpg',
    },
    {
      'code': 'CAT-ICECREAM',
      'name': 'الآيس كريم',
      'image': '/categories/ice_cream.jpg',
    },
    {
      'code': 'CAT-CLEANING',
      'name': 'المنظفات والغسيل',
      'image': '/categories/cleaning_laundry.jpg',
    },
    {
      'code': 'CAT-HOME',
      'name': 'مستلزمات المنزل',
      'image': '/categories/home_essentials.jpg',
    },
    {
      'code': 'CAT-PERSONAL',
      'name': 'العناية الشخصية',
      'image': '/categories/personal_care.jpg',
    },
    {
      'code': 'CAT-BABY',
      'name': 'مستلزمات الأطفال',
      'image': '/categories/baby_care.jpg',
    },
    {
      'code': 'CAT-PET',
      'name': 'مستلزمات الحيوانات الأليفة',
      'image': '/categories/pet_care.jpg',
    },
    {
      'code': 'CAT-DISPOSABLES',
      'name': 'المستلزمات ذات الاستخدام الواحد',
      'image': '/categories/disposables.jpg',
    },
    {
      'code': 'CAT-STATIONERY',
      'name': 'مستلزمات المكتب والمدرسة',
      'image': '/categories/stationery_school.jpg',
    },
    {
      'code': 'CAT-AUTO',
      'name': 'مستلزمات السيارات',
      'image': '/categories/automotive.jpg',
    },
    {
      'code': 'CAT-OUTDOOR',
      'name': 'مستلزمات الرحلات',
      'image': '/categories/picnic_outdoor.jpg',
    },
    {
      'code': 'CAT-SEASONAL',
      'name': 'مستلزمات المواسم والمناسبات',
      'image': '/categories/seasonal_products.jpg',
    },
  ];
  int _maxSlides = 6;
  String _sliderMode = 'automatic';
  bool _isLoading = true;
  String? _errorMessage;

  String get marketName => _marketName;
  String get popularSectionTitle => _popularSectionTitle;
  String get storesSectionTitle => _storesSectionTitle;
  String get mealsSectionTitle => _mealsSectionTitle;
  String get offersSectionTitle => _offersSectionTitle;
  List<Map<String, dynamic>> get offersBanners =>
      List.unmodifiable(_offersBanners);
  List<Map<String, dynamic>> get homeSections =>
      List.unmodifiable(_homeSections);
  Map<String, dynamic> get martBanner => Map.unmodifiable(_martBanner);

  Map<String, dynamic>? _announcement;
  Timer? _announcementTimer;

  /// The dashboard's one-line notice, only while it is on and inside its
  /// dates. The phone checks the dates itself, so content saved on the
  /// device cannot keep an ended notice on screen.
  Map<String, dynamic>? get announcement {
    final saved = _announcement;
    return saved != null && saved['enabled'] == true && _inDates(saved)
        ? saved
        : null;
  }

  String _storeListTitle = '';
  List<String> _storeListIds = const [];
  String get storeListTitle => _storeListTitle;

  /// The stores the admin chose for the home page, in the admin's order.
  List<String> get storeListIds => _storeListIds;

  /// Redraws the home when the notice starts or ends while the app is open.
  void _watchAnnouncement() {
    _announcementTimer?.cancel();
    final saved = _announcement;
    if (_disposed || saved == null || saved['enabled'] != true) return;
    final now = DateTime.now();
    Duration? next;
    for (final key in const ['startsAt', 'endsAt']) {
      final wait = DateTime.tryParse('${saved[key] ?? ''}')?.difference(now);
      if (wait == null || wait.isNegative) continue;
      if (next == null || wait < next) next = wait;
    }
    if (next == null) return;
    // A browser cannot wait longer than 24 days in one timer.
    const longest = Duration(hours: 12);
    _announcementTimer = Timer(
      next < longest ? next + const Duration(seconds: 1) : longest,
      () {
        if (_disposed) return;
        notifyListeners();
        _watchAnnouncement();
      },
    );
  }

  List<Map<String, dynamic>> _launchPopups = const [];
  int _contentRevision = 0;

  /// Goes up each time dashboard content is read, so screens can ask again
  /// which launch popups apply.
  int get contentRevision => _contentRevision;

  static bool _inDates(Map<String, dynamic> popup) {
    final now = DateTime.now().toUtc();
    final starts = DateTime.tryParse('${popup['startsAt'] ?? ''}');
    final ends = DateTime.tryParse('${popup['endsAt'] ?? ''}');
    if (starts == null || ends == null) return false;
    return !now.isBefore(starts) && !now.isAfter(ends);
  }

  static bool _usable(Map<String, dynamic> popup) =>
      popup['enabled'] == true &&
      '${popup['id'] ?? ''}'.isNotEmpty &&
      '${popup['imageUrl'] ?? ''}'.trim().isNotEmpty;

  /// The dashboard's popups meant for every customer, on and inside their
  /// dates, highest priority first. Used when the server cannot be asked.
  List<Map<String, dynamic>> get launchPopups =>
      _launchPopups.where(_inDates).toList(growable: false);

  /// Reads the launch popup function's answer; tests pass their own.
  final Future<Object?> Function(Map<String, dynamic> params)? loadPopups;

  /// Sends a popup event to the database; tests pass their own.
  final Future<void> Function(String popupId, String event)? sendPopupEvent;

  /// Counts a view or tap of a launch popup for the dashboard. Never
  /// throws: a lost count must not disturb the customer.
  Future<void> recordLaunchPopupEvent(String popupId, String event) async {
    try {
      final sender = sendPopupEvent;
      if (sender != null) return await sender(popupId, event);
      await _supabase.client.rpc(
        'record_launch_popup_event',
        params: {'p_popup_id': popupId, 'p_event': event},
      );
    } catch (error) {
      debugPrint('Launch popup event error: $error');
    }
  }

  /// The popups whose audience matches this customer, best first. The
  /// database decides, since it alone sees the customer's orders. The
  /// location is the delivery address chosen in the app, if any.
  Future<List<Map<String, dynamic>>> launchPopupsForMe({
    double? latitude,
    double? longitude,
    String? location,
  }) async {
    final params = <String, dynamic>{
      'p_lat': latitude,
      'p_lng': longitude,
      'p_location': (location ?? '').trim().isEmpty ? null : location!.trim(),
    };
    try {
      final loader = loadPopups;
      final raw = loader != null
          ? await loader(params)
          : await _supabase.client.rpc('launch_popups_for_me', params: params);
      if (raw is List) {
        return raw
            .whereType<Map>()
            .map((popup) => Map<String, dynamic>.unmodifiable(popup))
            .where((popup) => _usable(popup) && _inDates(popup))
            .toList(growable: false);
      }
    } catch (error) {
      debugPrint('Launch popups error: $error');
    }
    return launchPopups;
  }

  List<Map<String, String>> get marketCategories {
    final categories = _categoryTemplates
        .where((category) {
          final code = category['code']!;
          final name = category['name']!;
          return !_disabledCategories.contains(code) &&
              !_disabledCategories.contains(name);
        })
        .map((category) {
          final override = _categoryOverrides[category['code']];
          final values = override is Map ? override : const <String, dynamic>{};
          return <String, String>{
            'code': category['code']!,
            'name': (values['name_ar'] ?? category['name']).toString(),
            'image': (values['image'] ?? category['image']).toString(),
          };
        })
        .toList();
    categories.sort((a, b) {
      final left = _categoryOverrides[a['code']];
      final right = _categoryOverrides[b['code']];
      final leftOrder = left is Map ? left['sort_order'] as num? : null;
      final rightOrder = right is Map ? right['sort_order'] as num? : null;
      return (leftOrder ??
              _categoryTemplates.indexWhere(
                (item) => item['code'] == a['code'],
              ))
          .compareTo(
            rightOrder ??
                _categoryTemplates.indexWhere(
                  (item) => item['code'] == b['code'],
                ),
          );
    });
    return List.unmodifiable(categories);
  }

  bool get isLoading => _isLoading;
  String? get errorMessage => _errorMessage;
  int get maxSlides => _maxSlides;
  bool get sliderIsAutomatic => _sliderMode == 'automatic';

  static const List<String> _defaultHomeSectionOrder = [
    'slider',
    'stores',
    'offers',
    'products',
  ];
  static const Set<String> _knownHomeSectionTypes = {
    'slider',
    'stores',
    'offers',
    'products',
  };

  List<String> get orderedHomeSectionTypes {
    if (_homeSections.isEmpty) return _defaultHomeSectionOrder;
    final seen = <String>{};
    return List.unmodifiable(
      _homeSections
          .map((section) => section['type']?.toString())
          .whereType<String>()
          .where((type) => _knownHomeSectionTypes.contains(type))
          .where(seen.add),
    );
  }

  bool isSectionEnabled(String type) {
    final section = _homeSections.where((item) => item['type'] == type);
    if (section.isEmpty) return true;
    return section.first['enabled'] != false;
  }

  AppConfigProvider({
    this.loadContent,
    this.loadPopups,
    this.sendPopupEvent,
    SharedPreferences? preferences,
  }) : _preferences = preferences {
    if (preferences != null) {
      _restoreFromPreferences(preferences);
    } else if (loadContent == null) {
      unawaited(_restoreSavedContent());
    }
    WidgetsBinding.instance.addObserver(this);
    unawaited(refresh());
  }

  static const _savedContentKey = 'sangoub_app_content_v1';
  static const _cachedKeys = <String>{
    'config',
    'campaigns',
    'martBanner',
    'disabledCategories',
    'disabledStoreTypes',
    'archivedStoreIds',
    'newAppStoreIds',
    'categoryOverrides',
    'launchPopup',
    'launchPopups',
    'announcement',
    'storeList',
  };

  final SharedPreferences? _preferences;
  bool _loadedFromServer = false;
  bool _isFetching = false;
  int _retryCount = 0;
  Timer? _retryTimer;

  bool get isFetching => _isFetching;

  bool get _shouldPersist => loadContent == null || _preferences != null;

  void _restoreFromPreferences(SharedPreferences prefs) {
    try {
      final saved = prefs.getString(_savedContentKey);
      if (saved == null || _disposed || _loadedFromServer) return;
      final decoded = jsonDecode(saved);
      if (decoded is! Map) return;
      applyContent(Map<String, dynamic>.from(decoded));
      _isLoading = false;
    } catch (error) {
      debugPrint('Saved app content could not be read: $error');
    }
  }

  Future<void> _restoreSavedContent() async {
    try {
      final prefs = _preferences ?? await SharedPreferences.getInstance();
      if (_disposed || _loadedFromServer) return;
      _restoreFromPreferences(prefs);
      if (!_disposed &&
          (_offersBanners.isNotEmpty || _homeSections.isNotEmpty)) {
        notifyListeners();
      }
    } catch (error) {
      debugPrint('Saved app content could not be loaded: $error');
    }
  }

  Future<void> _saveContent(Map<String, dynamic> content) async {
    if (!_shouldPersist) return;
    try {
      final trimmed = <String, dynamic>{};
      for (final key in _cachedKeys) {
        if (content.containsKey(key)) {
          trimmed[key] = content[key];
        }
      }
      final prefs = _preferences ?? await SharedPreferences.getInstance();
      await prefs.setString(_savedContentKey, jsonEncode(trimmed));
    } catch (error) {
      debugPrint('App content could not be saved on the device: $error');
    }
  }

  /// Reads the raw app_content value; tests pass their own.
  final Future<Object?> Function()? loadContent;

  Future<Object?> _readContent() async {
    final loader = loadContent;
    if (loader != null) return loader();
    final row = await _supabase.client
        .from('app_content')
        .select('content')
        .eq('id', true)
        .maybeSingle();
    return row?['content'];
  }

  static const _resumeRefreshGap = Duration(minutes: 1);
  DateTime? _lastRefresh;
  bool _disposed = false;
  RealtimeChannel? _contentChannel;

  RealtimeChannel _subscribeToAppContent() {
    final channel = _supabase.client.channel('customer:app_content');
    channel.onPostgresChanges(
      event: PostgresChangeEvent.all,
      schema: 'public',
      table: 'app_content',
      callback: (_) {
        if (!_disposed && !_isFetching) unawaited(refresh());
      },
    );
    return channel.subscribe();
  }

  /// Dashboard changes (a new launch popup, banners) reach a customer who
  /// returns to the app, not only one who restarts it.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed || _disposed || _isFetching) return;
    final last = _lastRefresh;
    if (last != null && DateTime.now().difference(last) < _resumeRefreshGap) {
      return;
    }
    unawaited(refresh());
  }

  @override
  void dispose() {
    _disposed = true;
    _retryTimer?.cancel();
    _announcementTimer?.cancel();
    final channel = _contentChannel;
    if (channel != null) {
      unawaited(_supabase.client.removeChannel(channel));
    }
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  Future<void> refresh() async {
    _retryTimer?.cancel();
    _lastRefresh = DateTime.now();
    _isFetching = true;
    if (_offersBanners.isEmpty && !_loadedFromServer) {
      _isLoading = true;
    }
    _errorMessage = null;
    notifyListeners();
    try {
      final rawContent = await _readContent();
      final content = rawContent is String
          ? jsonDecode(rawContent) as Map<String, dynamic>
          : rawContent is Map
          ? Map<String, dynamic>.from(rawContent)
          : <String, dynamic>{};

      _loadedFromServer = true;
      _retryCount = 0;
      applyContent(content);
      unawaited(_saveContent(content));
      if (loadContent == null && _contentChannel == null && !_disposed) {
        _contentChannel = _subscribeToAppContent();
      }
    } catch (error) {
      _errorMessage = 'تعذر تحميل إعدادات الصفحة الرئيسية من Supabase.';
      debugPrint('Supabase app content error: $error');
      if (!_disposed &&
          !_loadedFromServer &&
          loadContent == null &&
          _retryCount < 2) {
        _retryCount++;
        final delay = Duration(seconds: _retryCount * 3);
        _retryTimer = Timer(delay, () {
          if (!_disposed && !_loadedFromServer) unawaited(refresh());
        });
      }
    } finally {
      _isFetching = false;
      _isLoading = false;
      if (!_disposed) notifyListeners();
    }
  }

  /// Reads the dashboard's app_content into this provider.
  @visibleForTesting
  void applyContent(Map<String, dynamic> content) {
    final config = content['config'];
    if (content['martBanner'] is Map) {
      _martBanner = Map<String, dynamic>.from(content['martBanner'] as Map);
    }
    _disabledCategories
      ..clear()
      ..addAll(
        (content['disabledCategories'] as List? ?? const []).map(
          (value) => value.toString(),
        ),
      );
    _disabledStoreTypes
      ..clear()
      ..addAll(
        (content['disabledStoreTypes'] as List? ?? const []).map(
          (value) => value.toString(),
        ),
      );
    _archivedStoreIds
      ..clear()
      ..addAll(
        (content['archivedStoreIds'] as List? ?? const [])
            .map((value) => value.toString().trim())
            .where((value) => value.isNotEmpty),
      );
    _newAppStoreIds
      ..clear()
      ..addAll(
        (content['newAppStoreIds'] as List? ?? const [])
            .map((value) => value.toString().trim())
            .where((value) => value.isNotEmpty),
      );
    if (content['categoryOverrides'] is Map) {
      _categoryOverrides = Map<String, dynamic>.from(
        content['categoryOverrides'] as Map,
      );
    }
    if (config is Map && config['sections'] is List) {
      _homeSections = (config['sections'] as List)
          .whereType<Map>()
          .map((section) => Map<String, dynamic>.from(section))
          .toList();
      final rawMaxSlides = config['maxSlides'];
      if (rawMaxSlides is num) {
        _maxSlides = rawMaxSlides.toInt().clamp(1, 10).toInt();
      }
      if (config['sliderMode'] is String) {
        _sliderMode = config['sliderMode'] as String;
      }
    }

    final announcement = content['announcement'];
    _announcement =
        announcement is Map && '${announcement['text'] ?? ''}'.trim().isNotEmpty
        ? Map<String, dynamic>.unmodifiable(announcement)
        : null;
    _watchAnnouncement();
    final storeList = content['storeList'];
    final listOn = storeList is Map && storeList['enabled'] == true;
    _storeListTitle = listOn ? '${storeList['title'] ?? ''}'.trim() : '';
    _storeListIds = listOn && storeList['storeIds'] is List
        ? List.unmodifiable(
            (storeList['storeIds'] as List).map((id) => '$id').toSet(),
          )
        : const [];
    _launchPopups = _everyonePopups(content);
    _contentRevision++;
    _offersBanners = _activeCampaigns(
      content['campaigns'],
    ).take(_maxSlides).toList();
    _marketName =
        (content['martBanner'] is Map
                ? (content['martBanner'] as Map)['areaText']
                : null)
            ?.toString() ??
        _marketName;
  }

  /// Saved popups whose audience is everyone, best first. The first
  /// dashboard version saved a single launchPopup with no audience.
  static List<Map<String, dynamic>> _everyonePopups(
    Map<String, dynamic> content,
  ) {
    final raw = content['launchPopups'] is List
        ? content['launchPopups'] as List
        : [content['launchPopup']];
    final popups = raw
        .whereType<Map>()
        .map((popup) => Map<String, dynamic>.unmodifiable(popup))
        .where((popup) {
          final audience = popup['audience'];
          return _usable(popup) &&
              (audience is! Map || (audience['segment'] ?? 'all') == 'all') &&
              (audience is! Map ||
                  ((audience['zoneIds'] as List?)?.isEmpty ?? true) &&
                      '${audience['locationText'] ?? ''}'.trim().isEmpty);
        })
        .toList();
    int priority(Map<String, dynamic> popup) =>
        (popup['priority'] is num) ? (popup['priority'] as num).toInt() : 0;
    popups.sort((a, b) => priority(b).compareTo(priority(a)));
    return List.unmodifiable(popups);
  }

  List<Map<String, dynamic>> _activeCampaigns(dynamic rawCampaigns) {
    if (rawCampaigns is! List) return [];
    final now = DateTime.now().toUtc();
    final campaigns =
        rawCampaigns.whereType<Map>().map(Map<String, dynamic>.from).where((
          campaign,
        ) {
          if (campaign['enabled'] != true) return false;
          final startsAt = DateTime.tryParse(
            (campaign['startsAt'] ?? '').toString(),
          );
          final endsAt = DateTime.tryParse(
            (campaign['endsAt'] ?? '').toString(),
          );
          if (startsAt != null && now.isBefore(startsAt.toUtc())) return false;
          if (endsAt != null && !now.isBefore(endsAt.toUtc())) return false;
          return [
            'imageUrl',
            'image',
            'title',
            'subtitle',
            'desc',
            'btnText',
            'tag',
          ].any((key) => (campaign[key] ?? '').toString().trim().isNotEmpty);
        }).toList()..sort(
          (a, b) => ((a['priority'] as num?)?.toInt() ?? 0).compareTo(
            (b['priority'] as num?)?.toInt() ?? 0,
          ),
        );

    return campaigns.take(10).toList().asMap().entries.map((entry) {
      final index = entry.key;
      final campaign = entry.value;
      final palettes = <List<Color>>[
        const [Color(0xFFFF5A00), Color(0xFFFF8A00)],
        const [Color(0xFF1B2538), Color(0xFF2C3E5D)],
        const [Color(0xFF0F766E), Color(0xFF14B8A6)],
      ];
      final icons = <IconData>[
        Icons.local_offer_rounded,
        Icons.storefront_rounded,
        Icons.shopping_bag_rounded,
      ];
      return <String, dynamic>{
        ...campaign,
        'image': campaign['imageUrl'] ?? campaign['image'],
        'title': campaign['title'] ?? '',
        'subtitle': campaign['subtitle'] ?? '',
        'tag': campaign['tag'] ?? '',
        'btnText': campaign['btnText'] ?? '',
        'gradient': palettes[index % palettes.length],
        'icon': icons[index % icons.length],
        'targetType': campaign['targetType'] ?? 'offers',
        'targetId': campaign['targetId'] ?? '',
      };
    }).toList();
  }

  String getDynamicPopularTitle({String? userAddressTitle}) =>
      _popularSectionTitle;
}
