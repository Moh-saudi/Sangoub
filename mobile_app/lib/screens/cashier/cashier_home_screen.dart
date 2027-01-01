import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_alerts.dart';
import '../../core/services/cashier_service.dart';
import '../../core/utils/arabic_time.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cashier_controller.dart';
import '../../providers/courier_picker_controller.dart';
import '../../providers/notification_inbox_provider.dart';
import '../../widgets/notification_bell.dart';
import '../merchant/merchant_account_screen.dart';
import 'cashier_account_screen.dart';
import 'cashier_order_page.dart';
import 'cashier_order_parts.dart';
import 'cashier_queue.dart';
import '../../design/design.dart';
import 'cashier_profile_sheet.dart' show CashierAvatar;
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

  /// The open page: the stages of the orders, then the work log, then the
  /// account. They lie beside each other and are swiped between.
  int _tab = 0;
  late final PageController _pages = PageController(
    // Back from a wide layout: the pages start again where they were.
    onAttach: (_) => WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_pages.hasClients && _pages.page?.round() != _tab) {
        _pages.jumpToPage(_tab);
      }
    }),
  );

  static final _workTab = QueuePage.values.length;
  static final _accountTab = _workTab + 1;

  /// 0 the orders, 1 the work log, 2 the account.
  int get _page => _tab < _workTab ? 0 : _tab - _workTab + 1;

  /// What shows behind an open order while it is swiped away.
  SwipeSide? _behind;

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
      if (mounted) {
        setState(() => _arrived.add(order.id));
        context.read<NotificationInboxProvider?>()?.invalidate();
      }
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

  /// Says how a step ended, clear of the buttons at the bottom.
  void _say(String message, {bool done = true}) => showAppMessage(
    _inner.currentContext ?? context,
    message,
    kind: done ? MessageKind.done : MessageKind.problem,
    above: 80,
  );

  /// Inside the design, where dialogs and messages take their text from.
  final _inner = GlobalKey();

  void _open(CashierOrder? order) => setState(() {
    if (_page != 0) _goTo(0);
    _openId = order?.id;
    _behind = null;
    _arrived.remove(order?.id);
  });

  /// Turns to a page: slides to the one beside it, jumps to a far one.
  void _goTo(int tab) {
    if (_split(context) || !_pages.hasClients) {
      setState(() => _tab = tab);
      return;
    }
    if ((tab - _tab).abs() == 1) {
      _pages.animateToPage(
        tab,
        duration: context.motion(260),
        curve: Curves.easeOutCubic,
      );
    } else {
      _pages.jumpToPage(tab);
    }
  }

  void _openSection(int section) =>
      _goTo(section == 0 ? 0 : _workTab + section - 1);

  void _openNotification(String orderId) {
    final order = _controller.orders
        .where((order) => order.id == orderId)
        .firstOrNull;
    if (order != null) return _open(order);
    showAppMessage(
      _inner.currentContext ?? context,
      'الطلب ده خلص ومش في الطلبات الشغالة.',
      kind: MessageKind.info,
      above: 80,
    );
  }

  /// What the cashier does next with [order]; null while others act.
  OrderStep? _stepOf(CashierOrder order) => switch (order.stage) {
    CashierStage.received when order.paymentReady => (
      label: 'اقبل وابدأ التحضير',
      color: Palette.primary,
      run: () => _advance(order, CashierStage.preparing),
    ),
    CashierStage.preparing => (
      label: 'الطلب جاهز',
      color: Palette.success,
      run: () => _advance(order, CashierStage.ready),
    ),
    CashierStage.ready when order.courierName.isNotEmpty => (
      label: 'سلّم للمندوب بالكود',
      color: Palette.ink,
      run: () => _handOver(order),
    ),
    CashierStage.ready when order.paymentReady => (
      label: 'اختار مندوب',
      color: Palette.primary,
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
    return askApp(
      _inner.currentContext ?? context,
      title:
          'لسه ${arabicCount(left, one: 'صنف واحد', two: 'صنفين', few: 'أصناف', many: 'صنف')} من غير علامة',
      text: 'لو الطلب جاهز هنبلّغ المناديب دلوقتي.',
      yes: 'الطلب جاهز',
      no: 'أكمّل التحضير',
      color: Palette.success,
    );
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
          storeLogo: widget.profile.storeLogo,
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
    final done = await showAppDialog<bool>(
      _inner.currentContext ?? context,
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
    _pages.dispose();
    super.dispose();
  }

  /// From this width an open order stands beside the list.
  static const _splitWidth = 840.0;

  /// From this width the sections move from the bottom to the side.
  static const _railWidth = 600.0;

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= _railWidth;
    return DesignScope(
      type: AppType.work,
      child: PopScope(
        key: _inner,
        canPop: _tab == 0 && (_openId == null || _split(context)),
        onPopInvokedWithResult: (popped, _) {
          if (popped) return;
          if (_openOrder != null && !_split(context)) {
            _open(null);
          } else {
            _openId = null;
            _goTo(0);
          }
        },
        child: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) => Scaffold(
            backgroundColor: Palette.canvas,
            body: Column(
              children: [
                _arrival(),
                Expanded(
                  child: MediaQuery.removePadding(
                    context: context,
                    removeTop: _arrivedOrder != null,
                    child: wide
                        ? Row(
                            children: [
                              SafeArea(child: _rail()),
                              const VerticalDivider(
                                width: 1,
                                color: Palette.line,
                              ),
                              Expanded(child: _stack(bar: false)),
                            ],
                          )
                        : _stack(bar: true),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// The pages, and on a phone the open order above them: swiping it away
  /// shows the list it came from, or the order that comes next.
  Widget _stack({required bool bar}) {
    final order = _split(context) ? null : _openOrder;
    final next = order == null ? null : _after(order);
    return Stack(
      fit: StackFit.expand,
      children: [
        Offstage(
          offstage: order != null && _behind != SwipeSide.back,
          child: Column(
            children: [
              _header(),
              Expanded(
                child: MediaQuery.removePadding(
                  context: context,
                  removeTop: true,
                  removeBottom: bar,
                  child: _split(context)
                      ? switch (_page) {
                          1 => _work(),
                          2 => _account(),
                          _ => _orders(),
                        }
                      : PageView.builder(
                          controller: _pages,
                          onPageChanged: (tab) => setState(() => _tab = tab),
                          itemCount: _accountTab + 1,
                          itemBuilder: (_, tab) => tab == _accountTab
                              ? _account()
                              : tab == _workTab
                              ? _work()
                              : _ordersBody(page: QueuePage.values[tab]),
                        ),
                ),
              ),
              if (bar) _bar(),
            ],
          ),
        ),
        if (next != null && _behind == SwipeSide.forward)
          ExcludeSemantics(
            child: IgnorePointer(child: _order(next, beside: false)),
          ),
        if (order != null)
          AppSwipe(
            key: ValueKey('cashier-swipe-${order.id}'),
            onBack: () => _open(null),
            onForward: next == null ? null : () => _open(next),
            onReveal: (side) => setState(() => _behind = side),
            child: _order(order, beside: false),
          ),
      ],
    );
  }

  /// The store and its cashier, and what was said to them: the same on every
  /// page.
  Widget _header() {
    final user = context.watch<AuthProvider?>()?.currentUser;
    final name = user?.name.trim() ?? '';
    return Material(
      color: Palette.surface,
      child: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(
                Gap.l,
                Gap.s,
                Gap.s,
                Gap.xs,
              ),
              child: Row(
                children: [
                  StoreLogo(url: widget.profile.storeLogo),
                  const SizedBox(width: Gap.m),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.profile.storeName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppType.work.title(),
                        ),
                        Text(
                          name.isEmpty ? 'الكاشير' : 'الكاشير: $name',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppType.work.note(),
                        ),
                      ],
                    ),
                  ),
                  NotificationBell(onOrder: _openNotification),
                  IconButton(
                    key: const ValueKey('cashier-header-account'),
                    tooltip: 'حسابي',
                    constraints: const BoxConstraints(
                      minWidth: Tall.normal,
                      minHeight: Tall.normal,
                    ),
                    padding: EdgeInsets.zero,
                    onPressed: () => _goTo(_accountTab),
                    icon: CashierAvatar(
                      name: name,
                      url: user?.avatarUrl,
                      radius: 20,
                    ),
                  ),
                ],
              ),
            ),
            if (_page == 0 && !_split(context))
              AppTabs(
                selected: _tab,
                onSelect: _goTo,
                tabs: [
                  for (final page in QueuePage.values)
                    (
                      page.title,
                      page == QueuePage.all
                          ? null
                          : _controller.orders.where(page.has).length,
                    ),
                ],
              ),
            const Divider(height: 1, color: Palette.line),
          ],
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
      backgroundColor: Palette.danger,
      label: Text(
        '$waiting',
        style: AppType.work.note(color: Palette.surface).copyWith(height: 1.2),
      ),
      child: Icon(icon),
    );
  }

  Widget _bar() => NavigationBarTheme(
    data: NavigationBarThemeData(
      labelTextStyle: WidgetStatePropertyAll(
        AppType.work.note(color: Palette.ink),
      ),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(
          color: states.contains(WidgetState.selected)
              ? Palette.primaryText
              : Palette.muted,
        ),
      ),
    ),
    child: NavigationBar(
      backgroundColor: Palette.surface,
      surfaceTintColor: Palette.surface,
      indicatorColor: Palette.primarySoft,
      selectedIndex: _page,
      onDestinationSelected: _openSection,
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
    backgroundColor: Palette.canvas,
    indicatorColor: Palette.primarySoft,
    labelType: NavigationRailLabelType.all,
    selectedIconTheme: const IconThemeData(color: Palette.primaryText),
    unselectedIconTheme: const IconThemeData(color: Palette.muted),
    selectedLabelTextStyle: AppType.work.note(color: Palette.ink),
    unselectedLabelTextStyle: AppType.work.note(),
    selectedIndex: _page,
    onDestinationSelected: _openSection,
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
      color: Palette.ink,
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
                        style: AppType.work.body(
                          color: Palette.surface,
                          strong: true,
                        ),
                      ),
                      Text(
                        orderSummary(order),
                        style: AppType.work.note(color: Palette.line),
                      ),
                    ],
                  ),
                ),
              ),
              AppButton(
                'افتحه',
                key: const ValueKey('cashier-arrival-open'),
                onPressed: () => _open(order),
              ),
              AppIconButton(
                tooltip: 'بعدين',
                icon: Icons.close_rounded,
                color: Palette.surface,
                onPressed: () => setState(() => _arrived.remove(order.id)),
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
      storeLogo: widget.profile.storeLogo,
      trailing: beside ? null : NotificationBell(onOrder: _openNotification),
      locateCourier: () => _controller.service.courierPosition(order.id),
      next: beside ? null : next,
      onNext: next == null ? null : () => _open(next),
      onClose: beside ? null : () => _open(null),
    );
  }

  /// The list with the open order beside it, on a wide screen.
  Widget _orders() {
    final shown =
        _openOrder ?? QueueGroup.sorted(_controller.orders).firstOrNull;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(width: 380, child: _ordersBody(openId: shown?.id)),
        const VerticalDivider(width: 1, color: Palette.line),
        Expanded(
          child: shown == null
              ? const SizedBox.shrink()
              : _order(shown, beside: true),
        ),
      ],
    );
  }

  Widget _ordersBody({QueuePage page = QueuePage.all, String? openId}) {
    final problem = _controller.error;
    if (!_controller.loaded) {
      return problem == null
          ? const AppLoading()
          : Center(
              child: AppNotice(
                icon: Icons.wifi_off_rounded,
                title: problem,
                action: 'حاول تاني',
                onAction: _controller.refresh,
              ),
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
            page: page,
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
    color: Palette.dangerSoft,
    child: Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(16, 4, 4, 4),
      child: Row(
        children: [
          const Icon(
            Icons.sync_problem_rounded,
            size: 20,
            color: Palette.danger,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'الطلبات دي مش محدّثة. $problem',
              style: AppType.work.note(color: Palette.danger),
            ),
          ),
          AppButton.quiet(
            'حاول تاني',
            color: Palette.danger,
            onPressed: onRetry,
          ),
        ],
      ),
    ),
  );
}
