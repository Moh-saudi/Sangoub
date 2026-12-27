class StoreModel {
  final String id;
  final String name;
  final String nameEn;
  final String type;
  final String category;
  final String status;
  final double minOrder;
  final double? deliveryFee;

  /// Saved store location; zone delivery pricing measures from here.
  final double? latitude;
  final double? longitude;
  final String locationInDistrict;
  final String deliveryTime;
  final String? imageUrl;
  final String? bannerUrl;
  final String? logoUrl;
  final double rating;
  final int ratingCount;
  final DateTime? updatedAt;
  final bool archived;

  /// A store with thousands of products: the app reads its products a page
  /// at a time when its page opens, not with the catalog at start.
  final bool catalogOnDemand;

  const StoreModel({
    required this.id,
    required this.name,
    this.nameEn = '',
    this.type = 'متجر',
    this.category = 'breakfast',
    this.status = 'closed',
    this.minOrder = 0,
    this.deliveryFee,
    this.latitude,
    this.longitude,
    this.locationInDistrict = '',
    this.deliveryTime = '',
    this.imageUrl,
    this.bannerUrl,
    this.logoUrl,
    this.rating = 0,
    this.ratingCount = 0,
    this.updatedAt,
    this.archived = false,
    this.catalogOnDemand = false,
  });

  String get normalizedStatus {
    switch (status.trim().toLowerCase()) {
      case 'open':
      case 'مفتوح':
      case 'مفتوح الآن':
        return 'open';
      case 'busy':
      case 'paused':
      case 'temporarily_closed':
      case 'مشغول':
      case 'متوقف مؤقتاً':
        return 'busy';
      default:
        return 'closed';
    }
  }

  bool get isOpen => normalizedStatus == 'open';
  bool get isBusy => normalizedStatus == 'busy';
  bool get isClosed => normalizedStatus == 'closed';
  String get statusLabel => isOpen
      ? 'مفتوح الآن'
      : isBusy
      ? 'متوقف مؤقتاً'
      : 'مغلق حالياً';

  String get effectiveBanner => imageUrl ?? bannerUrl ?? logoUrl ?? '';
  String get effectiveLogo => logoUrl ?? imageUrl ?? bannerUrl ?? '';

  factory StoreModel.fromMap(Map<String, dynamic> data) {
    String? text(dynamic value) =>
        value is String && value.trim().isNotEmpty ? value.trim() : null;
    double number(dynamic value, [double fallback = 0]) =>
        value is num ? value.toDouble() : fallback;
    int integer(dynamic value) => value is num ? value.toInt() : 0;

    return StoreModel(
      id: (data['id'] ?? '').toString(),
      name: text(data['name']) ?? '',
      nameEn: text(data['name_en'] ?? data['nameEn']) ?? '',
      type: text(data['type']) ?? '',
      category: text(data['category']) ?? 'عام',
      status: text(data['status'])?.toLowerCase() ?? 'closed',
      minOrder: number(data['min_order'] ?? data['minOrder']),
      deliveryFee: (data['delivery_fee'] ?? data['deliveryFee']) is num
          ? number(data['delivery_fee'] ?? data['deliveryFee'])
          : null,
      latitude: data['latitude'] is num && (data['latitude'] as num).isFinite
          ? (data['latitude'] as num).toDouble()
          : null,
      longitude: data['longitude'] is num && (data['longitude'] as num).isFinite
          ? (data['longitude'] as num).toDouble()
          : null,
      locationInDistrict:
          text(data['location_in_district'] ?? data['locationInDistrict']) ??
          '',
      deliveryTime: text(data['delivery_time'] ?? data['deliveryTime']) ?? '',
      imageUrl: text(
        data['image_url'] ??
            data['imageUrl'] ??
            data['image_key'] ??
            data['banner'],
      ),
      bannerUrl: text(
        data['banner_url'] ??
            data['bannerUrl'] ??
            data['banner_key'] ??
            data['banner'],
      ),
      logoUrl: text(
        data['logo_url'] ?? data['logoUrl'] ?? data['logo_key'] ?? data['logo'],
      ),
      rating: number(data['rating']),
      ratingCount: integer(data['rating_count'] ?? data['ratingCount']),
      updatedAt: DateTime.tryParse(
        (data['updated_at'] ?? data['updatedAt'] ?? '').toString(),
      ),
      archived: data['archived'] == true,
      catalogOnDemand:
          (data['catalog_on_demand'] ?? data['catalogOnDemand']) == true,
    );
  }
}
