import 'package:flutter/material.dart';
import '../core/constants/colors.dart';
import 'checkout_pricing.dart';

enum OrderStatus {
  received, // استلم الخادم الطلب
  preparing, // جاري التحضير في المطبخ
  ready, // الطلب جاهز للتسليم
  withCourier, // تم تكليف المندوب وهو في الطريق
  delivered, // تم التسليم للعميل
  cancelled; // ملغي

  static OrderStatus get pendingChef => OrderStatus.received;
  static OrderStatus get cooking => OrderStatus.preparing;
  static OrderStatus get readyForPickup => OrderStatus.ready;
  static OrderStatus get outForDelivery => OrderStatus.withCourier;
}

extension OrderStatusExtension on OrderStatus {
  String get rawValue {
    switch (this) {
      case OrderStatus.received:
        return 'received';
      case OrderStatus.preparing:
        return 'preparing';
      case OrderStatus.ready:
        return 'ready';
      case OrderStatus.withCourier:
        return 'with_courier';
      case OrderStatus.delivered:
        return 'delivered';
      case OrderStatus.cancelled:
        return 'cancelled';
    }
  }

  String get arabicLabel {
    switch (this) {
      case OrderStatus.received:
        return 'تم استلام الطلب';
      case OrderStatus.preparing:
        return 'جاري التحضير في المطبخ';
      case OrderStatus.ready:
        return 'جاهز لاستلام المندوب';
      case OrderStatus.withCourier:
        return 'المندوب في الطريق لمكتبك';
      case OrderStatus.delivered:
        return 'تم التسليم بنجاح';
      case OrderStatus.cancelled:
        return 'تم الإلغاء';
    }
  }

  Color get color {
    switch (this) {
      case OrderStatus.received:
        return AppColors.statusPending;
      case OrderStatus.preparing:
        return AppColors.statusCooking;
      case OrderStatus.ready:
        return AppColors.statusReady;
      case OrderStatus.withCourier:
        return AppColors.statusOnTheWay;
      case OrderStatus.delivered:
        return AppColors.statusDelivered;
      case OrderStatus.cancelled:
        return AppColors.statusCancelled;
    }
  }

  IconData get icon {
    switch (this) {
      case OrderStatus.received:
        return Icons.receipt_long_outlined;
      case OrderStatus.preparing:
        return Icons.restaurant;
      case OrderStatus.ready:
        return Icons.shopping_bag_outlined;
      case OrderStatus.withCourier:
        return Icons.two_wheeler;
      case OrderStatus.delivered:
        return Icons.check_circle_outline;
      case OrderStatus.cancelled:
        return Icons.cancel_outlined;
    }
  }

  static OrderStatus fromString(String? raw) {
    switch (raw?.trim().toLowerCase()) {
      case 'preparing':
      case 'cooking':
        return OrderStatus.preparing;
      case 'ready':
      case 'readyforpickup':
      case 'ready_for_pickup':
      case 'assigned':
        return OrderStatus.ready;
      case 'with_courier':
      case 'outfordelivery':
      case 'picked_up':
      case 'on_the_way':
      case 'delivering':
        return OrderStatus.withCourier;
      case 'delivered':
      case 'completed':
        return OrderStatus.delivered;
      case 'cancelled':
        return OrderStatus.cancelled;
      case 'received':
      case 'pendingchef':
      default:
        return OrderStatus.received;
    }
  }
}

class OrderItem {
  final String id;
  final String productId;
  final String storeId;
  final String name;
  final double price;
  final int quantity;
  final double extraPrice;
  final Map<String, String> selectedOptions;
  final String? notes;
  final String? imageUrl;

  const OrderItem({
    required this.id,
    required this.productId,
    this.storeId = '',
    required this.name,
    required this.price,
    required this.quantity,
    this.extraPrice = 0.0,
    this.selectedOptions = const {},
    this.notes,
    this.imageUrl,
  });

  factory OrderItem.fromMap(Map<String, dynamic> map) {
    final prod = map['product'] as Map<String, dynamic>?;
    return OrderItem(
      id: map['id'] as String? ?? '',
      productId: prod?['id'] as String? ?? (map['id'] as String? ?? ''),
      storeId: prod?['storeId'] as String? ?? '',
      name: prod?['name'] as String? ?? (map['name'] as String? ?? ''),
      price:
          (prod?['price'] as num?)?.toDouble() ??
          ((map['price'] as num?)?.toDouble() ?? 0.0),
      quantity: (map['quantity'] as num?)?.toInt() ?? 1,
      extraPrice: (map['extraPrice'] as num?)?.toDouble() ?? 0.0,
      selectedOptions:
          (map['selectedOptions'] as Map?)?.map(
            (k, v) => MapEntry(k.toString(), v.toString()),
          ) ??
          {},
      notes: map['notes'] as String?,
      imageUrl:
          ((prod?['imageUrl'] ??
                      prod?['image_url'] ??
                      map['imageUrl'] ??
                      map['image_url'])
                  as String?)
              ?.trim(),
    );
  }
}

class OrderModel {
  final String id;
  final String orderNumber;
  final String profileId;
  final String customerName;
  final String customerPhone;
  final String ministryName;
  final String building;
  final String floor;
  final String officeNumber;
  final List<OrderItem> items;
  final List<String> storeIds;
  final List<String> pickedUpStoreIds;
  final Map<String, String> kitchenStatus;
  final String restaurantName;
  final String? storeLogoUrl;
  final int? customerRating;
  final String itemsSummary;
  final double subtotal;
  final double deliveryFee;
  final double discount;
  final double tip;
  final double? serviceFee;
  final double additionalTax;
  final double includedTax;
  final double total;
  final String paymentMethod;
  final String paymentStatus;
  final bool supportsPaymentChange;
  final bool hasPaymentReceipt;
  final OrderStatus status;
  final String? courierId;
  final String? courierName;
  final String? courierPhone;
  final String? courierAvatarUrl;
  final Map<String, dynamic>? courierChecklist;
  final String? otpCode; // يتم جلبه حصرياً عبر /api/order-delivery للعميل
  final DateTime createdAt;
  final DateTime? readyAt;
  final DateTime? deliveredAt;
  final String estimatedDelivery;
  final double? customerLat;
  final double? customerLng;
  final double? storeLat;
  final double? storeLng;
  final double? courierLat;
  final double? courierLng;

  const OrderModel({
    required this.id,
    required this.orderNumber,
    required this.profileId,
    required this.customerName,
    required this.customerPhone,
    required this.ministryName,
    this.building = '',
    required this.floor,
    required this.officeNumber,
    required this.items,
    required this.storeIds,
    this.pickedUpStoreIds = const [],
    required this.kitchenStatus,
    required this.restaurantName,
    this.storeLogoUrl,
    this.customerRating,
    required this.itemsSummary,
    required this.subtotal,
    required this.deliveryFee,
    required this.discount,
    this.tip = 0.0,
    this.serviceFee,
    this.additionalTax = 0,
    this.includedTax = 0,
    required this.total,
    this.paymentMethod = 'cash',
    this.paymentStatus = 'cash_on_delivery',
    this.supportsPaymentChange = false,
    this.hasPaymentReceipt = false,
    required this.status,
    this.courierId,
    this.courierName,
    this.courierPhone,
    this.courierAvatarUrl,
    this.courierChecklist,
    this.otpCode,
    required this.createdAt,
    this.readyAt,
    this.deliveredAt,
    this.estimatedDelivery = '',
    this.customerLat,
    this.customerLng,
    this.storeLat,
    this.storeLng,
    this.courierLat,
    this.courierLng,
  });

  String get buildingNumber => building;
  CheckoutPricing get pricing => CheckoutPricing(
    subtotal: subtotal,
    deliveryFee: deliveryFee,
    discount: discount,
    tip: tip,
    recordedServiceFee: serviceFee,
    additionalTax: additionalTax,
    includedTax: includedTax,
    total: total,
  );
  String get floorNumber => floor;
  String get roomNumber => officeNumber;

  bool get hasLiveCourierLocation =>
      courierLat != null &&
      courierLng != null &&
      courierLat != 0 &&
      courierLng != 0;
  bool get hasCustomerLocation =>
      customerLat != null &&
      customerLng != null &&
      customerLat != 0 &&
      customerLng != 0;
  bool get hasStoreLocation =>
      storeLat != null && storeLng != null && storeLat != 0 && storeLng != 0;

  factory OrderModel.fromMap(Map<String, dynamic> data) {
    DateTime parseDate(dynamic value) =>
        DateTime.tryParse((value ?? '').toString()) ??
        DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);
    DateTime? parseDateNullable(dynamic value) =>
        DateTime.tryParse((value ?? '').toString());
    final number = CheckoutPricing.number;
    final rawRating =
        number(data['customerRating'] ?? data['customer_rating']) ??
        double.tryParse(
          RegExp(
                r'\[RATING:([1-5])\]',
              ).firstMatch((data['notes'] ?? '').toString())?.group(1) ??
              '',
        );
    final rawItems = data['items'];
    final rawStores = data['storeIds'] ?? data['store_ids'];
    final rawPickups = data['pickedUpStoreIds'] ?? data['picked_up_store_ids'];
    final coords = data['coordinates'] is Map
        ? Map<String, dynamic>.from(data['coordinates'] as Map)
        : const <String, dynamic>{};
    final items = rawItems is List
        ? rawItems
              .whereType<Map>()
              .map((item) => OrderItem.fromMap(Map<String, dynamic>.from(item)))
              .toList()
        : <OrderItem>[];
    final stores = rawStores is List
        ? rawStores.map((value) => value.toString()).toList()
        : <String>[];

    return OrderModel(
      id: (data['id'] ?? '').toString(),
      orderNumber:
          (data['orderNumber'] ?? data['order_number'] ?? data['id'] ?? '')
              .toString(),
      profileId: (data['profileId'] ?? data['customer_id'] ?? '').toString(),
      customerName: (data['profileName'] ?? data['customer_name'] ?? '')
          .toString(),
      customerPhone: (data['phone'] ?? data['customer_phone'] ?? '').toString(),
      ministryName:
          ((data['ministry'] is String &&
                          (data['ministry'] as String).trim().isNotEmpty
                      ? data['ministry']
                      : null) ??
                  data['deliveryAddress'] ??
                  data['delivery_address'] ??
                  data['delivery_ministry'] ??
                  '')
              .toString(),
      building: (data['buildingNumber'] ?? data['delivery_building'] ?? '')
          .toString(),
      floor: (data['floorNumber'] ?? data['delivery_floor'] ?? '').toString(),
      officeNumber: (data['roomNumber'] ?? data['delivery_room'] ?? '')
          .toString(),
      items: items,
      storeIds: stores,
      pickedUpStoreIds: rawPickups is List
          ? rawPickups.whereType<String>().toList()
          : const [],
      kitchenStatus: const {},
      restaurantName: (data['restaurantName'] ?? data['storeName'] ?? '')
          .toString(),
      storeLogoUrl: (data['storeLogoUrl'] ?? data['store_logo_url']) as String?,
      customerRating:
          rawRating != null &&
              rawRating >= 1 &&
              rawRating <= 5 &&
              rawRating == rawRating.roundToDouble()
          ? rawRating.toInt()
          : null,
      itemsSummary: (data['itemsSummary'] ?? '').toString(),
      subtotal: number(data['subtotal']) ?? 0,
      deliveryFee: number(data['deliveryFee'] ?? data['delivery_fee']) ?? 0,
      discount: number(data['discount']) ?? 0,
      tip: number(data['tip']) ?? 0,
      serviceFee: number(data['serviceFee'] ?? data['service_fee']),
      additionalTax:
          number(data['additionalTax'] ?? data['additional_tax']) ?? 0,
      includedTax: number(data['includedTax'] ?? data['included_tax']) ?? 0,
      total: number(data['total'] ?? data['total_amount']) ?? 0,
      paymentMethod: (data['paymentMethod'] ?? data['payment_method'] ?? 'cash')
          .toString(),
      paymentStatus:
          (data['paymentStatus'] ?? data['payment_status'] ?? 'pending')
              .toString(),
      supportsPaymentChange:
          (data['client_request_id'] as String?)?.startsWith('api-ord-') ??
          false,
      hasPaymentReceipt:
          data['has_payment_receipt'] == true ||
          data['hasPaymentReceipt'] == true ||
          ((data['receipt_url'] as String?)?.trim().isNotEmpty ?? false),
      status: OrderStatusExtension.fromString(
        (data['orderStatus'] ?? data['status'])?.toString(),
      ),
      courierId:
          data['courierId']?.toString() ?? data['courier_id']?.toString(),
      courierName:
          data['courierName']?.toString() ?? data['courier_name']?.toString(),
      courierPhone:
          data['courierPhone']?.toString() ?? data['courier_phone']?.toString(),
      courierAvatarUrl: data['courierAvatarUrl']?.toString(),
      courierChecklist:
          (data['courierChecklist'] ?? data['courier_checklist']) is Map
          ? Map<String, dynamic>.from(
              (data['courierChecklist'] ?? data['courier_checklist']) as Map,
            )
          : null,
      otpCode: data['otpCode']?.toString(),
      createdAt: parseDate(data['createdAt'] ?? data['created_at']),
      readyAt: parseDateNullable(data['readyAt'] ?? data['ready_at']),
      deliveredAt: parseDateNullable(
        data['deliveredAt'] ?? data['delivered_at'],
      ),
      estimatedDelivery: (data['estimatedDelivery'] ?? '').toString(),
      customerLat: number(
        coords['latitude'] ?? coords['lat'] ?? data['delivery_lat'],
      ),
      customerLng: number(
        coords['longitude'] ?? coords['lng'] ?? data['delivery_lng'],
      ),
      storeLat: number(
        data['storeLat'] ??
            (data['storeCoordinates'] is Map
                ? (data['storeCoordinates'] as Map)['latitude']
                : null),
      ),
      storeLng: number(
        data['storeLng'] ??
            (data['storeCoordinates'] is Map
                ? (data['storeCoordinates'] as Map)['longitude']
                : null),
      ),
      courierLat: number(data['courierLat']),
      courierLng: number(data['courierLng']),
    );
  }

  OrderModel copyWith({
    int? customerRating,
    OrderStatus? status,
    String? paymentMethod,
    String? paymentStatus,
    bool? hasPaymentReceipt,
    String? otpCode,
    String? courierName,
    String? courierPhone,
    String? courierAvatarUrl,
    Map<String, String>? kitchenStatus,
    double? customerLat,
    double? customerLng,
    double? storeLat,
    double? storeLng,
    double? courierLat,
    double? courierLng,
  }) {
    return OrderModel(
      id: id,
      orderNumber: orderNumber,
      profileId: profileId,
      customerName: customerName,
      customerPhone: customerPhone,
      ministryName: ministryName,
      building: building,
      floor: floor,
      officeNumber: officeNumber,
      items: items,
      storeIds: storeIds,
      pickedUpStoreIds: pickedUpStoreIds,
      kitchenStatus: kitchenStatus ?? this.kitchenStatus,
      restaurantName: restaurantName,
      storeLogoUrl: storeLogoUrl,
      customerRating: customerRating ?? this.customerRating,
      itemsSummary: itemsSummary,
      subtotal: subtotal,
      deliveryFee: deliveryFee,
      discount: discount,
      tip: tip,
      serviceFee: serviceFee,
      additionalTax: additionalTax,
      includedTax: includedTax,
      total: total,
      paymentMethod: paymentMethod ?? this.paymentMethod,
      paymentStatus: paymentStatus ?? this.paymentStatus,
      supportsPaymentChange: supportsPaymentChange,
      hasPaymentReceipt: hasPaymentReceipt ?? this.hasPaymentReceipt,
      status: status ?? this.status,
      courierId: courierId,
      courierName: courierName ?? this.courierName,
      courierPhone: courierPhone ?? this.courierPhone,
      courierAvatarUrl: courierAvatarUrl ?? this.courierAvatarUrl,
      courierChecklist: courierChecklist,
      otpCode: otpCode ?? this.otpCode,
      createdAt: createdAt,
      readyAt: readyAt,
      deliveredAt: deliveredAt,
      estimatedDelivery: estimatedDelivery,
      customerLat: customerLat ?? this.customerLat,
      customerLng: customerLng ?? this.customerLng,
      storeLat: storeLat ?? this.storeLat,
      storeLng: storeLng ?? this.storeLng,
      courierLat: courierLat ?? this.courierLat,
      courierLng: courierLng ?? this.courierLng,
    );
  }
}
