import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import '../core/services/api_service.dart';
import '../models/order_model.dart';
import '../models/order_tracking_state.dart';
import '../design/design.dart';
import 'app_image.dart';
import 'checkout_payment_methods.dart';
import 'checkout_totals.dart';
import 'courier_photo.dart';
import 'order_invoice_card.dart';
import 'storefront_icon.dart';
import 'customer_skeleton.dart';

class _OrderPaymentActions extends StatefulWidget {
  const _OrderPaymentActions({
    super.key,
    required this.currentMethod,
    required this.changingPayment,
    required this.resumingPayment,
    this.onChange,
    this.loadTransferInfo,
    this.onResume,
    this.onTransfer,
  });

  final String currentMethod;
  final bool changingPayment;
  final bool resumingPayment;
  final Future<void> Function(String)? onChange;
  final Future<StoreTransferInfo?> Function()? loadTransferInfo;
  final VoidCallback? onResume;
  final VoidCallback? onTransfer;

  @override
  State<_OrderPaymentActions> createState() => _OrderPaymentActionsState();
}

class _OrderPaymentActionsState extends State<_OrderPaymentActions> {
  String? _selection;
  String? _error;
  StoreTransferInfo? _transferInfo;

  Future<void> _openMethods() async {
    setState(() {
      _selection = widget.currentMethod;
      _error = null;
    });
    final info =
        await (widget.loadTransferInfo ?? ApiService().storeTransferInfo)();
    if (mounted) setState(() => _transferInfo = info);
  }

  Future<void> _confirm(String method) async {
    final change = widget.onChange;
    if (change == null) return;
    setState(() => _error = null);
    try {
      await change(method);
    } catch (error) {
      if (!mounted) return;
      final message = error is ApiRequestException
          ? error.message
          : 'تعذر تغيير طريقة الدفع. حاول مرة أخرى.';
      setState(() {
        _error = message.startsWith('جلسة البطاقة')
            ? 'جارٍ التحقق من نتيجة الدفع السابق. حاول مجددًا بعد قليل.'
            : message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = widget.changingPayment || widget.resumingPayment;
    final selected = _selection;
    if (selected == null || widget.onChange == null) {
      return Wrap(
        spacing: 6,
        children: [
          if (widget.onResume != null)
            OutlinedButton.icon(
              onPressed: busy ? null : widget.onResume,
              icon: const Icon(Icons.lock_outline, size: 16),
              label: Text(
                widget.resumingPayment
                    ? 'جارٍ فتح صفحة الدفع...'
                    : 'تأكيد الدفع بالبطاقة',
              ),
            ),
          if (widget.onTransfer != null)
            FilledButton.icon(
              onPressed: busy ? null : widget.onTransfer,
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.navy,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              icon: const Icon(Icons.payments_outlined, size: 16),
              label: const Text('تأكيد الدفع'),
            ),
          if (widget.onChange != null)
            TextButton(
              onPressed: busy ? null : _openMethods,
              child: const Text('تغيير طريقة الدفع'),
            ),
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CheckoutPaymentMethods(
          selectedMethod: selected,
          transferInfo: _transferInfo,
          onChanged: busy
              ? null
              : (method) => setState(() {
                  _selection = method;
                  _error = null;
                }),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Semantics(
              liveRegion: true,
              child: Text(
                _error!,
                style: GoogleFonts.cairo(
                  fontSize: 11,
                  color: OrderTrackingDetails._amber,
                ),
              ),
            ),
          ),
        const SizedBox(height: 4),
        Wrap(
          alignment: WrapAlignment.end,
          spacing: 6,
          children: [
            TextButton(
              onPressed: busy
                  ? null
                  : () => setState(() {
                      _selection = null;
                      _error = null;
                    }),
              child: const Text('رجوع'),
            ),
            FilledButton(
              onPressed: busy || selected == widget.currentMethod
                  ? null
                  : () => _confirm(selected),
              child: Text(
                widget.changingPayment ? 'جارٍ التحقق…' : 'تأكيد طريقة الدفع',
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class OrderTrackingDetails extends StatelessWidget {
  const OrderTrackingDetails({
    super.key,
    required this.order,
    required this.onClose,
    required this.onRefresh,
    required this.onSupport,
    required this.onSupportCall,
    this.storeLogo,
    this.otp,
    this.loadingOtp = false,
    this.refreshError = false,
    this.refreshing = false,
    this.onRetryOtp,
    this.onCourierCall,
    this.onCourierWhatsapp,
    this.mapBuilder,
    this.onResumePayment,
    this.resumingPayment = false,
    this.onContinueTransfer,
    this.onChangePayment,
    this.loadTransferInfo,
    this.changingPayment = false,
  });

  final OrderModel order;
  final VoidCallback onClose;
  final VoidCallback onRefresh;
  final VoidCallback onSupport;
  final VoidCallback onSupportCall;
  final String? storeLogo;
  final String? otp;
  final bool loadingOtp;
  final bool refreshError;
  final bool refreshing;
  final VoidCallback? onRetryOtp;
  final VoidCallback? onCourierCall;
  final VoidCallback? onCourierWhatsapp;
  final WidgetBuilder? mapBuilder;
  final VoidCallback? onResumePayment;
  final bool resumingPayment;
  final VoidCallback? onContinueTransfer;
  final Future<void> Function(String)? onChangePayment;
  final Future<StoreTransferInfo?> Function()? loadTransferInfo;
  final bool changingPayment;

  static const _edge = Color(0xFFE2E8F0);
  static const _green = Color(0xFF059669);
  static const _amber = Color(0xFFB45309);

  TextStyle _text(
    double size, {
    Color? color,
    FontWeight weight = FontWeight.w600,
  }) => GoogleFonts.cairo(
    fontSize: size,
    fontWeight: weight,
    color: color ?? AppColors.navy,
  );

  Widget _card(Widget child) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: Colors.white,
      border: Border.all(color: _edge),
      borderRadius: BorderRadius.circular(16),
    ),
    child: child,
  );

  Widget _header() => Container(
    padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
    decoration: const BoxDecoration(
      color: Colors.white,
      border: Border(bottom: BorderSide(color: _edge)),
    ),
    child: Row(
      children: [
        AppImage(
          urlOrPath: storeLogo,
          width: 36,
          height: 36,
          borderRadius: BorderRadius.circular(10),
          fallbackIcon: Icons.storefront_outlined,
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                order.status == OrderStatus.delivered
                    ? 'تفاصيل الفاتورة والطلب'
                    : 'متابعة الطلب',
                style: _text(14, weight: FontWeight.w900),
              ),
              Text(
                order.displayOrderNumber,
                textDirection: TextDirection.ltr,
                style: _text(
                  10,
                  color: AppColors.textSecondary,
                  weight: FontWeight.w800,
                ),
              ),
              Text(
                refreshError
                    ? 'تعذر تحديث الحالة. نعرض آخر بيانات متاحة.'
                    : refreshing
                    ? 'جارٍ تحديث حالة الطلب...'
                    : order.isTerminal
                    ? 'آخر حالة مسجلة للطلب'
                    : 'تحديث تلقائي لحالة الطلب',
                style: _text(9, color: refreshError ? _amber : _green),
              ),
            ],
          ),
        ),
        IconButton(
          tooltip: 'تحديث حالة الطلب',
          onPressed: refreshing ? null : onRefresh,
          icon: const Icon(
            Icons.refresh_rounded,
            size: 18,
            color: AppColors.primary,
          ),
        ),
        IconButton(
          tooltip: 'إغلاق متابعة الطلب',
          onPressed: onClose,
          icon: const Icon(
            Icons.close_rounded,
            size: 18,
            color: AppColors.textSecondary,
          ),
        ),
      ],
    ),
  );

  Widget _progress() => _card(
    Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (order.trackingStage >= 0) ...[
          LayoutBuilder(
            builder: (context, constraints) {
              const labels = [
                'تم الاستلام',
                'قيد التجهيز',
                'مع المندوب',
                'تم التوصيل',
              ];
              const icons = [
                Icons.check_circle_outline,
                Icons.inventory_2_outlined,
                Icons.two_wheeler_outlined,
                Icons.inventory_outlined,
              ];
              final stage = order.trackingStage;
              final stepWidth = constraints.maxWidth / 4;
              return Stack(
                children: [
                  Positioned(
                    top: 17,
                    right: stepWidth / 2,
                    left: stepWidth / 2,
                    child: Container(height: 3, color: const Color(0xFFF1F5F9)),
                  ),
                  if (stage > 0)
                    Positioned(
                      top: 17,
                      right: stepWidth / 2,
                      child: Container(
                        width: stepWidth * stage,
                        height: 3,
                        color: AppColors.primary,
                      ),
                    ),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: List.generate(4, (i) {
                      final current = i == stage;
                      final reached = i <= stage;
                      final accent = current && stage == 3
                          ? _green
                          : AppColors.primary;
                      return Expanded(
                        child: Semantics(
                          label:
                              '${labels[i]}، ${current
                                  ? 'المرحلة الحالية'
                                  : reached
                                  ? 'مكتملة'
                                  : 'لم تبدأ'}',
                          excludeSemantics: true,
                          child: Column(
                            children: [
                              Container(
                                width: 36,
                                height: 36,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: reached
                                      ? accent
                                      : const Color(0xFFF1F5F9),
                                  border: Border.all(
                                    color: current
                                        ? accent.withValues(alpha: .2)
                                        : _edge,
                                    width: current ? 3 : 1,
                                  ),
                                ),
                                child: Icon(
                                  icons[i],
                                  size: 17,
                                  color: reached
                                      ? Colors.white
                                      : AppColors.textMuted,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                labels[i],
                                textAlign: TextAlign.center,
                                style: _text(
                                  10,
                                  color: current
                                      ? accent
                                      : reached
                                      ? AppColors.navy
                                      : AppColors.textMuted,
                                  weight: FontWeight.w800,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }),
                  ),
                ],
              );
            },
          ),
          const SizedBox(height: 12),
        ],
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: order.status == OrderStatus.cancelled
                ? const Color(0xFFFEF2F2)
                : order.status == OrderStatus.delivered
                ? const Color(0xFFECFDF5)
                : const Color(0xFFFFF7ED),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: order.status == OrderStatus.cancelled
                  ? const Color(0xFFFECACA)
                  : _edge,
            ),
          ),
          child: Column(
            children: [
              Text(
                order.trackingTitle,
                style: _text(
                  11,
                  color: order.isTerminal
                      ? order.status.color
                      : AppColors.primary,
                  weight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                order.trackingDescription,
                textAlign: TextAlign.center,
                style: _text(12, weight: FontWeight.w800),
              ),
              if (!order.isTerminal &&
                  order.estimatedDelivery.trim().isNotEmpty)
                Text(
                  'الوقت المقدر: ${order.estimatedDelivery}',
                  style: _text(10, color: AppColors.textSecondary),
                ),
            ],
          ),
        ),
        if (order.showDeliveryOtp) ...[
          const SizedBox(height: 8),
          _deliveryCode(),
        ],
      ],
    ),
  );

  Widget _deliveryCode() {
    final code = otp;
    final isReady =
        !loadingOtp && code != null && RegExp(r'^\d{4}$').hasMatch(code);
    return Container(
      padding: const EdgeInsetsDirectional.fromSTEB(10, 4, 4, 4),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFBEB),
        border: Border.all(color: Colors.amber.shade200),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'رمز الاستلام',
                  style: _text(
                    12,
                    color: AppColors.navy,
                    weight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  isReady
                      ? 'شاركه مع المندوب عند وصوله.'
                      : loadingOtp
                      ? 'جارٍ جلب الرمز…'
                      : 'تعذر جلب الرمز.',
                  style: _text(10, color: AppColors.textSecondary),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          if (loadingOtp)
            const SizedBox(
              width: 48,
              height: 48,
              child: Center(child: SkeletonShape(width: 42, height: 20)),
            )
          else if (isReady) ...[
            SelectableText(
              code,
              textDirection: TextDirection.ltr,
              style: _text(
                20,
                color: _amber,
                weight: FontWeight.w900,
              ).copyWith(letterSpacing: 2),
            ),
            IconButton(
              tooltip: 'نسخ رمز الاستلام',
              onPressed: () => Clipboard.setData(ClipboardData(text: code)),
              icon: const Icon(Icons.copy_outlined, size: 16, color: _amber),
            ),
          ] else if (onRetryOtp != null)
            IconButton(
              tooltip: 'إعادة جلب الرمز',
              onPressed: onRetryOtp,
              icon: const Icon(Icons.refresh_rounded, size: 18, color: _amber),
            ),
        ],
      ),
    );
  }

  Widget _payment() {
    final status = order.paymentStatus.trim().toLowerCase();
    final paid = order.isPaymentConfirmed;
    final resume = order.canResumeCardPayment ? onResumePayment : null;
    final change = order.canChangePaymentMethod ? onChangePayment : null;
    final transfer = order.canContinueTransfer ? onContinueTransfer : null;
    final failed = const {'failed', 'declined', 'cancelled'}.contains(status);
    final refunded = status == 'refunded';
    final refundPending = status == 'refund_pending';
    final cancelledBeforePayment =
        order.status == OrderStatus.cancelled &&
        !paid &&
        !refunded &&
        !refundPending;
    final color = refunded
        ? AppColors.textSecondary
        : paid
        ? _green
        : failed || cancelledBeforePayment
        ? Colors.red.shade700
        : _amber;
    final title = refunded
        ? 'تم رد المبلغ'
        : refundPending
        ? 'جارٍ رد المبلغ'
        : paid
        ? order.isCashPayment
              ? 'تم التحصيل بنجاح'
              : 'تم استلام المبلغ إلكترونيًا بنجاح'
        : cancelledBeforePayment
        ? 'أُلغي الطلب قبل تأكيد السداد'
        : failed
        ? 'لم تكتمل عملية الدفع'
        : order.isCashPayment
        ? 'لم يتم التحصيل بعد'
        : order.isTransferPayment
        ? (order.hasPaymentReceipt ? 'التحويل قيد المراجعة' : 'بانتظار التحويل')
        : 'بانتظار تأكيد السداد';
    final description = paid
        ? (order.isCashPayment
              ? 'قام المندوب بتسجيل استلام المبلغ نقدًا'
              : order.isCardPayment
              ? null
              : 'تم تأكيد استلام التحويل بنجاح')
        : refunded
        ? 'حالة رد المبلغ مسجلة على الطلب.'
        : refundPending
        ? 'ستُحدّث حالة الفاتورة عند تأكيد رد المبلغ.'
        : cancelledBeforePayment
        ? 'يمكنك مراجعة تفاصيل الفاتورة أو التواصل مع الدعم.'
        : failed
        ? 'السداد غير مؤكد. راجع طريقة الدفع أو تواصل مع الدعم.'
        : order.isCashPayment
        ? 'المبلغ مستحق نقدًا عند تسليم المندوب للطلب'
        : order.isCardPayment
        ? null
        : order.hasPaymentReceipt
        ? 'تتحدث الحالة بعد اعتماد السداد.'
        : null;
    return _card(
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(
                Icons.receipt_long_outlined,
                color: AppColors.primary,
                size: 15,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'حالة سداد الفاتورة:',
                  style: _text(12, weight: FontWeight.w800),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                formatCheckoutMoney(order.total),
                style: _text(11, weight: FontWeight.w800),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: color.withValues(alpha: .06),
              border: Border.all(color: color.withValues(alpha: .25)),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  paid ? Icons.check_circle_outline : Icons.schedule_outlined,
                  color: color,
                  size: 18,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: _text(12, color: color, weight: FontWeight.w900),
                      ),
                      Text(
                        order.paymentMethodLabel,
                        style: _text(10, color: color),
                      ),
                      if (description != null) ...[
                        const SizedBox(height: 3),
                        Text(description, style: _text(10, color: color)),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (resume != null || transfer != null || change != null) ...[
            const SizedBox(height: 8),
            _OrderPaymentActions(
              key: ValueKey((order.id, order.paymentMethod)),
              currentMethod: order.paymentMethod,
              changingPayment: changingPayment,
              resumingPayment: resumingPayment,
              onResume: resume,
              onTransfer: transfer,
              onChange: change,
              loadTransferInfo: loadTransferInfo,
            ),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      _header(),
      Expanded(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _progress(),
              const SizedBox(height: 12),
              _payment(),
              const SizedBox(height: 12),
              OrderInvoiceCard(order: order, showAddress: true),
              if (!order.isTerminal &&
                  ((order.courierName?.trim().isNotEmpty ?? false) ||
                      (order.courierId?.isNotEmpty ?? false))) ...[
                const SizedBox(height: 12),
                _card(
                  Row(
                    children: [
                      CourierPhoto(
                        url: order.courierAvatarUrl,
                        size: 40,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              order.courierName?.trim().isNotEmpty == true
                                  ? order.courierName!
                                  : 'كابتن التوصيل',
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: _text(12, weight: FontWeight.w800),
                            ),
                            if (order.courierName?.trim().isNotEmpty == true)
                              Text(
                                'كابتن التوصيل',
                                style: _text(
                                  10,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                          ],
                        ),
                      ),
                      if (onCourierCall != null)
                        IconButton(
                          tooltip: 'اتصال بالكابتن',
                          onPressed: onCourierCall,
                          icon: const Icon(
                            Icons.phone_outlined,
                            color: _green,
                            size: 18,
                          ),
                        ),
                      if (onCourierWhatsapp != null)
                        IconButton(
                          tooltip: 'واتساب الكابتن',
                          onPressed: onCourierWhatsapp,
                          icon: const StorefrontIcon(
                            'whatsapp',
                            color: _green,
                            size: 18,
                          ),
                        ),
                    ],
                  ),
                ),
              ],
              if (mapBuilder != null) ...[
                const SizedBox(height: 12),
                _TrackingMapDisclosure(builder: mapBuilder!),
              ],
              const SizedBox(height: 12),
              DesignScope(
                type: AppType.shop,
                child: AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        'محتاج مساعدة في الطلب ده؟',
                        style: AppType.shop.title(),
                      ),
                      const SizedBox(height: Gap.s),
                      AppButtonRow(
                        first: AppButton(
                          'اتصال',
                          key: const ValueKey('tracking-support-call'),
                          icon: AppIcons.phone,
                          onPressed: onSupportCall,
                        ),
                        second: AppButton.outlined(
                          'واتساب',
                          key: const ValueKey('tracking-support-message'),
                          icon: AppIcons.messageCircle,
                          color: Palette.success,
                          onPressed: onSupport,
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
    ],
  );
}

class _TrackingMapDisclosure extends StatefulWidget {
  const _TrackingMapDisclosure({required this.builder});
  final WidgetBuilder builder;
  @override
  State<_TrackingMapDisclosure> createState() => _TrackingMapDisclosureState();
}

class _TrackingMapDisclosureState extends State<_TrackingMapDisclosure> {
  bool _expanded = false;
  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: const BorderSide(color: Color(0xFFE2E8F0)),
    ),
    clipBehavior: Clip.antiAlias,
    child: ExpansionTile(
      onExpansionChanged: (value) => setState(() => _expanded = value),
      leading: const Icon(
        Icons.map_outlined,
        size: 20,
        color: AppColors.primary,
      ),
      title: Text(
        'مسار التوصيل على الخريطة',
        style: GoogleFonts.cairo(fontSize: 12, fontWeight: FontWeight.w800),
      ),
      children: [if (_expanded) widget.builder(context)],
    ),
  );
}
