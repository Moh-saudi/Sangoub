import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/colors.dart';
import '../../core/services/supabase_service.dart';
import '../../core/services/api_service.dart';
import '../../core/services/courier_contact.dart';
import '../../core/services/geidea_checkout_launcher.dart';
import '../../models/order_model.dart';
import '../../models/order_tracking_state.dart';
import '../../providers/auth_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/orders_provider.dart';
import '../../widgets/order_route_map.dart';
import '../../widgets/order_tracking_details.dart';
import '../../widgets/order_transfer_sheet.dart';
import '../../widgets/customer_skeleton.dart';

class OrderTrackingScreen extends StatefulWidget {
  const OrderTrackingScreen({super.key, required this.orderId});
  final String orderId;
  @override
  State<OrderTrackingScreen> createState() => _OrderTrackingScreenState();
}

class _OrderTrackingScreenState extends State<OrderTrackingScreen>
    with WidgetsBindingObserver {
  late Stream<OrderModel?> _stream;
  String? _ownerUid;
  OrderModel? _lastOrder;
  String? _otp;
  bool _loadingOtp = false;
  bool _otpRequested = false;
  int _otpRequest = 0;
  bool _refreshing = true;
  bool _resumingPayment = false;
  bool _changingPayment = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _ownerUid = SupabaseService().currentUser?.id;
    _startStream();
  }

  @override
  void didUpdateWidget(covariant OrderTrackingScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.orderId != widget.orderId) {
      _otpRequest++;
      _lastOrder = null;
      _otp = null;
      _loadingOtp = false;
      _otpRequested = false;
      _refreshing = true;
      _startStream();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _otpRequest++;
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!mounted) return;
    if (state == AppLifecycleState.resumed) {
      _refresh();
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      setState(() {
        _stream = const Stream.empty();
        _refreshing = true;
      });
    }
  }

  bool get _sameAccount =>
      _ownerUid != null && _ownerUid == SupabaseService().currentUser?.id;

  void _startStream() {
    final provider = context.read<OrdersProvider>();
    final orderId = widget.orderId;
    _stream = !_sameAccount
        ? const Stream.empty()
        : provider.watchOrder(orderId).map((order) {
            if (!_sameAccount || orderId != widget.orderId) return null;
            _lastOrder = order?.profileId == _ownerUid ? order : null;
            if (!(_lastOrder?.showDeliveryOtp ?? false)) {
              _otpRequest++;
              _otp = null;
              _loadingOtp = false;
              _otpRequested = false;
            }
            _refreshing = false;
            return _lastOrder;
          });
  }

  void _refresh() {
    if (!mounted) return;
    setState(() {
      _refreshing = true;
      _startStream();
    });
  }

  Future<void> _fetchOtp() async {
    if (_loadingOtp ||
        !_sameAccount ||
        !(_lastOrder?.showDeliveryOtp ?? false)) {
      return;
    }
    final request = ++_otpRequest;
    final id = widget.orderId;
    setState(() {
      _loadingOtp = true;
      _otpRequested = true;
    });
    try {
      final code = await context.read<OrdersProvider>().fetchOrderOtpCode(id);
      if (mounted &&
          request == _otpRequest &&
          id == widget.orderId &&
          _sameAccount &&
          (_lastOrder?.showDeliveryOtp ?? false)) {
        setState(() => _otp = RegExp(r'^\d{4}$').hasMatch(code) ? code : null);
      }
    } catch (_) {
      if (mounted && request == _otpRequest) setState(() => _otp = null);
    } finally {
      if (mounted && request == _otpRequest) {
        setState(() => _loadingOtp = false);
      }
    }
  }

  Future<void> _open(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {}
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر فتح وسيلة التواصل. حاول مرة أخرى.')),
      );
    }
  }

  Future<void> _resumePayment(OrderModel order) async {
    if (_resumingPayment ||
        _changingPayment ||
        !_sameAccount ||
        !order.canResumeCardPayment) {
      return;
    }
    final id = widget.orderId;
    setState(() => _resumingPayment = true);
    try {
      final result = await ApiService().resumeOrderPayment(id);
      if (!mounted || !_sameAccount || id != widget.orderId) return;
      if (result['alreadyPaid'] == true) {
        _refresh();
        return;
      }
      final uri = ApiService.geideaCheckoutUri(
        sessionId: result['sessionId'] as String?,
        redirectUrl: result['redirectUrl'] as String?,
      );
      if (uri == null || !await launchGeideaCheckout(uri)) {
        throw const ApiRequestException('تعذر فتح صفحة الدفع. طلبك محفوظ.');
      }
    } catch (error) {
      if (mounted && _sameAccount) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              error is ApiRequestException
                  ? error.message
                  : 'تعذر فتح صفحة الدفع. طلبك محفوظ.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _resumingPayment = false);
    }
  }

  Future<void> _changePayment(OrderModel order, String method) async {
    if (_resumingPayment ||
        _changingPayment ||
        !_sameAccount ||
        !order.canChangePaymentMethod ||
        order.id != widget.orderId) {
      return;
    }
    setState(() => _changingPayment = true);
    try {
      final status = await ApiService().changeOrderPayment(
        orderId: order.id,
        previousMethod: order.paymentMethod,
        paymentMethod: method,
      );
      if (!mounted || !_sameAccount || order.id != widget.orderId) return;
      final saved = (_lastOrder ?? order).copyWith(
        paymentMethod: method,
        paymentStatus: status,
      );
      _lastOrder = saved;
      _refresh();
      unawaited(context.read<OrdersProvider>().refreshOrders());
    } catch (_) {
      if (mounted && _sameAccount && order.id == widget.orderId) _refresh();
      rethrow;
    } finally {
      if (mounted) setState(() => _changingPayment = false);
    }
  }

  Future<void> _continueTransfer(OrderModel order) async {
    if (!_sameAccount ||
        order.id != widget.orderId ||
        !order.canContinueTransfer) {
      return;
    }
    void checkAccount() {
      if (!_sameAccount || order.id != widget.orderId) {
        throw const ApiRequestException('تغيّر الحساب أو الطلب.');
      }
    }

    final uploaded = await showModalBottomSheet<bool>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (context) => OrderTransferSheet(
        method: order.paymentMethod,
        amount: order.total,
        load: () async {
          checkAccount();
          return ApiService().orderTransferDetails(
            order.id,
            order.paymentMethod,
          );
        },
        submit: (bytes, type) async {
          checkAccount();
          await ApiService().submitTransferReceipt(
            orderId: order.id,
            method: order.paymentMethod,
            bytes: bytes,
            imageType: type,
          );
        },
      ),
    );
    if (uploaded == true &&
        mounted &&
        _sameAccount &&
        order.id == widget.orderId) {
      _lastOrder = (_lastOrder ?? order).copyWith(hasPaymentReceipt: true);
      _refresh();
      unawaited(context.read<OrdersProvider>().refreshOrders());
    }
  }

  Future<void> _callCourier(String number) async {
    if (!_sameAccount || await openCourierDialer(number)) return;
    if (!mounted || !_sameAccount) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text('لا تتوفر لوحة اتصال على هذا الجهاز.'),
        action: SnackBarAction(
          label: 'نسخ الرقم',
          onPressed: () {
            if (_sameAccount) {
              unawaited(Clipboard.setData(ClipboardData(text: number)));
            }
          },
        ),
      ),
    );
  }

  Future<void> _messageCourier(String number, String orderNumber) async {
    if (!_sameAccount || await openCourierWhatsApp(number, orderNumber)) return;
    if (!mounted || !_sameAccount) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('تعذر فتح واتساب. جرّب الاتصال بالكابتن.')),
    );
  }

  Widget _notice(String message, {bool loading = false, bool retry = false}) =>
      Column(
        children: [
          Row(
            children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'متابعة الطلب',
                    style: GoogleFonts.cairo(
                      fontSize: 14,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
              ),
              IconButton(
                tooltip: 'إغلاق متابعة الطلب',
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close_rounded, size: 20),
              ),
            ],
          ),
          Expanded(
            child: loading
                ? CustomerSkeleton(
                    layout: CustomerSkeletonLayout.tracking,
                    label: message,
                  )
                : Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.info_outline,
                            size: 32,
                            color: AppColors.primary,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            message,
                            textAlign: TextAlign.center,
                            style: GoogleFonts.cairo(fontSize: 12),
                          ),
                          if (retry)
                            TextButton.icon(
                              onPressed: _refresh,
                              icon: const Icon(Icons.refresh_rounded),
                              label: Text(
                                'إعادة المحاولة',
                                style: GoogleFonts.cairo(fontSize: 12),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
          ),
        ],
      );

  @override
  Widget build(BuildContext context) {
    context.watch<AuthProvider>();
    final catalog = context.watch<CatalogProvider>();
    final provider = context.read<OrdersProvider>();
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 512),
            child: !_sameAccount
                ? _notice('سجّل الدخول بحساب صاحب الطلب لمتابعته.')
                : StreamBuilder<OrderModel?>(
                    key: ValueKey(widget.orderId),
                    stream: _stream,
                    builder: (context, snapshot) {
                      if (snapshot.connectionState == ConnectionState.active &&
                          !snapshot.hasError &&
                          !snapshot.hasData) {
                        return _notice('هذا الطلب غير متاح لهذا الحساب.');
                      }
                      final order =
                          _lastOrder ??
                          snapshot.data ??
                          provider.getOrderById(widget.orderId);
                      if (order == null) {
                        return _notice(
                          snapshot.hasError
                              ? 'تعذر تحميل الطلب. تحقق من الاتصال ثم أعد المحاولة.'
                              : snapshot.connectionState ==
                                    ConnectionState.waiting
                              ? 'جارٍ تحميل الطلب...'
                              : 'لم تصل بيانات الطلب بعد. أعد تحديث الحالة.',
                          loading:
                              snapshot.connectionState ==
                                  ConnectionState.waiting &&
                              !snapshot.hasError,
                          retry:
                              snapshot.hasError ||
                              snapshot.connectionState !=
                                  ConnectionState.waiting,
                        );
                      }
                      if (order.profileId != _ownerUid ||
                          order.id != widget.orderId) {
                        return _notice('هذا الطلب غير متاح لهذا الحساب.');
                      }
                      if (snapshot.hasData &&
                          order.showDeliveryOtp &&
                          !_otpRequested) {
                        _otpRequested = true;
                        WidgetsBinding.instance.addPostFrameCallback((_) {
                          if (mounted) _fetchOtp();
                        });
                      }
                      final storeId = order.storeIds.isNotEmpty
                          ? order.storeIds.first
                          : order.items.isNotEmpty
                          ? order.items.first.storeId
                          : '';
                      final store = catalog.getStoreById(storeId);
                      final phone = order.isTerminal
                          ? null
                          : courierInternationalNumber(order.courierPhone);
                      return OrderTrackingDetails(
                        order: order,
                        storeLogo: order.storeLogoUrl ?? store?.effectiveLogo,
                        otp: _otp,
                        loadingOtp: _loadingOtp,
                        refreshError: snapshot.hasError,
                        refreshing: _refreshing && !snapshot.hasError,
                        onClose: () => Navigator.of(context).pop(),
                        onRefresh: _refresh,
                        onRetryOtp: _fetchOtp,
                        onResumePayment: () => _resumePayment(order),
                        onContinueTransfer: () => _continueTransfer(order),
                        resumingPayment: _resumingPayment,
                        onChangePayment: (method) =>
                            _changePayment(order, method),
                        changingPayment: _changingPayment,
                        onSupport: () => _open(
                          Uri.https('wa.me', '/201017799580', {
                            'text':
                                'السلام عليكم، أود الاستفسار عن طلبي رقم ${order.displayOrderNumber} من منصة سنجوب.',
                          }),
                        ),
                        onCourierCall: phone == null
                            ? null
                            : () => _callCourier(phone),
                        onCourierWhatsapp: phone == null
                            ? null
                            : () => _messageCourier(
                                phone,
                                order.displayOrderNumber,
                              ),
                        mapBuilder:
                            order.hasCustomerLocation &&
                                order.hasStoreLocation &&
                                !order.isTerminal
                            ? (_) => OrderRouteMap(
                                order: order,
                                showLiveCourier:
                                    snapshot.hasData && !_refreshing,
                              )
                            : null,
                      );
                    },
                  ),
          ),
        ),
      ),
    );
  }
}
