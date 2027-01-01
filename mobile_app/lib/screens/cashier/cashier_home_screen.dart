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
import 'cashier_courier_tracker.dart';
import 'cashier_order_card.dart';
import 'cashier_style.dart';
import 'cashier_work_screen.dart';
import 'courier_picker_screen.dart';

/// The store's orders for a cashier: new ones ring, then each moves from
/// "new" to "preparing" to "ready" until a courier takes it.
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
    with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  late final CashierController _controller;
  late final TabController _stages;
  AudioPlayer? _player;

  /// 0 the orders, 1 the work log, 2 the account.
  int _page = 0;

  /// Items ticked while preparing, for each order, until the app closes.
  final Map<String, Set<int>> _collected = {};

  static const _tabs = [
    (CashierStage.received, 'جديدة'),
    (CashierStage.preparing, 'بتتحضّر'),
    (CashierStage.ready, 'جاهزة'),
    (CashierStage.withCourier, 'مع المندوب'),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Made here, not on first use: the tablet board never uses it.
    _stages = TabController(length: _tabs.length, vsync: this);
    _controller =
        widget.controller ?? CashierController(storeId: widget.profile.storeId);
    _controller.onNewOrder = (_) => unawaited(_ring());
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

  /// Says how a step ended. [stage] offers to go where the order went.
  void _say(String message, {bool done = true, CashierStage? stage}) {
    final tab = _tabs.indexWhere((tab) => tab.$1 == stage);
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          persist: false,
          backgroundColor: done ? CashierColors.green : CashierColors.red,
          content: Text(message, style: cashierText(14, color: Colors.white)),
          action: tab < 0
              ? null
              : SnackBarAction(
                  label: 'شوفه',
                  textColor: Colors.white,
                  onPressed: () {
                    if (!mounted) return;
                    setState(() => _page = 0);
                    _stages.animateTo(tab);
                  },
                ),
        ),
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
    final problem = await _controller.advance(order, next);
    if (!mounted) return;
    if (problem != null) return _say(problem, done: false);
    if (next == CashierStage.ready) _collected.remove(order.id);
    _say(
      next == CashierStage.ready
          ? 'الطلب #${order.orderNumber} جاهز، وبلّغنا المناديب.'
          : 'بدأ تحضير الطلب #${order.orderNumber}.',
      stage: next,
    );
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
    _say(
      'اتسلّم الطلب #${order.orderNumber} للمندوب.',
      stage: CashierStage.withCourier,
    );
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
    _stages.dispose();
    _player?.dispose();
    super.dispose();
  }

  /// From this width the four stages stand side by side.
  static const _boardWidth = 960.0;

  /// From this width the sections move from the bottom to the side.
  static const _railWidth = 600.0;

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= _railWidth;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: PopScope(
        canPop: _page == 0,
        onPopInvokedWithResult: (popped, _) {
          if (!popped) setState(() => _page = 0);
        },
        child: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) {
            final page = switch (_page) {
              1 => _work(),
              2 => _account(),
              _ => _orders(),
            };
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
              bottomNavigationBar: wide ? null : _bar(),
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

  /// New orders stay in sight from every section.
  Widget _sectionIcon(int index, IconData icon) {
    final waiting = _controller.ordersIn(CashierStage.received).length;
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

  Widget _list(CashierStage stage) => _OrderList(
    orders: _controller.ordersIn(stage),
    stage: stage,
    busy: _controller.isBusy,
    collected: _collected,
    onToggleItem: _toggleItem,
    onAdvance: _advance,
    onHandOver: _handOver,
    onPickCourier: _pickCourier,
    onLocateCourier: (order) => _controller.service.courierPosition(order.id),
    onRefresh: _controller.refresh,
  );

  Widget _orders() => LayoutBuilder(
    builder: (context, size) {
      final board = size.maxWidth >= _boardWidth;
      return Scaffold(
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
          bottom: board
              ? null
              : TabBar(
                  controller: _stages,
                  labelPadding: const EdgeInsets.symmetric(horizontal: 4),
                  indicatorColor: CashierColors.orange,
                  indicatorSize: TabBarIndicatorSize.tab,
                  dividerColor: CashierColors.line,
                  labelColor: CashierColors.orangeText,
                  unselectedLabelColor: CashierColors.muted,
                  tabs: [
                    for (final (stage, label) in _tabs)
                      Tab(height: 64, child: _stageLabel(stage, label)),
                  ],
                ),
        ),
        body: _ordersBody(board),
      );
    },
  );

  /// The count over the name, so the four stages always fit the width.
  Widget _stageLabel(CashierStage stage, String label) {
    final count = _controller.ordersIn(stage).length;
    return FittedBox(
      fit: BoxFit.scaleDown,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          // The colour comes from the bar: selected or not.
          Text(
            _controller.loaded ? '$count' : ' ',
            key: ValueKey('cashier-count-${stage.name}'),
            style: cashierText(
              20,
              weight: FontWeight.w900,
              color: count == 0
                  ? const Color(0xFF94A3B8)
                  : stage == CashierStage.received
                  ? CashierColors.orangeText
                  : CashierColors.ink,
            ).copyWith(height: 1.2),
          ),
          Builder(
            builder: (context) => Text(
              label,
              style: cashierText(
                14,
                color: DefaultTextStyle.of(context).style.color!,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _ordersBody(bool board) {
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
          child: board
              ? Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final (stage, label) in _tabs)
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Padding(
                              padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
                              child: Text(
                                '$label (${_controller.ordersIn(stage).length})',
                                style: cashierText(16, weight: FontWeight.w800),
                              ),
                            ),
                            Expanded(child: _list(stage)),
                          ],
                        ),
                      ),
                  ],
                )
              : TabBarView(
                  controller: _stages,
                  children: [for (final (stage, _) in _tabs) _list(stage)],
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

class _OrderList extends StatelessWidget {
  const _OrderList({
    required this.orders,
    required this.stage,
    required this.busy,
    required this.onAdvance,
    required this.onHandOver,
    required this.onPickCourier,
    required this.onRefresh,
    required this.collected,
    required this.onToggleItem,
    this.onLocateCourier,
  });

  final List<CashierOrder> orders;
  final CashierStage stage;
  final bool Function(String orderId) busy;
  final Future<void> Function(CashierOrder, CashierStage) onAdvance;
  final Future<void> Function(CashierOrder) onHandOver;
  final Future<void> Function(CashierOrder) onPickCourier;
  final Future<CourierOnTheWay?> Function(CashierOrder)? onLocateCourier;
  final Future<void> Function() onRefresh;
  final Map<String, Set<int>> collected;
  final void Function(CashierOrder, int) onToggleItem;

  static const _empty = {
    CashierStage.received:
        'مفيش طلبات جديدة دلوقتي. أول ما يوصل طلب هتسمع تنبيه.',
    CashierStage.preparing: 'مفيش طلبات بتتحضّر.',
    CashierStage.ready: 'مفيش طلبات مستنية مندوب.',
    CashierStage.withCourier: 'مفيش طلبات مع المناديب دلوقتي.',
  };

  Widget _card(CashierOrder order) => Padding(
    key: ValueKey('cashier-order-${order.id}'),
    padding: const EdgeInsets.only(bottom: 12),
    child: CashierOrderCard(
      order: order,
      busy: busy(order.id),
      collected: collected[order.id] ?? const {},
      onToggleItem: (index) => onToggleItem(order, index),
      onAdvance: (next) => onAdvance(order, next),
      onHandOver: () => onHandOver(order),
      onPickCourier: () => onPickCourier(order),
      locateCourier: onLocateCourier == null
          ? null
          : () => onLocateCourier!(order),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      color: CashierColors.orange,
      onRefresh: onRefresh,
      child: LayoutBuilder(
        builder: (context, size) => ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 32),
          children: [
            if (orders.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 80),
                child: _Message(
                  icon: Icons.receipt_long_rounded,
                  text: _empty[stage]!,
                ),
              )
            else if (size.maxWidth >= 600)
              // Two columns on a tablet; the longest waiting comes first.
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (var column = 0; column < 2; column++) ...[
                    if (column > 0) const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        children: [
                          for (var i = column; i < orders.length; i += 2)
                            _card(orders[i]),
                        ],
                      ),
                    ),
                  ],
                ],
              )
            else
              for (final order in orders) _card(order),
          ],
        ),
      ),
    );
  }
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
