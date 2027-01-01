import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_alerts.dart';
import '../../core/services/cashier_service.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cashier_controller.dart';
import '../../providers/courier_picker_controller.dart';
import '../merchant/merchant_account_screen.dart';
import 'cashier_account_screen.dart';
import 'cashier_order_page.dart';
import 'cashier_order_parts.dart';
import 'cashier_queue.dart';
import 'cashier_style.dart';
import 'cashier_work_screen.dart';
import 'courier_picker_screen.dart';

/// The store's orders for a cashier: one list, what needs them first. An
/// order opens in its own page, where every step happens in place, and a new
/// order says so above whatever is open.
class CashierHomeScreen extends StatefulWidget {
  const CashierHomeScreen({
    super.key,
    required this.profile,
    this.controller,
    this.ring,
    this.alerts = const CashierAlerts(),
  });

  final CashierProfile profile;

  /// Tests pass their own controller and ring.
  final CashierController? controller;
  final Future<void> Function()? ring;

  /// Whether a new order rings and vibrates.
  final CashierAlerts alerts;

  @override
  State<CashierHomeScreen> createState() => _CashierHomeScreenState();
}

class _CashierHomeScreenState extends State<CashierHomeScreen>
    with WidgetsBindingObserver {
  late final CashierController _controller;
  AudioPlayer? _player;

  /// 0 the orders, 1 the work log, 2 the account.
  int _page = 0;

  /// Items ticked while preparing, for each order, until the app closes.
  final Map<String, Set<int>> _collected = {};

  /// The open order; null shows the list alone.
  String? _openId;

  /// New orders not opened, accepted or put aside yet.
  final Set<String> _arrived = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _controller =
        widget.controller ?? CashierController(storeId: widget.profile.storeId);
    _controller.onNewOrder = (order) {
      if (mounted) setState(() => _arrived.add(order.id));
      unawaited(_ring());
    };
    _controller.start();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _controller.start();
    } else if (state == AppLifecycleState.paused) {
      _controller.stop();
    }
  }

  Future<void> _ring() async {
    final alerts = await widget.alerts.load().catchError(
      (_) => (sound: true, vibrate: true),
    );
    if (alerts.vibrate) unawaited(widget.alerts.vibrate());
    if (!alerts.sound) return;
    try {
      if (widget.ring != null) {
        await widget.ring!();
        return;
      }
      final player = _player ??= AudioPlayer();
      await player.play(AssetSource('sounds/sangoub_courier_call.wav'));
    } catch (_) {
      // A phone that cannot play the sound still shows the order.
    }
  }

  void _toggleItem(CashierOrder order, int index) => setState(() {
    final items = _collected.putIfAbsent(order.id, () => {});
    if (!items.remove(index)) items.add(index);
  });

  /// Says how a step ended.
  void _say(String message, {bool done = true}) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          backgroundColor: done ? CashierColors.green : CashierColors.red,
          content: Text(message, style: cashierText(14, color: Colors.white)),
        ),
      );
  }

  void _open(CashierOrder? order) => setState(() {
    _page = 0;
    _openId = order?.id;
    _arrived.remove(order?.id);
  });

  /// What the cashier does next with [order]; null while others act.
  OrderStep? _stepOf(CashierOrder order) => switch (order.stage) {
    CashierStage.received when order.paymentReady => (
      label: 'اقبل وابدأ التحضير',
      color: CashierColors.orange,
      run: () => _advance(order, CashierStage.preparing),
    ),
    CashierStage.preparing => (
      label: 'الطلب جاهز',
      color: CashierColors.green,
      run: () => _advance(order, CashierStage.ready),
    ),
    CashierStage.ready when order.courierName.isNotEmpty => (
      label: 'سلّم للمندوب بالكود',
      color: CashierColors.ink,
      run: () => _handOver(order),
    ),
    CashierStage.ready when order.paymentReady => (
      label: 'اختار مندوب',
      color: CashierColors.orange,
      run: () => _pickCourier(order),
    ),
    _ => null,
  };

  /// The order to go to after [order]: the first that needs the cashier,
  /// then the first being prepared.
  CashierOrder? _after(CashierOrder order) =>
      QueueGroup.sorted(_controller.orders)
          .where(
            (next) =>
                next.id != order.id &&
                (QueueGroup.of(next) == QueueGroup.yours ||
                    QueueGroup.of(next) == QueueGroup.preparing),
          )
          .firstOrNull;

  Future<void> _print(CashierOrder order, StoreTicket ticket) async {
    final problem = await _controller.requestPrint(order, ticket);
    if (!mounted) return;
    if (problem != null) return _say(problem, done: false);
    _say(
      ticket == StoreTicket.kitchen
          ? 'طلبنا البون من كمبيوتر المحل.'
          : 'طلبنا الفاتورة من كمبيوتر المحل.',
    );
  }

  /// A cashier who ticks items may have missed one: ask before couriers are
  /// called. One who does not tick is never asked.
  Future<bool> _confirmReady(CashierOrder order) async {
    final ticked = _collected[order.id]?.length ?? 0;
    final left = order.items.length - ticked;
    if (ticked == 0 || left <= 0) return true;
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
          'لسه ${arabicCount(left, one: 'صنف واحد', two: 'صنفين', few: 'أصناف', many: 'صنف')} من غير علامة',
          style: cashierText(18, weight: FontWeight.w800),
        ),
        content: Text(
          'لو الطلب جاهز هنبلّغ المناديب دلوقتي.',
          style: cashierText(14, color: CashierColors.muted),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text('أكمّل التحضير', style: cashierText(15)),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: CashierColors.green,
              minimumSize: const Size(0, 48),
            ),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(
              'الطلب جاهز',
              style: cashierText(15, color: Colors.white),
            ),
          ),
        ],
      ),
    );
    return sure == true;
  }

  Future<void> _advance(CashierOrder order, CashierStage next) async {
    if (next == CashierStage.ready && !await _confirmReady(order)) return;
    setState(() => _arrived.remove(order.id));
    final problem = await _controller.advance(order, next);
    if (!mounted) return;
    if (problem != null) return _say(problem, done: false);
    if (next == CashierStage.ready) _collected.remove(order.id);
    if (next == CashierStage.ready) {
      _say('الطلب جاهز، وبلّغنا المناديب.');
    } else {
      // Straight to what has to be prepared.
      _open(order);
    }
  }

  Future<void> _pickCourier(CashierOrder order) async {
    await Navigator.of(context).push(
      MaterialPageRoute<bool>(
        builder: (_) => CourierPickerScreen(
          order: order,
          controller: CourierPickerController(
            orderId: order.id,
            storeId: _controller.storeId,
            service: _controller.service,
          ),
        ),
      ),
    );
    if (mounted) unawaited(_controller.refresh());
  }

  Future<void> _handOver(CashierOrder order) async {
    final done = await showDialog<bool>(
      context: context,
      builder: (_) => HandoverCodeDialog(
        order: order,
        onConfirm: (code) => _controller.handOver(order, code),
      ),
    );
    if (done != true || !mounted) return;
    _say('اتسلّم الطلب للمندوب.');
  }

  Future<void> _openDashboard() async {
    try {
      await launchUrl(
        MerchantAccountScreen.dashboardUrl,
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {}
  }

  Widget _work() => CashierWorkScreen(
    storeName: widget.profile.storeName,
    load: (from, to) => _controller.service.workReport(
      widget.profile.storeId,
      from: from,
      to: to,
    ),
  );

  Widget _account() {
    final auth = context.read<AuthProvider>();
    final user = auth.currentUser;
    return CashierAccountScreen(
      userId: auth.authenticatedUserId ?? user?.id ?? '',
      name: user?.name ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      avatarUrl: user?.avatarUrl,
      storeName: widget.profile.storeName,
      onSignOut: _signOut,
      onOpenDashboard: _openDashboard,
      onSaveProfile: auth.saveOwnDetails,
      alerts: widget.alerts,
    );
  }

  Future<void> _signOut() async {
    _controller.stop();
    await context.read<AuthProvider>().signOut();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (widget.controller == null) _controller.dispose();
    _player?.dispose();
    super.dispose();
  }

  /// From this width an open order stands beside the list.
  static const _splitWidth = 840.0;

  /// From this width the sections move from the bottom to the side.
  static const _railWidth = 600.0;

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= _railWidth;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: PopScope(
        canPop: _page == 0 && (_openId == null || _split(context)),
        onPopInvokedWithResult: (popped, _) {
          if (popped) return;
          setState(() => _page == 0 ? _openId = null : _page = 0);
        },
        child: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) {
            final page = Column(
              children: [
                _arrival(),
                Expanded(
                  child: MediaQuery.removePadding(
                    context: context,
                    removeTop: _arrivedOrder != null,
                    child: switch (_page) {
                      1 => _work(),
                      2 => _account(),
                      _ => _orders(),
                    },
                  ),
                ),
              ],
            );
            return Scaffold(
              backgroundColor: CashierColors.canvas,
              body: wide
                  ? Row(
                      children: [
                        SafeArea(child: _rail()),
                        const VerticalDivider(
                          width: 1,
                          color: CashierColors.line,
                        ),
                        Expanded(child: page),
                      ],
                    )
                  : page,
              // An order on a phone takes the screen: its own step is there.
              bottomNavigationBar: wide || (_page == 0 && _openOrder != null)
                  ? null
                  : _bar(),
            );
          },
        ),
      ),
    );
  }

  static const _sections = [
    (Icons.receipt_long_outlined, Icons.receipt_long_rounded, 'الطلبات'),
    (
      Icons.assignment_turned_in_outlined,
      Icons.assignment_turned_in_rounded,
      'شغلي',
    ),
    (Icons.account_circle_outlined, Icons.account_circle_rounded, 'حسابي'),
  ];

  /// What needs the cashier stays in sight from every section.
  Widget _sectionIcon(int index, IconData icon) {
    final waiting = _controller.orders
        .where((order) => QueueGroup.of(order) == QueueGroup.yours)
        .length;
    return Badge(
      isLabelVisible: index == 0 && waiting > 0,
      backgroundColor: CashierColors.red,
      label: Text(
        '$waiting',
        style: cashierText(12, color: Colors.white).copyWith(height: 1.2),
      ),
      child: Icon(icon),
    );
  }

  Widget _bar() => NavigationBarTheme(
    data: NavigationBarThemeData(
      labelTextStyle: WidgetStatePropertyAll(cashierText(13)),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(
          color: states.contains(WidgetState.selected)
              ? CashierColors.orangeText
              : CashierColors.muted,
        ),
      ),
    ),
    child: NavigationBar(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.white,
      indicatorColor: CashierColors.orangeSoft,
      selectedIndex: _page,
      onDestinationSelected: (page) => setState(() => _page = page),
      destinations: [
        for (final (index, (icon, active, label)) in _sections.indexed)
          NavigationDestination(
            key: ValueKey('cashier-section-$index'),
            icon: _sectionIcon(index, icon),
            selectedIcon: _sectionIcon(index, active),
            label: label,
          ),
      ],
    ),
  );

  Widget _rail() => NavigationRail(
    backgroundColor: CashierColors.canvas,
    indicatorColor: CashierColors.orangeSoft,
    labelType: NavigationRailLabelType.all,
    selectedIconTheme: const IconThemeData(color: CashierColors.orangeText),
    unselectedIconTheme: const IconThemeData(color: CashierColors.muted),
    selectedLabelTextStyle: cashierText(13),
    unselectedLabelTextStyle: cashierText(13, color: CashierColors.muted),
    selectedIndex: _page,
    onDestinationSelected: (page) => setState(() => _page = page),
    destinations: [
      for (final (index, (icon, active, label)) in _sections.indexed)
        NavigationRailDestination(
          icon: _sectionIcon(index, icon),
          selectedIcon: _sectionIcon(index, active),
          label: Text(label),
        ),
    ],
  );

  bool _split(BuildContext context) =>
      MediaQuery.sizeOf(context).width >= _splitWidth;

  CashierOrder? get _openOrder =>
      _controller.orders.where((order) => order.id == _openId).firstOrNull;

  /// The oldest new order that is not already open.
  CashierOrder? get _arrivedOrder => _controller
      .ordersIn(CashierStage.received)
      .where((order) => _arrived.contains(order.id) && order.id != _openId)
      .firstOrNull;

  /// A new order, above whatever the cashier is doing. On the list itself it
  /// is already in sight.
  Widget _arrival() {
    final order = _arrivedOrder;
    if (order == null) return const SizedBox.shrink();
    return Material(
      key: const ValueKey('cashier-arrival'),
      color: CashierColors.ink,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(16, 8, 8, 8),
          child: Row(
            children: [
              Expanded(
                child: Semantics(
                  liveRegion: true,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'طلب جديد \u2066#${order.shortNumber}\u2069',
                        style: cashierText(
                          16,
                          color: Colors.white,
                          weight: FontWeight.w800,
                        ),
                      ),
                      Text(
                        orderSummary(order),
                        style: cashierText(13, color: const Color(0xFFCBD5E1)),
                      ),
                    ],
                  ),
                ),
              ),
              FilledButton(
                key: const ValueKey('cashier-arrival-open'),
                style: FilledButton.styleFrom(
                  backgroundColor: CashierColors.orange,
                  minimumSize: const Size(72, 48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onPressed: () => _open(order),
                child: Text(
                  'افتحه',
                  style: cashierText(
                    16,
                    color: Colors.white,
                    weight: FontWeight.w800,
                  ),
                ),
              ),
              IconButton(
                tooltip: 'بعدين',
                constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                onPressed: () => setState(() => _arrived.remove(order.id)),
                icon: const Icon(Icons.close_rounded, color: Colors.white),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _order(CashierOrder order, {required bool beside}) {
    final next = _after(order);
    return CashierOrderPage(
      // A new page for each order, so it opens at its top.
      key: ValueKey('cashier-page-${order.id}'),
      order: order,
      step: _stepOf(order),
      busy: _controller.isBusy(order.id),
      collected: _collected[order.id] ?? const {},
      onToggleItem: (index) => _toggleItem(order, index),
      onPrint: order.stage == CashierStage.received
          ? null
          : (ticket) => _print(order, ticket),
      locateCourier: () => _controller.service.courierPosition(order.id),
      next: beside ? null : next,
      onNext: next == null ? null : () => _open(next),
      onClose: beside ? null : () => _open(null),
    );
  }

  Widget _orders() {
    final open = _openOrder;
    if (!_split(context)) {
      return open == null ? _queue() : _order(open, beside: false);
    }
    final shown = open ?? QueueGroup.sorted(_controller.orders).firstOrNull;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(width: 380, child: _queue(openId: shown?.id)),
        const VerticalDivider(width: 1, color: CashierColors.line),
        Expanded(
          child: shown == null
              ? const SizedBox.shrink()
              : _order(shown, beside: true),
        ),
      ],
    );
  }

  Widget _queue({String? openId}) => Scaffold(
    backgroundColor: CashierColors.canvas,
    appBar: AppBar(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.white,
      titleSpacing: 16,
      title: Text(
        widget.profile.storeName,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: cashierText(18, weight: FontWeight.w800),
      ),
      actions: [
        IconButton(
          tooltip: 'تحديث',
          onPressed: _controller.refresh,
          icon: const Icon(Icons.refresh_rounded),
        ),
        const SizedBox(width: 4),
      ],
    ),
    body: _ordersBody(openId),
  );

  Widget _ordersBody(String? openId) {
    if (!_controller.loaded) {
      if (_controller.error != null) {
        return Center(
          child: _Message(
            icon: Icons.wifi_off_rounded,
            text: _controller.error!,
            action: ('إعادة المحاولة', _controller.refresh),
          ),
        );
      }
      return const Center(
        child: CircularProgressIndicator(color: CashierColors.orange),
      );
    }
    return Column(
      children: [
        if (_controller.error != null)
          _Outdated(problem: _controller.error!, onRetry: _controller.refresh),
        Expanded(
          child: CashierQueue(
            orders: _controller.orders,
            stepOf: _stepOf,
            isBusy: _controller.isBusy,
            onOpen: _open,
            onRefresh: _controller.refresh,
            openId: openId,
            collected: _collected,
          ),
        ),
      ],
    );
  }
}

/// The last refresh failed: what is on screen may be old.
class _Outdated extends StatelessWidget {
  const _Outdated({required this.problem, required this.onRetry});
  final String problem;
  final Future<void> Function() onRetry;

  @override
  Widget build(BuildContext context) => Material(
    color: CashierColors.redSoft,
    child: Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(16, 4, 4, 4),
      child: Row(
        children: [
          const Icon(
            Icons.sync_problem_rounded,
            size: 20,
            color: CashierColors.red,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'الطلبات دي مش محدّثة. $problem',
              style: cashierText(13, color: CashierColors.red),
            ),
          ),
          TextButton(
            style: TextButton.styleFrom(minimumSize: const Size(48, 48)),
            onPressed: onRetry,
            child: Text(
              'حاول تاني',
              style: cashierText(14, color: CashierColors.red),
            ),
          ),
        ],
      ),
    ),
  );
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.text, this.action});
  final IconData icon;
  final String text;
  final (String, Future<void> Function())? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 44, color: const Color(0xFF9CA3AF)),
          const SizedBox(height: 10),
          Text(
            text,
            textAlign: TextAlign.center,
            style: cashierText(14, color: CashierColors.muted),
          ),
          if (action != null) ...[
            const SizedBox(height: 14),
            OutlinedButton(
              onPressed: action!.$2,
              child: Text(action!.$1, style: cashierText(14)),
            ),
          ],
        ],
      ),
    );
  }
}
