import 'order_model.dart';

// The web tracker stops GPS heartbeats after five minutes without a new fix.
({double latitude, double longitude})? freshCourierPoint(
  Map tracking, {
  DateTime? now,
}) {
  if (tracking['active'] != true || tracking['coordinates'] is! Map) {
    return null;
  }
  final updated = DateTime.tryParse((tracking['updatedAt'] ?? '').toString());
  final current = now ?? DateTime.now();
  if (updated == null ||
      current.difference(updated) > const Duration(minutes: 5) ||
      updated.difference(current) > const Duration(minutes: 1)) {
    return null;
  }
  final coordinates = tracking['coordinates'] as Map;
  final lat = coordinates['latitude'];
  final lng = coordinates['longitude'];
  if (lat is! num ||
      lng is! num ||
      !lat.isFinite ||
      !lng.isFinite ||
      lat.abs() > 90 ||
      lng.abs() > 180 ||
      lat == 0 ||
      lng == 0) {
    return null;
  }
  return (latitude: lat.toDouble(), longitude: lng.toDouble());
}

extension CustomerOrderTracking on OrderModel {
  String get displayOrderNumber {
    final number = orderNumber.trim();
    return number.isEmpty ? id : number;
  }

  bool get isFullyPickedUp =>
      status == OrderStatus.ready &&
      (courierId?.isNotEmpty ?? false) &&
      storeIds.isNotEmpty &&
      storeIds.every(pickedUpStoreIds.contains);

  int get trackingStage => switch (status) {
    OrderStatus.received => 0,
    OrderStatus.preparing => 1,
    OrderStatus.ready => isFullyPickedUp ? 2 : 1,
    OrderStatus.withCourier => 2,
    OrderStatus.delivered => 3,
    OrderStatus.cancelled => -1,
  };

  bool get isTerminal =>
      status == OrderStatus.delivered || status == OrderStatus.cancelled;

  bool get showDeliveryOtp => trackingStage == 1 || trackingStage == 2;

  bool get isCashPayment => paymentMethod.toLowerCase() == 'cash';
  bool get isCardPayment =>
      const {'card', 'geidea'}.contains(paymentMethod.toLowerCase());
  bool get canResumeCardPayment =>
      isCardPayment &&
      !isTerminal &&
      !isPaymentConfirmed &&
      !const {
        'refunded',
        'refund_pending',
      }.contains(paymentStatus.toLowerCase());
  bool get isTransferPayment =>
      const {'instapay', 'vodafone_cash'}.contains(paymentMethod);
  bool get canContinueTransfer =>
      isTransferPayment &&
      !isTerminal &&
      !hasPaymentReceipt &&
      const {'pending', 'failed'}.contains(paymentStatus);
  bool get canChangePaymentMethod =>
      supportsPaymentChange &&
      const {
        'cash',
        'geidea',
        'instapay',
        'vodafone_cash',
      }.contains(paymentMethod) &&
      trackingStage >= 0 &&
      trackingStage < 2 &&
      !isPaymentConfirmed &&
      !(isTransferPayment && hasPaymentReceipt) &&
      const {'pending', 'failed', 'cash_on_delivery'}.contains(paymentStatus);
  bool get isPaymentConfirmed =>
      !const {
        'failed',
        'declined',
        'cancelled',
        'refunded',
        'refund_pending',
      }.contains(paymentStatus.toLowerCase()) &&
      (const {'paid', 'completed'}.contains(paymentStatus.toLowerCase()) ||
          (isCashPayment && courierChecklist?['collectedPayment'] == true));

  String get paymentMethodLabel => switch (paymentMethod.toLowerCase()) {
    'cash' => 'كاش عند الاستلام',
    'card' || 'geidea' => 'بطاقة بنكية (فيزا / ماستركارد / ميزة)',
    'instapay' => 'الدفع عبر إنستاباي',
    'vodafone_cash' || 'wallet' => 'المحفظة الإلكترونية (فودافون كاش)',
    _ => 'طريقة الدفع المسجلة بالطلب',
  };

  String get trackingTitle => switch (status) {
    OrderStatus.received => 'تم الاستلام',
    OrderStatus.preparing => 'قيد التجهيز',
    OrderStatus.ready =>
      isFullyPickedUp ? 'استلمه المندوب' : 'جاهز لاستلام المندوب',
    OrderStatus.withCourier => 'مع المندوب',
    OrderStatus.delivered => 'تم التوصيل',
    OrderStatus.cancelled => 'تم إلغاء هذا الطلب',
  };

  String get trackingDescription => switch (status) {
    OrderStatus.received => 'تم استلام وتأكيد طلبك بنجاح',
    OrderStatus.preparing => 'المتجر يجهز ويغلف أصناف طلبك الآن',
    OrderStatus.ready =>
      isFullyPickedUp
          ? 'استلم المندوب طلبك من المتجر وبانتظار الانطلاق.'
          : 'أنهى المتجر تجهيز طلبك',
    OrderStatus.withCourier => 'المندوب استلم الطلب وهو في الطريق إليك',
    OrderStatus.delivered => 'تم تسليم طلبك بنجاح',
    OrderStatus.cancelled =>
      'يمكنك التواصل مع الدعم الفني للاستفسار أو تقديم طلب جديد.',
  };

  String get deliveryAddress => [
    ministryName,
    if (building.isNotEmpty) 'المبنى: $building',
    if (floor.isNotEmpty && floor != 'غير محدد') 'الدور: $floor',
    if (officeNumber.isNotEmpty && officeNumber != 'غير محدد')
      'الشقة / المكتب: $officeNumber',
  ].where((part) => part.isNotEmpty).join('، ');
}
