import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/errors/app_error_messages.dart';
import '../../core/services/customer_order_feed.dart';
import '../../core/services/supabase_service.dart';
import '../../models/order_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/orders_provider.dart';
import '../../widgets/customer_orders_view.dart';
import '../auth/customer_auth_gate.dart';
import 'order_tracking_screen.dart';

class CustomerOrdersTab extends StatefulWidget {
  const CustomerOrdersTab({
    super.key,
    required this.orders,
    required this.onBack,
    required this.onHome,
    this.isVisible = true,
  });
  final OrdersProvider orders;
  final VoidCallback onBack;
  final VoidCallback onHome;
  final bool isVisible;
  @override
  State<CustomerOrdersTab> createState() => _CustomerOrdersTabState();
}

class _CustomerOrdersTabState extends State<CustomerOrdersTab>
    with WidgetsBindingObserver {
  Timer? _statusRefresh;
  String? _subscribedOwner;
  void Function()? _unsubscribeOrders;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.isVisible) _scheduleRefresh();
    _syncPolling();
  }

  @override
  void didUpdateWidget(covariant CustomerOrdersTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.isVisible != widget.isVisible) {
      if (widget.isVisible) _scheduleRefresh();
      _syncPolling();
      _syncRealtime();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    context.watch<AuthProvider>();
    _syncRealtime();
  }

  void _syncRealtime() {
    final supabase = SupabaseService();
    final owner = widget.isVisible ? supabase.currentUser?.id : null;
    if (owner == _subscribedOwner) return;
    _unsubscribeOrders?.call();
    _subscribedOwner = owner;
    _unsubscribeOrders = owner == null
        ? null
        : CustomerOrderFeed(supabase.client).subscribe(owner, () {
            if (mounted && supabase.currentUser?.id == owner) {
              unawaited(_refresh(inBackground: true));
            }
          });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && widget.isVisible) {
      unawaited(_refresh());
    }
    _syncPolling();
  }

  @override
  void dispose() {
    _unsubscribeOrders?.call();
    _statusRefresh?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  void _syncPolling() {
    _statusRefresh?.cancel();
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    if (!widget.isVisible ||
        (lifecycle != null && lifecycle != AppLifecycleState.resumed)) {
      return;
    }
    _statusRefresh = Timer.periodic(const Duration(seconds: 12), (_) {
      if (widget.orders.activeOrders.isNotEmpty) {
        unawaited(_refresh(inBackground: true));
      }
    });
  }

  void _scheduleRefresh() => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (mounted && widget.isVisible) unawaited(_refresh());
  });

  Future<void> _refresh({bool inBackground = false}) async {
    if (!mounted || !context.read<AuthProvider>().isAuthenticated) return;
    await widget.orders.refreshOrders(inBackground: inBackground);
  }

  Future<void> _openOrder(OrderModel order) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      constraints: const BoxConstraints(maxWidth: 512),
      clipBehavior: Clip.antiAlias,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (_) => FractionallySizedBox(
        heightFactor: .92,
        child: OrderTrackingScreen(orderId: order.id),
      ),
    );
    if (mounted) await _refresh();
  }

  Future<void> _rate(OrderModel order, int rating) async {
    final owner = SupabaseService().currentUser?.id;
    try {
      await widget.orders.rateOrder(order.id, rating);
    } catch (error) {
      if (mounted && owner == SupabaseService().currentUser?.id) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              AppErrorMessages.friendly(
                error,
                fallback: 'تعذر تنفيذ الطلب حالياً.',
              ),
            ),
          ),
        );
      }
    }
  }

  Future<void> _support() async {
    try {
      final opened = await launchUrl(
        Uri.https('wa.me', '/201029613338', {
          'text': 'مرحباً خدمة عملاء سنجوب، أحتاج مساعدة بخصوص طلباتي',
        }),
        mode: LaunchMode.externalApplication,
      );
      if (opened) return;
    } catch (_) {}
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تعذر فتح واتساب الدعم. حاول مرة أخرى.')),
      );
    }
  }

  String? _itemImage(
    CatalogProvider catalog,
    OrderItem item,
    OrderModel order,
  ) {
    final exact = catalog.getProductById(item.productId)?.effectiveImageUrl;
    if (exact?.isNotEmpty ?? false) return exact;
    final storeId = item.storeId.isNotEmpty
        ? item.storeId
        : order.storeIds.firstOrNull;
    for (final product in catalog.products) {
      if (product.storeId == storeId &&
          product.name.trim().toLowerCase() == item.name.trim().toLowerCase()) {
        return product.effectiveImageUrl;
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final catalog = context.watch<CatalogProvider>();
    final guest = !auth.isAuthenticated;
    final owner = auth.authenticatedUserId;
    return CustomerOrdersView(
      key: ValueKey(owner ?? 'guest'),
      orders: guest ? const [] : widget.orders.orders,
      isGuest: guest,
      isLoading:
          !guest &&
          (widget.orders.isLoading ||
              auth.isLoading ||
              !widget.orders.hasLoaded),
      errorMessage: guest ? null : widget.orders.errorMessage,
      savingRatings: widget.orders.savingRatings,
      onRefresh: _refresh,
      onBack: widget.onBack,
      onHome: widget.onHome,
      onSupport: () => unawaited(_support()),
      onOpenOrder: (order) => unawaited(_openOrder(order)),
      onRateOrder: (order, rating) => unawaited(_rate(order, rating)),
      onLogin: () async {
        if (await ensureCustomerSignIn(context) && mounted) _scheduleRefresh();
      },
      storeLogo: (order) =>
          catalog.getStoreById(order.storeIds.firstOrNull ?? '')?.effectiveLogo,
      itemImage: (item, order) => _itemImage(catalog, item, order),
    );
  }
}
