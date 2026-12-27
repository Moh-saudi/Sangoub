import 'offer_metadata.dart';

double? _optionalDouble(dynamic value) {
  if (value is num) return value.toDouble();
  if (value is String) return double.tryParse(value.trim());
  return null;
}

int? _optionalInt(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value.trim());
  return null;
}

/// Orders by `sortOrder`, keeping the stored order for equal or missing values.
List<T> _sortedByOrder<T>(List<T> items, int? Function(T) order) {
  final indexed = [for (var i = 0; i < items.length; i++) (i, items[i])];
  indexed.sort((a, b) {
    final byOrder = (order(a.$2) ?? 1 << 20).compareTo(order(b.$2) ?? 1 << 20);
    return byOrder != 0 ? byOrder : a.$1.compareTo(b.$1);
  });
  return [for (final entry in indexed) entry.$2];
}

String? _optionalText(dynamic value) {
  if (value == null) return null;
  final text = value.toString().trim();
  return text.isEmpty ? null : text;
}

/// One choice inside an option group. Legacy rows only carry `{name, price}`;
/// the variants system adds pricing mode, availability and ordering.
class ProductOptionItem {
  final String? id;
  final String name;

  /// Difference from the product base price. The server sums this field.
  final double price;

  /// Raw value: the full price for `override`, the added amount for `delta`.
  final double? priceValue;
  final String? pricingMode;
  final String? skuSuffix;
  final bool isDefault;
  final bool isAvailable;
  final int? sortOrder;

  const ProductOptionItem({
    this.id,
    required this.name,
    required this.price,
    this.priceValue,
    this.pricingMode,
    this.skuSuffix,
    this.isDefault = false,
    this.isAvailable = true,
    this.sortOrder,
  });

  factory ProductOptionItem.fromMap(Map<String, dynamic> map) {
    final value =
        map['price'] ??
        map['extra_price'] ??
        map['additionalPrice'] ??
        map['priceModifier'];
    final mode = _optionalText(map['pricingMode'] ?? map['pricing_mode']);
    return ProductOptionItem(
      id: _optionalText(map['id']),
      name: (map['name'] ?? map['label'] ?? '').toString().trim(),
      price: _optionalDouble(value) ?? 0,
      priceValue: _optionalDouble(map['priceValue'] ?? map['price_value']),
      pricingMode: mode == 'override' || mode == 'delta' ? mode : null,
      skuSuffix: _optionalText(map['skuSuffix'] ?? map['sku_suffix']),
      isDefault: map['isDefault'] == true || map['is_default'] == true,
      isAvailable: map['isAvailable'] != false && map['is_available'] != false,
      sortOrder: _optionalInt(map['sortOrder'] ?? map['sort_order']),
    );
  }
}

class ProductOptionGroup {
  /// Wire separator for several choices in one group, as the order API
  /// parses it (src/utils/productOptions.ts). Shown to people as "، ".
  static const String multiSeparator = ' + ';
  static const String displaySeparator = '، ';

  final String id;
  final String title;
  final bool required;
  final String? groupType;
  final String? selectionType;
  final String? type;
  final int? sortOrder;
  final bool isAddonGroup;
  final String? addonGroupCode;
  final List<String> allowedCategories;

  /// Legacy multi-select flags (`multiple`, `multi_select`, `max_selections`).
  final bool legacyMultiple;

  /// All choices, unavailable ones included. Use [availableOptions] for display.
  final List<ProductOptionItem> options;

  const ProductOptionGroup({
    required this.id,
    required this.title,
    this.required = false,
    bool multiple = false,
    this.groupType,
    this.selectionType,
    this.type,
    this.sortOrder,
    this.isAddonGroup = false,
    this.addonGroupCode,
    this.allowedCategories = const [],
    this.options = const [],
  }) : legacyMultiple = multiple;

  bool get multiple => isMultiSelectGroup(this);
  bool get isPrimary => isPrimaryOptionGroup(this);

  List<ProductOptionItem> get availableOptions => options
      .where((option) => option.isAvailable && option.name.isNotEmpty)
      .toList();

  ProductOptionItem? optionNamed(String name) {
    for (final option in options) {
      if (option.name == name) return option.isAvailable ? option : null;
    }
    return null;
  }

  /// The choice a primary group starts with: the default, else the first one.
  ProductOptionItem? get initialOption {
    final available = availableOptions;
    if (available.isEmpty) return null;
    for (final option in available) {
      if (option.isDefault) return option;
    }
    return available.first;
  }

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
      if (!required && !isPrimary && currentRaw == optionName) return null;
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

  /// Sum of the stored price differences, as the order API computes it.
  double extraPriceFor(String? raw) {
    var total = 0.0;
    for (final name in parseSelected(raw)) {
      final option = optionNamed(name);
      if (option != null) total += option.price;
    }
    return total;
  }

  factory ProductOptionGroup.fromMap(Map<String, dynamic> map) {
    final rawOptions = map['options'] ?? map['choices'] ?? map['values'];
    final options = rawOptions is List
        ? rawOptions
              .whereType<Map>()
              .map(
                (item) =>
                    ProductOptionItem.fromMap(Map<String, dynamic>.from(item)),
              )
              .toList()
        : <ProductOptionItem>[];
    final categories = map['allowedCategories'] ?? map['allowed_categories'];

    return ProductOptionGroup(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? map['name'] ?? '').toString().trim(),
      required:
          map['required'] == true ||
          (map['min_selections'] is num && (map['min_selections'] as num) > 0),
      multiple:
          map['multiple'] == true ||
          map['multi_select'] == true ||
          (map['max_selections'] is num && (map['max_selections'] as num) > 1),
      groupType: _optionalText(map['groupType'] ?? map['group_type']),
      selectionType: _optionalText(
        map['selectionType'] ?? map['selection_type'],
      ),
      type: _optionalText(map['type']),
      sortOrder: _optionalInt(map['sortOrder'] ?? map['sort_order']),
      isAddonGroup:
          map['isAddonGroup'] == true || map['is_addon_group'] == true,
      addonGroupCode: _optionalText(
        map['addonGroupCode'] ?? map['addon_group_code'],
      ),
      allowedCategories: categories is List
          ? categories.map((value) => value.toString()).toList()
          : const [],
      options: _sortedByOrder(options, (option) => option.sortOrder),
    );
  }
}

/// Several choices may be picked: add-on groups and checkbox groups.
/// Matches isMultiSelectGroup in src/utils/productVariants.ts, plus the legacy
/// `multiple` flag that older products and the order API still use.
bool isMultiSelectGroup(ProductOptionGroup group) {
  if (group.selectionType == 'multiple' || group.type == 'checkbox') {
    return true;
  }
  if (group.isAddonGroup &&
      group.selectionType != 'single' &&
      group.type != 'radio') {
    return true;
  }
  return group.legacyMultiple &&
      group.selectionType != 'single' &&
      group.type != 'radio';
}

final _primaryTitle = RegExp(r'خبز|عيش|مقاس|حجم|size|bread|style');

/// The main variant (bread, size, style): exactly one choice is required.
bool isPrimaryOptionGroup(ProductOptionGroup group) {
  if (group.isAddonGroup || isMultiSelectGroup(group)) return false;
  const primaryTypes = {'bread', 'size', 'style'};
  return primaryTypes.contains(group.groupType) ||
      group.required ||
      group.selectionType == 'single' ||
      group.type == 'radio' ||
      _primaryTitle.hasMatch(group.title.toLowerCase());
}

double getOptionPriceValue(ProductOptionItem option) =>
    option.priceValue ?? option.price;

/// `override` replaces the base price; anything else adds to it. Options
/// without a mode (legacy products) add their price, as before.
String getOptionPricingMode(
  ProductOptionItem option, [
  ProductOptionGroup? group,
]) => option.pricingMode == 'override' ? 'override' : 'delta';

/// Label suffix: "(14 ج.م)" for a full price, "(+10 ج.م)" for an addition.
String? optionPriceLabel(
  ProductOptionItem option,
  ProductOptionGroup group,
  String Function(double) money,
) {
  final value = getOptionPriceValue(option);
  if (value <= 0) return null;
  return getOptionPricingMode(option, group) == 'override'
      ? '(${money(value)})'
      : '(+${money(value)})';
}

class VariantPrice {
  /// Base after the primary choice: replaced (override) or increased (delta).
  final double effectiveBase;
  final double addonsTotal;

  /// What to add to the product price per unit; sent to the cart and order.
  final double extraPriceDelta;

  const VariantPrice({
    required this.effectiveBase,
    required this.addonsTotal,
    required this.extraPriceDelta,
  });

  double get unitPrice => effectiveBase + addonsTotal;
}

/// Unit price of one combination, matching the web storefront.
VariantPrice calculateVariantPrice(
  double basePrice,
  List<ProductOptionGroup> groups,
  Map<String, String> selected,
) {
  var effectiveBase = basePrice;
  var addonsTotal = 0.0;
  for (final group in groups) {
    for (final name in group.parseSelected(selected[group.title])) {
      final option = group.optionNamed(name);
      if (option == null) continue;
      final value = getOptionPriceValue(option);
      if (group.multiple) {
        addonsTotal += value;
      } else if (getOptionPricingMode(option, group) == 'override' &&
          value > 0) {
        effectiveBase = value;
      } else {
        effectiveBase += value;
      }
    }
  }
  double cents(double value) => (value * 100).roundToDouble() / 100;
  return VariantPrice(
    effectiveBase: cents(effectiveBase),
    addonsTotal: cents(addonsTotal),
    extraPriceDelta: cents(effectiveBase + addonsTotal - basePrice),
  );
}

/// First problem with a selection, or null when it can go to the cart.
String? validateVariantSelection(
  List<ProductOptionGroup> groups,
  Map<String, String> selected,
) {
  for (final group in groups) {
    final chosen = group
        .parseSelected(selected[group.title])
        .where((name) => group.optionNamed(name) != null)
        .toList();
    final mandatory =
        group.required ||
        (group.isPrimary && group.availableOptions.isNotEmpty);
    if (mandatory && chosen.isEmpty) return 'اختر ${group.title} أولًا.';
    if (!group.multiple && chosen.length > 1) {
      return 'اختر خياراً واحداً من ${group.title}.';
    }
  }
  return null;
}

/// Starting selection: each primary group on its default or first choice.
Map<String, String> initialVariantSelection(List<ProductOptionGroup> groups) =>
    {
      for (final group in groups)
        if (group.isPrimary && group.initialOption != null)
          group.title: group.initialOption!.name,
    };

/// A stored selection as people read it: several add-ons joined by "، ".
String displaySelectedOptionValue(String raw) => raw
    .split(ProductOptionGroup.multiSeparator)
    .map((part) => part.trim())
    .where((part) => part.isNotEmpty)
    .join(ProductOptionGroup.displaySeparator);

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

  /// Category names from the main category down to the deepest one; empty
  /// when the product only has [category].
  final List<String> categoryPath;

  /// [categoryPath], or [category] alone when the product has no path.
  List<String> get categoryTrail =>
      categoryPath.isNotEmpty ? categoryPath : [category.trim()];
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

  /// Main variant kind from `products.primary_option_type` (bread, size, style).
  final String? primaryOptionType;

  /// Shared add-on groups from `products.addon_group_codes`.
  final List<String> addonGroupCodes;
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
    this.categoryPath = const [],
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
    this.primaryOptionType,
    this.addonGroupCodes = const [],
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

  /// The main choice the listed [price] buys, such as "تمن كيلو (125 جم)",
  /// so a list never shows a price without saying what it is for. Null when
  /// every choice costs the same, or when no choice matches the price.
  String? get listedPriceChoice {
    for (final group in optionGroups) {
      if (!group.isPrimary) continue;
      final options = group.availableOptions;
      if (options.length < 2) continue;
      double cost(ProductOptionItem option) =>
          getOptionPricingMode(option, group) == 'override'
          ? getOptionPriceValue(option)
          : price + getOptionPriceValue(option);
      final costs = options.map(cost).toSet();
      if (costs.length < 2) continue;
      for (final option in options) {
        if ((cost(option) - price).abs() < 0.005) return option.name;
      }
      return null;
    }
    return null;
  }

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
    categoryPath: categoryPath,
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
    primaryOptionType: primaryOptionType,
    addonGroupCodes: addonGroupCodes,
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

  List<ProductOption> _toOptions(ProductOptionGroup group) => group
      .availableOptions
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
      categoryPath: List.unmodifiable([
        if (data['category_path'] ?? data['categoryPath'] case final List path)
          for (final part in path)
            if (part is String && part.trim().isNotEmpty) part.trim(),
      ]),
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
      optionGroups: _sortedByOrder(groups, (group) => group.sortOrder),
      primaryOptionType: text(
        data['primary_option_type'] ?? data['primaryOptionType'],
      ),
      addonGroupCodes: switch (data['addon_group_codes'] ??
          data['addonGroupCodes']) {
        final List<dynamic> codes =>
          codes
              .map((code) => code.toString())
              .where((c) => c.isNotEmpty)
              .toList(),
        _ => const <String>[],
      },
      updatedAt: DateTime.tryParse(
        (data['updated_at'] ?? data['updatedAt'] ?? '').toString(),
      ),
    );
  }
}

/// One line for a cart or invoice row: "الخبز: شامي · الإضافات: بيضة، جبنة".
String describeSelectedOptions(Map<String, String> selected) => selected.entries
    .where((entry) => entry.value.trim().isNotEmpty)
    .map((entry) => '${entry.key}: ${displaySelectedOptionValue(entry.value)}')
    .join(' · ');
