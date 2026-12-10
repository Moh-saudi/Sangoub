import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart' show DateFormat;
import '../core/constants/colors.dart';
import '../models/order_model.dart';
import '../models/order_tracking_state.dart';
import 'app_image.dart';
import 'checkout_totals.dart';
import 'compact_search_field.dart';
import 'customer_skeleton.dart';

class CustomerOrdersView extends StatefulWidget {
  const CustomerOrdersView({
    super.key,
    required this.orders,
    required this.onRefresh,
    required this.onHome,
    this.onBack,
    required this.onSupport,
    required this.onOpenOrder,
    required this.onRateOrder,
    this.isLoading = false,
    this.isGuest = false,
    this.errorMessage,
    this.savingRatings = const {},
    this.storeLogo,
    this.itemImage,
    this.onLogin,
  });

  final List<OrderModel> orders;
  final Future<void> Function() onRefresh;
  final VoidCallback onHome;
  final VoidCallback? onBack;
  final VoidCallback onSupport;
  final ValueChanged<OrderModel> onOpenOrder;
  final void Function(OrderModel, int) onRateOrder;
  final bool isLoading;
  final bool isGuest;
  final String? errorMessage;
  final Set<String> savingRatings;
  final String? Function(OrderModel)? storeLogo;
  final String? Function(OrderItem, OrderModel)? itemImage;
  final VoidCallback? onLogin;

  @override
  State<CustomerOrdersView> createState() => _CustomerOrdersViewState();
}

TextStyle _ordersText(
  double size, {
  Color? color,
  FontWeight weight = FontWeight.w600,
}) => GoogleFonts.cairo(
  fontSize: size,
  color: color ?? AppColors.navy,
  fontWeight: weight,
);
const _ordersEdge = Color(0xFFE2E8F0);
const _ordersGreen = Color(0xFF059669);
final _orderDateFormat = DateFormat('d MMM، h:mm a', 'ar_EG');

class _CustomerOrdersViewState extends State<CustomerOrdersView> {
  static final _arabicDigits = RegExp('[٠-٩۰-۹]');
  static final _numberPrefix = RegExp(r'^#\s*');
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  String _searchText(String value) =>
      value.trim().toLowerCase().replaceAllMapped(_arabicDigits, (match) {
        final digit = match[0]!.codeUnitAt(0);
        return (digit - (digit >= 0x06F0 ? 0x06F0 : 0x0660)).toString();
      });

  bool _matches(OrderModel order, String query) =>
      query.isEmpty ||
      _searchText(order.displayOrderNumber).contains(query) ||
      _searchText(order.deliveryAddress).contains(query) ||
      order.items.any((item) => _searchText(item.name).contains(query));

  Widget _header() => Padding(
    padding: const EdgeInsets.fromLTRB(8, 4, 12, 4),
    child: Row(
      children: [
        IconButton(
          tooltip: 'رجوع',
          onPressed: widget.onBack ?? widget.onHome,
          icon: const Icon(
            Icons.chevron_right_rounded,
            size: 20,
            textDirection: TextDirection.ltr,
          ),
        ),
        Expanded(
          child: Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 6,
            children: [
              Text(
                'طلباتك السابقة',
                style: _ordersText(14, weight: FontWeight.w900),
              ),
              if (widget.orders.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primaryContainer,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    '${widget.orders.length}',
                    style: _ordersText(10, color: AppColors.primary),
                  ),
                ),
            ],
          ),
        ),
        IconButton(
          tooltip: 'الدعم الفني',
          onPressed: widget.onSupport,
          style: IconButton.styleFrom(
            foregroundColor: _ordersGreen,
            backgroundColor: const Color(0xFFE8F8EE),
            side: const BorderSide(color: Color(0xFFBBF7D0)),
            minimumSize: const Size.square(48),
            tapTargetSize: MaterialTapTargetSize.padded,
          ),
          icon: const Icon(Icons.support_agent_rounded, size: 22),
        ),
      ],
    ),
  );

  Widget _empty(bool searchEmpty) {
    if (widget.isLoading && widget.orders.isEmpty) {
      return const CustomerSkeleton(
        layout: CustomerSkeletonLayout.orders,
        label: 'جارٍ تحميل قائمة طلباتك…',
      );
    }
    final failed = widget.errorMessage != null && widget.orders.isEmpty;
    return SingleChildScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(12),
      child: Container(
        key: const ValueKey('orders-empty-state'),
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border.all(color: _ordersEdge),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          children: [
            CircleAvatar(
              radius: 26,
              backgroundColor: AppColors.primaryContainer,
              child: Icon(
                failed ? Icons.cloud_off_outlined : Icons.shopping_bag_outlined,
                size: 24,
                color: AppColors.primary,
              ),
            ),
            const SizedBox(height: 12),
            Text(
              failed
                  ? 'تعذر تحميل قائمة طلباتك'
                  : searchEmpty
                  ? 'لا توجد طلبات تطابق بحثك'
                  : 'لا توجد طلبات سابقة مسجلة حالياً',
              textAlign: TextAlign.center,
              style: _ordersText(14, weight: FontWeight.w900),
            ),
            const SizedBox(height: 6),
            Text(
              failed
                  ? 'تحقق من الاتصال ثم أعد المحاولة.'
                  : searchEmpty
                  ? 'جرّب رقم الطلب أو اسم صنف أو عنوان توصيل آخر.'
                  : widget.isGuest
                  ? 'سجّل الدخول لعرض طلباتك ومتابعتها.'
                  : 'عند إتمام طلباتك من متاجر سنجوب في العاصمة الإدارية ستظهر تفاصيلها وتتبعها المباشر هنا.',
              textAlign: TextAlign.center,
              style: _ordersText(11, color: AppColors.textMuted),
            ),
            const SizedBox(height: 12),
            if (failed)
              OutlinedButton.icon(
                onPressed: widget.onRefresh,
                icon: const Icon(Icons.refresh_rounded, size: 17),
                label: const Text('إعادة المحاولة'),
              )
            else if (searchEmpty)
              TextButton(
                onPressed: () {
                  _search.clear();
                  setState(() {});
                },
                child: const Text('مسح البحث'),
              )
            else ...[
              FilledButton(
                onPressed: widget.onHome,
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                child: Text(
                  'تصفح المتاجر والبدء بالطلب',
                  style: _ordersText(
                    11,
                    color: Colors.white,
                    weight: FontWeight.w800,
                  ),
                ),
              ),
              if (widget.isGuest && widget.onLogin != null)
                TextButton(
                  onPressed: widget.onLogin,
                  child: const Text('تسجيل الدخول لعرض طلباتي'),
                ),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final query = _searchText(_search.text).replaceFirst(_numberPrefix, '');
    final visible = <OrderModel>[];
    final terminal = <OrderModel>[];
    for (final order in widget.orders) {
      if (!_matches(order, query)) continue;
      (order.isTerminal ? terminal : visible).add(order);
    }
    visible.addAll(terminal);
    final indexById = <String, int>{
      for (final (index, order) in visible.indexed) order.id: index,
    };
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 896),
        child: Column(
          children: [
            _header(),
            const Divider(height: 1, color: _ordersEdge),
            if (widget.orders.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
                child: CompactSearchField(
                  controller: _search,
                  hintText: 'ابحث برقم الطلب، اسم الصنف، أو العنوان…',
                  onChanged: (_) => setState(() {}),
                ),
              ),
            if (widget.orders.isNotEmpty && widget.isLoading)
              const LinearProgressIndicator(minHeight: 2),
            if (widget.orders.isNotEmpty && widget.errorMessage != null)
              Container(
                margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                padding: const EdgeInsetsDirectional.only(start: 10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'تعذر تحديث الطلبات. نعرض آخر بيانات متاحة.',
                        style: _ordersText(10, color: const Color(0xFFB45309)),
                      ),
                    ),
                    IconButton(
                      tooltip: 'إعادة تحديث الطلبات',
                      onPressed: widget.isLoading ? null : widget.onRefresh,
                      icon: const Icon(Icons.refresh_rounded, size: 18),
                    ),
                  ],
                ),
              ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: widget.onRefresh,
                child: visible.isEmpty
                    ? _empty(
                        widget.orders.isNotEmpty &&
                            _search.text.trim().isNotEmpty,
                      )
                    : ListView.separated(
                        physics: const AlwaysScrollableScrollPhysics(),
                        keyboardDismissBehavior:
                            ScrollViewKeyboardDismissBehavior.onDrag,
                        padding: const EdgeInsets.all(12),
                        itemCount: visible.length,
                        findItemIndexCallback: (key) => key is ValueKey<String>
                            ? indexById[key.value]
                            : null,
                        separatorBuilder: (_, _) => const SizedBox(height: 10),
                        itemBuilder: (_, index) {
                          final order = visible[index];
                          return _CustomerOrderCard(
                            key: ValueKey(order.id),
                            order: order,
                            storeLogo: widget.storeLogo?.call(order),
                            itemImage: (item) =>
                                widget.itemImage?.call(item, order),
                            savingRating: widget.savingRatings.contains(
                              order.id,
                            ),
                            onOpen: () => widget.onOpenOrder(order),
                            onRate: (rating) =>
                                widget.onRateOrder(order, rating),
                          );
                        },
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CustomerOrderCard extends StatelessWidget {
  const _CustomerOrderCard({
    super.key,
    required this.order,
    required this.onOpen,
    required this.onRate,
    required this.savingRating,
    this.storeLogo,
    this.itemImage,
  });
  final OrderModel order;
  final VoidCallback onOpen;
  final ValueChanged<int> onRate;
  final bool savingRating;
  final String? storeLogo;
  final String? Function(OrderItem)? itemImage;

  String get _status => switch (order.status) {
    OrderStatus.received => 'قيد المعالجة',
    OrderStatus.preparing => 'جاري التجهيز',
    OrderStatus.ready =>
      order.isFullyPickedUp ? 'استلمه المندوب' : 'جاهز لاستلام المندوب',
    OrderStatus.withCourier => 'في الطريق للتسليم',
    OrderStatus.delivered => 'تم التسليم بنجاح',
    OrderStatus.cancelled => 'ملغي',
  };

  String get _method => switch (order.paymentMethod.toLowerCase()) {
    'geidea' || 'card' || 'visa' || 'meeza' => 'بطاقة بنكية',
    'cash' => 'نقدًا عند الاستلام',
    'instapay' => 'إنستاباي',
    'vodafone_cash' || 'wallet' => 'فودافون كاش',
    _ => 'دفع إلكتروني',
  };

  Widget _chip(String text, Color color) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    decoration: BoxDecoration(
      color: color.withValues(alpha: .07),
      border: Border.all(color: color.withValues(alpha: .25)),
      borderRadius: BorderRadius.circular(6),
    ),
    child: Text(
      text,
      style: _ordersText(9.5, color: color, weight: FontWeight.w800),
    ),
  );

  Widget _paymentBadge() => _chip(
    '$_method${order.isPaymentConfirmed ? ' (مدفوع)' : ''}',
    order.isPaymentConfirmed ? _ordersGreen : AppColors.textSecondary,
  );

  Widget _completedSummary(String? logo, String number, Widget date) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Row(
        children: [
          AppImage(
            urlOrPath: logo,
            width: 32,
            height: 32,
            fallbackIcon: Icons.storefront_outlined,
            borderRadius: BorderRadius.circular(10),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '#$number',
                  textDirection: TextDirection.ltr,
                  textAlign: TextAlign.right,
                  style: _ordersText(11, weight: FontWeight.w900),
                ),
                if (order.restaurantName.isNotEmpty)
                  Text(
                    order.restaurantName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: _ordersText(10, color: AppColors.textSecondary),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 104),
            child: Text(
              formatCheckoutMoney(order.total),
              style: _ordersText(12, weight: FontWeight.w900),
            ),
          ),
          const Icon(
            Icons.chevron_left_rounded,
            size: 20,
            color: AppColors.textSecondary,
          ),
        ],
      ),
      const SizedBox(height: 7),
      Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 6,
        runSpacing: 4,
        children: [_chip(_status, _ordersGreen), _paymentBadge(), date],
      ),
      const SizedBox(height: 8),
      _ratingStrip(),
    ],
  );

  Widget _ratingStrip() {
    final rating = order.customerRating;
    return Material(
      color: AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(11),
        side: const BorderSide(color: AppColors.border),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 4,
          children: [
            Semantics(
              liveRegion: true,
              child: Text(
                savingRating
                    ? 'جارٍ حفظ التقييم…'
                    : rating != null
                    ? 'تقييمك $rating/5'
                    : 'قيّم طلبك',
                style: _ordersText(11, weight: FontWeight.w800),
              ),
            ),
            Wrap(
              children: [
                for (var star = 1; star <= 5; star++)
                  IconButton(
                    tooltip: 'تقييم $star نجوم من 5',
                    onPressed: savingRating ? null : () => onRate(star),
                    style: IconButton.styleFrom(
                      minimumSize: const Size.square(44),
                      padding: EdgeInsets.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    icon: Icon(
                      Icons.star_rounded,
                      size: 21,
                      color: star <= (rating ?? 0)
                          ? AppColors.accentGold
                          : AppColors.textMuted,
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final delivered = order.status == OrderStatus.delivered;
    final number = order.displayOrderNumber;
    final logo = order.storeLogoUrl?.trim().isNotEmpty == true
        ? order.storeLogoUrl
        : storeLogo;
    final date = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Icon(
          Icons.schedule_outlined,
          size: 11,
          color: AppColors.textMuted,
        ),
        const SizedBox(width: 3),
        Flexible(
          child: Text(
            order.createdAt.millisecondsSinceEpoch == 0
                ? 'تاريخ غير متاح'
                : _orderDateFormat.format(order.createdAt.toLocal()),
            style: _ordersText(10, color: AppColors.textMuted),
          ),
        ),
      ],
    );
    return Material(
      color: delivered
          ? Color.alphaBlend(_ordersGreen.withValues(alpha: .055), Colors.white)
          : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: delivered ? _ordersGreen.withValues(alpha: .24) : _ordersEdge,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Semantics(
        button: true,
        hint: delivered ? 'فتح الفاتورة' : 'فتح متابعة الطلب',
        child: InkWell(
          onTap: onOpen,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: delivered
                ? _completedSummary(logo, number, date)
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      LayoutBuilder(
                        builder: (_, constraints) {
                          final stackDate =
                              constraints.maxWidth < 290 ||
                              MediaQuery.textScalerOf(context).scale(10) > 13;
                          return Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  AppImage(
                                    urlOrPath: logo,
                                    width: 32,
                                    height: 32,
                                    fallbackIcon: Icons.storefront_outlined,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Wrap(
                                          spacing: 5,
                                          runSpacing: 3,
                                          crossAxisAlignment:
                                              WrapCrossAlignment.center,
                                          children: [
                                            Text(
                                              '#$number',
                                              textDirection: TextDirection.ltr,
                                              style: _ordersText(
                                                12,
                                                weight: FontWeight.w900,
                                              ),
                                            ),
                                            _chip(_status, order.status.color),
                                          ],
                                        ),
                                        if (order.restaurantName.isNotEmpty)
                                          Text(
                                            order.restaurantName,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: _ordersText(
                                              10,
                                              color: AppColors.textSecondary,
                                              weight: FontWeight.w800,
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                  if (!stackDate) ...[
                                    const SizedBox(width: 8),
                                    Flexible(child: date),
                                  ],
                                ],
                              ),
                              if (stackDate)
                                Padding(
                                  padding: const EdgeInsets.only(top: 5),
                                  child: Align(
                                    alignment: AlignmentDirectional.centerEnd,
                                    child: date,
                                  ),
                                ),
                            ],
                          );
                        },
                      ),
                      const Divider(height: 18, color: _ordersEdge),
                      if (order.items.isEmpty)
                        Text(
                          'لا توجد أصناف مسجلة بالفاتورة',
                          style: _ordersText(11, color: AppColors.textMuted),
                        ),
                      for (final item in order.items)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Row(
                            children: [
                              AppImage(
                                urlOrPath:
                                    item.imageUrl?.trim().isNotEmpty == true
                                    ? item.imageUrl
                                    : itemImage?.call(item),
                                width: 28,
                                height: 28,
                                borderRadius: BorderRadius.circular(8),
                                fallbackIcon: Icons.inventory_2_outlined,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                flex: 2,
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      '${item.quantity}× ${item.name}',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: _ordersText(
                                        11,
                                        weight: FontWeight.w700,
                                      ),
                                    ),
                                    if (item.selectedOptions.isNotEmpty)
                                      Text(
                                        item.selectedOptions.entries
                                            .map(
                                              (option) =>
                                                  '${option.key}: ${option.value}',
                                            )
                                            .join('، '),
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: _ordersText(
                                          9,
                                          color: AppColors.textMuted,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 8),
                              Flexible(
                                child: Text(
                                  formatCheckoutMoney(
                                    (item.price + item.extraPrice) *
                                        item.quantity,
                                  ),
                                  textAlign: TextAlign.end,
                                  style: _ordersText(11),
                                ),
                              ),
                            ],
                          ),
                        ),
                      if (order.deliveryAddress.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.location_on_outlined,
                                size: 12,
                                color: AppColors.primary,
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                child: Text(
                                  order.deliveryAddress,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: _ordersText(
                                    10.5,
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      const Divider(height: 18, color: _ordersEdge),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.center,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'إجمالي الطلب',
                                  style: _ordersText(
                                    9,
                                    color: AppColors.textMuted,
                                  ),
                                ),
                                Text(
                                  formatCheckoutMoney(order.total),
                                  style: _ordersText(
                                    13,
                                    weight: FontWeight.w900,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                _paymentBadge(),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          const Icon(
                            Icons.chevron_left_rounded,
                            size: 21,
                            color: AppColors.textMuted,
                          ),
                        ],
                      ),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}
