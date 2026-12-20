import 'offer_metadata.dart';

class ProductOptionItem {
  final String name;
  final double price;

  const ProductOptionItem({required this.name, required this.price});

  factory ProductOptionItem.fromMap(Map<String, dynamic> map) {
    final value = map['price'] ?? map['extra_price'] ?? map['additionalPrice'];
    return ProductOptionItem(
      name: (map['name'] ?? map['label'] ?? '').toString(),
      price: value is num ? value.toDouble() : 0,
    );
  }
}

class ProductOptionGroup {
  static const String multiSeparator = ' + ';

  final String id;
  final String title;
  final bool required;
  final bool multiple;
  final List<ProductOptionItem> options;

  const ProductOptionGroup({
    required this.id,
    required this.title,
    this.required = false,
    this.multiple = false,
    this.options = const [],
  });

  List<String> parseSelected(String? raw) {
    if (raw == null || raw.trim().isEmpty) return const [];
    final trimmed = raw.trim();
    if (options.any((opt) => opt.name == trimmed)) return [trimmed];
    if (!multiple) return [trimmed];
    final seen = <String>{};
    final out = <String>[];
    for (final part in trimmed.split(multiSeparator)) {
      final name = part.trim();
      if (name.isNotEmpty && seen.add(name)) out.add(name);
    }
    return out;
  }

  bool isSelected(String? raw, String optionName) =>
      parseSelected(raw).contains(optionName);

  String? toggleValue(String? currentRaw, String? optionName) {
    if (optionName == null) return null;
    if (!multiple) {
      if (!required && currentRaw == optionName) return null;
      return optionName;
    }
    final next = parseSelected(currentRaw).toSet();
    if (!next.add(optionName)) next.remove(optionName);
    if (next.isEmpty) return null;
    final ordered = <String>[
      for (final opt in options)
        if (next.contains(opt.name)) opt.name,
      for (final name in next)
        if (!options.any((opt) => opt.name == name)) name,
    ];
    return ordered.join(multiSeparator);
  }

  double extraPriceFor(String? raw) {
    var total = 0.0;
    for (final name in parseSelected(raw)) {
      for (final opt in options) {
        if (opt.name == name) {
          total += opt.price;
          break;
        }
      }
    }
    return total;
  }

  factory ProductOptionGroup.fromMap(Map<String, dynamic> map) {
    final rawOptions = map['options'] ?? map['choices'];
    final options = rawOptions is List
        ? rawOptions
              .whereType<Map>()
              .map(
                (item) =>
                    ProductOptionItem.fromMap(Map<String, dynamic>.from(item)),
              )
              .toList()
        : <ProductOptionItem>[];

    return ProductOptionGroup(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? map['name'] ?? '').toString(),
      required:
          map['required'] == true ||
          (map['min_selections'] is num && (map['min_selections'] as num) > 0),
      multiple:
          map['multiple'] == true ||
          map['multi_select'] == true ||
          map['type'] == 'checkbox' ||
          (map['max_selections'] is num && (map['max_selections'] as num) > 1),
      options: options,
    );
  }
}

class ProductOption {
  final String name;
  final double additionalPrice;
  final bool isDefault;

  const ProductOption({
    required this.name,
    this.additionalPrice = 0,
    this.isDefault = false,
  });

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is ProductOption &&
          runtimeType == other.runtimeType &&
          name == other.name;

  @override
  int get hashCode => name.hashCode;
}

class ProductModel {
  static String? _resolveCatalogImage(Map<String, dynamic> data) {
    String? text(dynamic value) =>
        value is String && value.trim().isNotEmpty ? value.trim() : null;
    var image = text(
      data['image_url'] ??
          data['imageUrl'] ??
          data['image_key'] ??
          data['banner_url'] ??
          data['banner'],
    );
    final name = (data['name'] ?? '').toString().toLowerCase();
    final category = (data['category'] ?? '').toString().toLowerCase();

    // Match the website catalog resolver so Flutter uses the exact same
    // catalog URL, category artwork, and curated fallback for each product.
    if (image == null || image.contains('548839140-29a749e1bc4e')) {
      if (['قهوة', 'اسبريسو', 'لاتيه', 'كابتشينو'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=600&q=80';
      } else if ([
        'كرواسون',
        'باتيه',
        'مخبوز',
        'خبز',
        'عيش',
      ].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=600&q=80';
      } else if (['فطور', 'وجبة', 'ساندوتش'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1509722747041-616f39b57569?auto=format&fit=crop&w=600&q=80';
      } else if (['فول', 'فلافل', 'طعمية'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?auto=format&fit=crop&w=600&q=80';
      } else if ([
        'مياه',
        'نستله',
        'عصير',
        'بيبسي',
        'كولا',
      ].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1523362628745-0c100150b504?auto=format&fit=crop&w=600&q=80';
      } else if (['شاي', 'ليبتون'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=600&q=80';
      } else if (name.contains('برجر')) {
        image =
            'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=600&q=80';
      } else if (['شيبس', 'شيبسي', 'سناكس', 'دوريتوس'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=600&q=80';
      } else if (['شوكولات', 'بسكويت', 'ويفر'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1549007994-cb92caebd54b?auto=format&fit=crop&w=600&q=80';
      } else if (['جبن', 'لبن', 'حليب', 'زبادي'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=600&q=80';
      } else if (category.contains('منظف') ||
          ['صابون', 'مسحوق'].any(name.contains)) {
        image =
            'https://images.unsplash.com/photo-1583947215259-38e31be8751f?w=600&auto=format&fit=crop&q=80';
      } else {
        image = '/brand/sangoub-market-logo.jpg';
      }
    } else if (image.contains('1585421514738-01798e348b17') ||
        (category.contains('منظفات') && image.contains('1585421514738'))) {
      image =
          'https://images.unsplash.com/photo-1583947215259-38e31be8751f?w=600&auto=format&fit=crop&q=80';
    } else if (name.contains('صابون دوف') && image.contains('556228720')) {
      image =
          'https://images.unsplash.com/photo-1600857544200-b2f666a9a2ec?auto=format&fit=crop&w=600&q=80';
    }
    return image;
  }

  final String id;
  final String storeId;
  final String storeName;
  final String name;
  final String nameEn;
  final String description;
  final double price;
  final double? originalPrice;
  final String category;
  final String categoryId;
  final String brand, offerTitle, offerStatus;
  final String offerPlacement;
  final int? offerPriority;
  final DateTime? offerStart, offerEnd;
  final String? offerSubmittedAt, offerApprovedAt, offerRejectedAt;
  final Map<String, String> specifications;
  final String? imageUrl;
  final bool inStock;
  final bool archived;
  final bool isPopular;
  final double rating;
  final int ratingCount;
  final String preparationTime;
  final int calories;
  final String? badge;
  final List<ProductOptionGroup> optionGroups;
  final DateTime? updatedAt;

  const ProductModel({
    required this.id,
    required this.storeId,
    required this.storeName,
    required this.name,
    this.nameEn = '',
    required this.description,
    required this.price,
    this.originalPrice,
    required this.category,
    this.categoryId = '',
    this.brand = '',
    this.specifications = const {},
    this.offerTitle = '',
    this.offerStatus = '',
    this.offerPlacement = 'default',
    this.offerPriority,
    this.offerStart,
    this.offerEnd,
    this.offerSubmittedAt,
    this.offerApprovedAt,
    this.offerRejectedAt,
    this.imageUrl,
    this.inStock = true,
    this.archived = false,
    this.isPopular = false,
    this.rating = 0,
    this.ratingCount = 0,
    this.preparationTime = '',
    this.calories = 0,
    this.badge,
    this.optionGroups = const [],
    this.updatedAt,
  });

  bool get isAvailable => inStock && !archived;
  bool offerIsActiveAt(DateTime now) =>
      isAvailable &&
      offerStatus != 'pending_approval' &&
      offerStatus != 'rejected' &&
      (offerStart == null || !now.isBefore(offerStart!)) &&
      (offerEnd == null || now.isBefore(offerEnd!));

  String? get visibleBadge => offerIsActiveAt(DateTime.now()) ? badge : null;

  bool get hasDiscount =>
      originalPrice != null &&
      originalPrice! > price &&
      offerIsActiveAt(DateTime.now());

  int get discountPercentage {
    if (!hasDiscount || !originalPrice!.isFinite || !price.isFinite) {
      return 0;
    }
    return (((originalPrice! - price) / originalPrice!) * 100).round();
  }

  String get effectiveImageUrl => imageUrl ?? '';
  String get image => effectiveImageUrl;
  String get restaurantName => storeName;
  String get prepTime => preparationTime;
  int get reviewsCount => ratingCount;

  List<ProductOption> get sizes => _optionsFor('حجم', 'size');
  List<ProductOption> get addOns => optionGroups
      .where((group) => !_isSizeGroup(group.title))
      .expand(_toOptions)
      .toList();

  ProductModel withStoreName(String value) => ProductModel(
    id: id,
    storeId: storeId,
    storeName: value,
    name: name,
    nameEn: nameEn,
    description: description,
    price: price,
    originalPrice: originalPrice,
    category: category,
    categoryId: categoryId,
    brand: brand,
    specifications: specifications,
    offerTitle: offerTitle,
    offerStatus: offerStatus,
    offerPlacement: offerPlacement,
    offerPriority: offerPriority,
    offerStart: offerStart,
    offerEnd: offerEnd,
    offerSubmittedAt: offerSubmittedAt,
    offerApprovedAt: offerApprovedAt,
    offerRejectedAt: offerRejectedAt,
    imageUrl: imageUrl,
    inStock: inStock,
    archived: archived,
    isPopular: isPopular,
    rating: rating,
    ratingCount: ratingCount,
    preparationTime: preparationTime,
    calories: calories,
    badge: badge,
    optionGroups: optionGroups,
    updatedAt: updatedAt,
  );

  bool _isSizeGroup(String value) =>
      value.contains('حجم') || value.toLowerCase().contains('size');

  List<ProductOption> _optionsFor(String arabic, String english) => optionGroups
      .where(
        (group) =>
            group.title.contains(arabic) ||
            group.title.toLowerCase().contains(english),
      )
      .expand(_toOptions)
      .toList();

  List<ProductOption> _toOptions(ProductOptionGroup group) => group.options
      .map(
        (option) =>
            ProductOption(name: option.name, additionalPrice: option.price),
      )
      .toList();

  factory ProductModel.fromMap(Map<String, dynamic> data) {
    String? text(dynamic value) =>
        value is String && value.trim().isNotEmpty ? value.trim() : null;
    double? number(dynamic value) => value is num ? value.toDouble() : null;
    final rawGroups = data['optionGroups'] ?? data['options'];
    final groups = rawGroups is List
        ? rawGroups
              .whereType<Map>()
              .map(
                (group) => ProductOptionGroup.fromMap(
                  Map<String, dynamic>.from(group),
                ),
              )
              .toList()
        : <ProductOptionGroup>[];
    final store = data['stores'];
    final storeMap = store is Map
        ? Map<String, dynamic>.from(store)
        : const <String, dynamic>{};
    final specs =
        data['specifications'] ?? data['properties'] ?? data['attributes'];
    final price = number(data['price']) ?? 0;
    final originalPrice = number(
      data['original_price'] ?? data['originalPrice'],
    );
    final offer = decodeOfferTitle(
      text(data['offer_title'] ?? data['offerTitle']) ?? '',
    );
    final meta = offer.metadata;
    final status = text(
      meta['status'] ?? data['offer_status'] ?? data['offerStatus'],
    );
    final priority = number(meta['priority'] ?? data['offerPriority']);

    return ProductModel(
      id: (data['id'] ?? '').toString(),
      storeId: (data['store_id'] ?? data['storeId'] ?? '').toString(),
      storeName: text(data['storeName'] ?? storeMap['name']) ?? '',
      name: text(data['name']) ?? '',
      nameEn: text(data['name_en'] ?? data['nameEn']) ?? '',
      description: text(data['description']) ?? '',
      price: price,
      originalPrice: originalPrice,
      category: text(data['category']) ?? 'عام',
      categoryId: text(data['category_id'] ?? data['categoryId']) ?? '',
      brand: text(data['brand'] ?? data['brand_name']) ?? '',
      specifications: Map.unmodifiable({
        if (specs is Map)
          for (final MapEntry(:key, :value) in specs.entries)
            if (key is String &&
                value is String &&
                value.trim().isNotEmpty &&
                key != 'sku' &&
                key != 'barcode')
              key: value.trim(),
      }),
      offerTitle: offer.title,
      offerStatus: switch (status) {
        'approved' || 'pending_approval' || 'rejected' => status!,
        _ when originalPrice != null && originalPrice > price => 'approved',
        _ when offer.title.isNotEmpty && originalPrice != null =>
          'pending_approval',
        _ => '',
      },
      offerPlacement:
          text(meta['placement'] ?? data['offerPlacement']) ?? 'default',
      offerPriority: priority != null && priority >= 1 && priority <= 20
          ? priority.toInt()
          : null,
      offerStart: parseOfferBoundary(
        meta['start'] ?? data['offer_start_date'] ?? data['offerStartDate'],
      ),
      offerEnd: parseOfferBoundary(
        meta['end'] ?? data['offer_end_date'] ?? data['offerEndDate'],
        end: true,
      ),
      offerSubmittedAt: text(meta['submittedAt'] ?? data['offerSubmittedAt']),
      offerApprovedAt: text(meta['approvedAt'] ?? data['offerApprovedAt']),
      offerRejectedAt: text(meta['rejectedAt'] ?? data['offerRejectedAt']),
      imageUrl: _resolveCatalogImage(data),
      inStock: (data['is_available'] ?? data['inStock']) != false,
      archived: data['archived'] == true,
      isPopular: data['is_popular'] == true || data['isPopular'] == true,
      rating: number(data['rating']) ?? 0,
      ratingCount: (data['rating_count'] ?? data['ratingCount']) is num
          ? ((data['rating_count'] ?? data['ratingCount']) as num).toInt()
          : 0,
      preparationTime:
          text(data['preparation_time'] ?? data['prep_time']) ?? '',
      calories: (data['calories'] is num)
          ? (data['calories'] as num).toInt()
          : 0,
      badge: text(data['badge']),
      optionGroups: groups,
      updatedAt: DateTime.tryParse(
        (data['updated_at'] ?? data['updatedAt'] ?? '').toString(),
      ),
    );
  }
}
