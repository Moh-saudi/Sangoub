import 'dart:async';
import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import '../courier/courier_home_screen.dart';
import '../merchant/merchant_home_gate.dart';
import '../../widgets/customer_reorder_rail.dart';
import 'package:flutter/rendering.dart' show ScrollDirection;
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cart_provider.dart';
import '../../providers/catalog_provider.dart';
import '../../providers/orders_provider.dart';
import '../../providers/notification_inbox_provider.dart';
import '../../core/services/auto_delivery_location.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/notification_tap_router.dart';
import '../../core/services/payment_return_link.dart';
import '../../core/services/site_link.dart';
import '../../models/notification_tap.dart';
import '../../widgets/volt_entry_card.dart';
import '../../widgets/customer_page_frame.dart';
import '../../widgets/delivery_location_dialog.dart';
import '../../widgets/compact_search_field.dart';
import '../../widgets/storefront_app_bar.dart';
import '../../widgets/storefront_bottom_dock.dart';
import '../../widgets/storefront_cart_bar.dart';
import '../../providers/customer_shell_controller.dart';
import 'checkout_invoice_screen.dart';
import 'orders_tab.dart';
import 'storefront_home_tab.dart';
import 'stores_screen.dart';
import 'user_profile_screen.dart';
import 'notification_inbox_screen.dart';
import 'notification_navigation.dart';
import '../auth/login_screen.dart';

class ClientHomeScreen extends StatefulWidget {
  const ClientHomeScreen({super.key});

  @override
  State<ClientHomeScreen> createState() => _ClientHomeScreenState();
}

class _ClientHomeScreenState extends State<ClientHomeScreen> {
  int _currentBottomNavIndex = 0;

  /// Only the launcher listens to this, so scrolling never rebuilds the tabs.
  final _launcherVisible = ValueNotifier<bool>(true);

  /// The courier screens, when a courier is signed in: they open their own
  /// notifications.
  final _courier = GlobalKey<CourierHomeScreenState>();

  bool _onUserScroll(UserScrollNotification notification) {
    if (notification.metrics.axis != Axis.vertical) return false;
    switch (notification.direction) {
      case ScrollDirection.reverse:
        _launcherVisible.value = false;
      case ScrollDirection.forward:
        _launcherVisible.value = true;
      case ScrollDirection.idle:
        break;
    }
    return false;
  }

  String? _selectedStoreId;
  bool _notificationsOpen = false;
  bool _ordersOpenedFromAccount = false;
  final FocusNode _searchFocus = FocusNode();
  final TextEditingController _searchController = TextEditingController();
  String? _ordersLoadedForUserId;
  CustomerShellController? _customerShell;
  StreamSubscription<Uri>? _paymentReturns;
  String? _openPaymentOrder;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _customerShell = context.read<CustomerShellController>();
        _customerShell!.attach(
          this,
          select: _selectTab,
          delivery: () => _handleAutoLocationDetection(
            context,
            context.read<CartProvider>(),
          ),
        );
        NotificationService.instance.attachCustomerShell(
          this,
          _handleNotificationTap,
        );
        final links = AppLinks();
        _paymentReturns = links.uriLinkStream.listen(
          (uri) => unawaited(_openReturnedPayment(uri)),
          onError: (Object error) {},
        );
        unawaited(_openInitialPaymentLink(links));
        if (kIsWeb) unawaited(_openSiteLink(Uri.base));
        final cart = context.read<CartProvider>();
        final auth = context.read<AuthProvider>();
        unawaited(
          AutoDeliveryLocation.detect(
            cart,
            hasChosenLocation: () =>
                cart.selectedMinistry.isNotEmpty ||
                (auth.currentUser?.ministry.trim().isNotEmpty ?? false),
          ),
        );
      }
    });
  }

  Future<void> _openInitialPaymentLink(AppLinks links) async {
    try {
      final uri = await links.getInitialLink();
      if (uri != null) await _openReturnedPayment(uri);
    } on Exception {
      // Ordinary launches continue to the store when no link is available.
    }
  }

  /// As the website, the address the browser opened picks the first screen.
  Future<void> _openSiteLink(Uri uri) async {
    final link = siteLinkFor(uri);
    if (link == null || !mounted) return;
    final paid = link.paidOrderId;
    if (paid != null) {
      await _openReturnedPayment(
        Uri(
          scheme: 'com.el7lm.sangoub',
          host: 'payment',
          path: '/return',
          queryParameters: {'orderId': paid},
        ),
      );
    } else if (link.tab != null) {
      _customerShell?.select(context, link.tab!);
    } else if (link.tap != null) {
      await _handleNotificationTap(link.tap!);
    }
  }

  Future<void> _openReturnedPayment(Uri uri) async {
    final orderId = paymentReturnOrderId(uri);
    if (!mounted || orderId == null) return;
    // iOS keeps the payment page on top of the app until it is closed here.
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS) {
      unawaited(closeInAppWebView().catchError((Object _) {}));
    }
    if (orderId == _openPaymentOrder) return;
    _openPaymentOrder = orderId;
    try {
      _customerShell?.select(context, 2);
      await openCustomerNotificationTarget(
        context,
        screen: 'track',
        targetId: orderId,
        expectedOwnerId: context.read<AuthProvider>().authenticatedUserId,
      );
    } finally {
      if (_openPaymentOrder == orderId) _openPaymentOrder = null;
    }
  }

  /// A notification can start the app before the account has loaded. Wait for
  /// it, so a courier's tap is not opened in the customer screens.
  Future<void> _accountReady() async {
    final auth = context.read<AuthProvider>();
    bool loading() =>
        auth.isAuthenticated && auth.currentUser == null && auth.isLoading;
    if (!loading()) return;
    final ready = Completer<void>();
    void check() {
      if (!loading() && !ready.isCompleted) ready.complete();
    }

    auth.addListener(check);
    await ready.future.timeout(const Duration(seconds: 10), onTimeout: () {});
    auth.removeListener(check);
    // The right screens appear with the next frame.
    if (mounted) await WidgetsBinding.instance.endOfFrame;
  }

  Future<void> _handleNotificationTap(NotificationTap tap) async {
    if (!mounted) return;
    await _accountReady();
    if (!mounted) return;
    await NotificationTapRouter(
      currentOwner: () =>
          mounted ? context.read<AuthProvider>().authenticatedUserId : null,
      signIn: () async {
        if (!mounted) return false;
        var completed = false;
        await Navigator.of(context).push<void>(
          MaterialPageRoute(
            builder: (loginContext) => LoginScreen(
              onAuthenticated: () async {
                completed = true;
                if (loginContext.mounted) Navigator.of(loginContext).pop();
              },
            ),
          ),
        );
        return mounted && completed;
      },
      navigate: (target) async {
        if (!mounted) return;
        if (context.read<AuthProvider>().isCourierMode) {
          // Right after sign-in the courier screens appear with the next frame.
          if (_courier.currentState == null) {
            await WidgetsBinding.instance.endOfFrame;
          }
          await _courier.currentState?.openNotification(target);
          return;
        }
        if (target.isInbox) {
          await _openNotifications();
          return;
        }
        await openCustomerNotificationTarget(
          context,
          screen: target.screen,
          targetId: target.targetId,
          legacyOrder: true,
          waitForClose: false,
          expectedOwnerId: target.ownerId,
        );
      },
    ).open(tap);
  }

  @override
  void dispose() {
    unawaited(_paymentReturns?.cancel());
    _customerShell?.detach(this);
    NotificationService.instance.detachCustomerShell(this);
    _searchController.dispose();
    _launcherVisible.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  Future<void> _handleAutoLocationDetection(
    BuildContext context,
    CartProvider cart,
  ) async {
    FocusManager.instance.primaryFocus?.unfocus();
    final auth = context.read<AuthProvider>();
    final result = await showDeliveryLocationDialog(
      context,
      address: cart.selectedAddressLine.isNotEmpty
          ? cart.selectedAddressLine
          : auth.currentUser?.ministry ?? '',
      details: cart.selectedBuildingDetails,
      lat: cart.selectedLatitude,
      lng: cart.selectedLongitude,
      saveAccountAddress: (location) =>
          auth.saveDeliveryLocation(location.formattedAddress),
    );
    if (result == null || !context.mounted) return;
    cart.setDeliveryLocation(
      address: result.address,
      details: result.details,
      latitude: result.lat,
      longitude: result.lng,
    );
  }

  void _resetHeaderSearch() {
    _searchFocus.unfocus();
    _searchController.clear();
    final catalog = context.read<CatalogProvider>();
    if (catalog.searchQuery.isNotEmpty) catalog.setSearchQuery('');
  }

  void _selectTab(int index, {bool fromAccount = false}) {
    FocusManager.instance.primaryFocus?.unfocus();
    _resetHeaderSearch();
    setState(() {
      _currentBottomNavIndex = index;
      _ordersOpenedFromAccount = index == 2 && fromAccount;
    });
  }

  void _backFromOrders() => _selectTab(_ordersOpenedFromAccount ? 3 : 0);

  void _openCheckout() {
    unawaited(showCheckoutModal(context));
  }

  Future<void> _openNotifications() async {
    if (_notificationsOpen) return;
    _notificationsOpen = true;
    FocusManager.instance.primaryFocus?.unfocus();
    _resetHeaderSearch();
    setState(() {});
    final inbox = context.read<NotificationInboxProvider>();
    try {
      await Navigator.of(context).push<void>(
        MaterialPageRoute(builder: (_) => const NotificationInboxScreen()),
      );
    } finally {
      _notificationsOpen = false;
      if (mounted) unawaited(inbox.refresh());
    }
  }

  void _openStore(String storeId) {
    FocusManager.instance.primaryFocus?.unfocus();
    _resetHeaderSearch();
    setState(() {
      _selectedStoreId = storeId;
      _currentBottomNavIndex = 1;
    });
  }

  void _closeStoreDetails() {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _selectedStoreId = null);
  }

  @override
  Widget build(BuildContext context) {
    final auth = Provider.of<AuthProvider>(context);
    // An approved courier signed in with the administration's email and
    // password works from the courier screens; everyone else shops.
    if (auth.isCourierMode) return CourierHomeScreen(key: _courier);
    // A store's cashier handles orders here; other store accounts manage the
    // store on the website.
    if (auth.isMerchantAccount) {
      return MerchantHomeGate(key: ValueKey(auth.authenticatedUserId));
    }
    final cart = Provider.of<CartProvider>(context);
    final orders = context.read<OrdersProvider>();
    final catalog = context.read<CatalogProvider>();

    final customerId = auth.currentUser?.id;
    if (auth.isAuthenticated &&
        customerId != null &&
        customerId != _ordersLoadedForUserId) {
      _ordersLoadedForUserId = customerId;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          unawaited(orders.refreshOrders());
        }
      });
    } else if (!auth.isAuthenticated && _ordersLoadedForUserId != null) {
      _ordersLoadedForUserId = null;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) orders.resetForAccountChange();
      });
    }

    final page = Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      // ─── Header AppBar ─────────────────────────────────────────────
      appBar: StorefrontAppBar(
        brand: const CustomerBrandMark(),
        deliveryLabel: cart.deliveryHeaderLabel.isNotEmpty
            ? cart.deliveryHeaderLabel
            : (auth.currentUser?.ministry.isNotEmpty ?? false)
            ? auth.currentUser!.ministry
            : 'حدد موقع التوصيل',
        onBrandTap: () => _selectTab(0),
        onDeliveryTap: () => _handleAutoLocationDetection(context, cart),
        showSearch: _currentBottomNavIndex == 0,
        searchController: _searchController,
        searchFocus: _searchFocus,
        onSearchChanged: catalog.setSearchQuery,
        searchFieldHeight: CompactSearchField.heightFor(
          MediaQuery.textScalerOf(context),
        ),
      ),

      // ─── Body Switcher by Bottom Navigation Bar ────────────────────
      body: Stack(
        children: [
          NotificationListener<UserScrollNotification>(
            onNotification: _onUserScroll,
            child: IndexedStack(
              index: _currentBottomNavIndex,
              children: [
                // Tab 0: Home Page (مع كافة السلايدرز والمطاعم)
                StorefrontHomeTab(
                  onOpenStore: _openStore,
                  onSeeStores: () => _selectTab(1),
                  isVisible: _currentBottomNavIndex == 0,
                  reorderProducts: auth.isAuthenticated
                      ? CustomerReorderRail.pick(
                          context.watch<OrdersProvider>().orders,
                          context.watch<CatalogProvider>().getProductById,
                        )
                      : const [],
                ),

                // Tab 1: Store discovery and search
                StoresScreen(
                  selectedStoreId: _selectedStoreId,
                  onSelectStore: _openStore,
                  onBackToStores: _closeStoreDetails,
                ),

                // Tab 2: Orders and tracking
                Consumer<OrdersProvider>(
                  builder: (_, orders, _) => CustomerOrdersTab(
                    orders: orders,
                    isVisible: _currentBottomNavIndex == 2,
                    onBack: _backFromOrders,
                    onHome: () => _selectTab(0),
                  ),
                ),

                // Tab 3: User Profile
                UserProfileScreen(
                  onOpenOrders: () => _selectTab(2, fromAccount: true),
                  onOpenNotifications: _openNotifications,
                ),
              ],
            ),
          ),
          // Volt launcher in the bottom-left corner. It slides away while the
          // customer scrolls down so it never covers products, and returns
          // when they scroll back up.
          if (_currentBottomNavIndex < 2)
            Positioned(
              left: 8,
              bottom: 8,
              child: ValueListenableBuilder<bool>(
                valueListenable: _launcherVisible,
                builder: (context, visible, child) => IgnorePointer(
                  ignoring: !visible,
                  child: AnimatedSlide(
                    offset: visible ? Offset.zero : const Offset(-1.3, 0),
                    duration: const Duration(milliseconds: 220),
                    curve: Curves.easeOut,
                    child: child,
                  ),
                ),
                child: const VoltFloatingLauncher(),
              ),
            ),
        ],
      ),

      // Cart action occupies layout space above the fixed navigation bar.
      bottomNavigationBar: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_currentBottomNavIndex < 2 && cart.itemCount > 0)
            StorefrontCartBar(
              itemCount: cart.itemCount,
              subtotal: cart.subtotal,
              onOpen: _openCheckout,
            ),
          StorefrontBottomDock(
            currentIndex: _currentBottomNavIndex,
            onSelect: _selectTab,
            enableBackdropBlur: _currentBottomNavIndex != 2,
          ),
        ],
      ),
    );
    return PopScope(
      canPop: !_ordersOpenedFromAccount,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _ordersOpenedFromAccount) _backFromOrders();
      },
      child: page,
    );
  }
}
