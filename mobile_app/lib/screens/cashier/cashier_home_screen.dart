import 'dart:async';
import 'dart:io' show Platform;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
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

  /// Items the cashier said are not in the store, for each order, until the
  /// administration is told.
  final Map<String, Set<int>> _missing = {};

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
    unawaited(_firstTour());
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
    final items = _missing.putIfAbsent(order.id, () => {});
    if (!items.remove(index)) items.add(index);
  });

  /// Says how a step ended, clear of an open order's button at the bottom.
  void _say(String message, {bool done = true, MessageKind? kind}) =>
      showAppMessage(
        _inner.currentContext ?? context,
        message,
        kind: kind ?? (done ? MessageKind.done : MessageKind.problem),
        above: _page == 0 && (_openOrder != null || _split(context)) ? 80 : 0,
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

  void _openSection(int section) {
    final closes = _openOrder != null && !_split(context);
    if (closes) {
      setState(() {
        _openId = null;
        _behind = null;
      });
      // Back to the list the order was opened from.
      if (section == 0 && _page == 0) return;
    }
    _goTo(section == 0 ? 0 : _workTab + section - 1);
  }

  void _openNotification(String orderId) {
    final order = _controller.orders
        .where((order) => order.id == orderId)
        .firstOrNull;
    if (order != null) return _open(order);
    _say(
      'انتهى هذا الطلب ولم يعد ضمن الطلبات الجارية.',
      kind: MessageKind.info,
    );
  }

  /// What the cashier does next with [order]; null while others act.
  OrderStep? _stepOf(CashierOrder order) => switch (order.stage) {
    // Nothing moves until the administration answers.
    _ when order.issueOpen => null,
    CashierStage.received ||
    CashierStage.preparing when _missing[order.id]?.isNotEmpty ?? false => (
      label: 'إبلاغ الإدارة (${_missing[order.id]!.length} غير متوفر)',
      color: Palette.danger,
      run: () => _reportMissing(order),
    ),
    CashierStage.received when order.paymentReady => (
      label: 'الكل متوفر، قبول',
      color: Palette.primary,
      run: () => _advance(order, CashierStage.preparing),
    ),
    CashierStage.preparing => (
      label: 'الطلب جاهز',
      color: Palette.success,
      run: () => _advance(order, CashierStage.ready),
    ),
    CashierStage.ready when order.courierName.isNotEmpty => (
      label: 'تسليم للمندوب بالرمز',
      color: Palette.ink,
      run: () => _handOver(order),
    ),
    CashierStage.ready when order.paymentReady => (
      label: 'اختيار مندوب',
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
          ? 'أُرسل البون إلى حاسوب المتجر.'
          : 'أُرسلت الفاتورة إلى حاسوب المتجر.',
    );
  }

  Future<void> _advance(CashierOrder order, CashierStage next) async {
    setState(() => _arrived.remove(order.id));
    final problem = await _controller.advance(order, next);
    if (!mounted) return;
    if (problem != null) return _say(problem, done: false);
    setState(() => _missing.remove(order.id));
    _say(
      next == CashierStage.ready
          ? 'الطلب جاهز، وتم إبلاغ المناديب.'
          : 'تم قبول الطلب، والتجهيز لدى المطبخ.',
    );
  }

  Future<void> _reportMissing(CashierOrder order) async {
    final problem = await _controller.reportMissing(
      order,
      _missing[order.id] ?? const {},
    );
    if (!mounted) return;
    if (problem != null) return _say(problem, done: false);
    setState(() => _missing.remove(order.id));
    _say('تم إبلاغ الإدارة، والطلب بانتظار ردها.');
  }

  Future<void> _pickCourier(CashierOrder order) async {
    await Navigator.of(context).push(
      MaterialPageRoute<bool>(
        builder: (_) => CourierPickerScreen(
          order: order,
          storeLogo: widget.profile.storeLogo,
          dock: (page) => ListenableBuilder(
            listenable: _controller,
            builder: (_, _) => _dock((section) {
              Navigator.of(page).pop(true);
              _openSection(section);
            }),
          ),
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
    _say('تم تسليم الطلب للمندوب.');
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
      onShowTour: () {
        _goTo(0);
        WidgetsBinding.instance.addPostFrameCallback((_) => _showTour());
      },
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
            bottomNavigationBar: wide ? null : _dock(_openSection),
            body: Column(
              children: [
                AnimatedSize(
                  duration: context.motion(240),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.bottomCenter,
                  child: _arrival(),
                ),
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
                              Expanded(child: _stack()),
                            ],
                          )
                        : _stack(),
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
  Widget _stack() {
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
                              : NotificationListener<ScrollNotification>(
                                  onNotification: tab == 0 ? _onScroll : null,
                                  child: _ordersBody(
                                    page: QueuePage.values[tab],
                                  ),
                                ),
                        ),
                ),
              ),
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
    final size = MediaQuery.sizeOf(context);
    final list = _page == 0 && !_split(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Material(
            color: RideHero.color,
            child: SafeArea(
              bottom: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsetsDirectional.fromSTEB(
                      Gap.l,
                      Gap.s,
                      Gap.l,
                      Gap.s,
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
                                style: AppType.work.title(
                                  color: Palette.surface,
                                ),
                              ),
                              Text(
                                name.isEmpty ? 'الكاشير' : 'الكاشير: $name',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppType.work.note(color: Palette.line),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: Gap.s),
                        // A narrow phone keeps its guide in the account.
                        if (size.width >= 360) ...[
                          RideHeroButton(
                            key: const ValueKey('cashier-help'),
                            icon: AppIcons.circleHelp,
                            label: 'شرح التطبيق',
                            onPressed: _showTour,
                          ),
                          const SizedBox(width: Gap.s),
                        ],
                        Material(
                          color: Palette.surface,
                          shape: const CircleBorder(),
                          child: NotificationBell(onOrder: _openNotification),
                        ),
                        const SizedBox(width: Gap.s),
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
                            radius: 22,
                          ),
                        ),
                      ],
                    ),
                  ),
                  // The stages and the other pages need the room.
                  AnimatedSize(
                    duration: context.motion(220),
                    alignment: Alignment.topCenter,
                    child: list && _tab == 0 && !_scrolled && size.height >= 600
                        ? _hero()
                        : const SizedBox(width: double.infinity),
                  ),
                ],
              ),
            ),
          ),
          if (list)
            ColoredBox(
              key: const ValueKey('cashier-stages'),
              color: Palette.surface,
              child: AppTabs(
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
            ),
          const Divider(height: 1, color: Palette.line),
        ],
      ),
    );
  }

  Widget _hero() {
    final yours = QueueGroup.sorted(
      _controller.orders,
    ).where((order) => QueueGroup.of(order) == QueueGroup.yours);
    final oldest = yours.isEmpty
        ? null
        : yours
              .map((order) => order.createdAt)
              .reduce((a, b) => a.isBefore(b) ? a : b);
    return StoreHero(
      key: const ValueKey('cashier-hero'),
      count: yours.length,
      label: 'طلبات تحتاج إليك',
      note: oldest == null
          ? 'لا يوجد طلب ينتظرك'
          : 'أقدمها ${timeAgo(DateTime.now().difference(oldest))}',
    );
  }

  static final bool _underTest =
      !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');
  static const _tourKey = 'cashier_tour_shown_v1';
  bool _touring = false;

  /// Going down the list gives it the room of the number above it.
  bool _scrolled = false;

  bool _onScroll(ScrollNotification scroll) {
    final at = scroll.metrics;
    if (at.axis != Axis.vertical) return false;
    final down = _scrolled
        ? at.pixels > 0
        : at.pixels > 24 && at.maxScrollExtent > 200;
    if (down != _scrolled) setState(() => _scrolled = down);
    return false;
  }

  /// The first time the app is opened, when no order waits for an answer.
  Future<void> _firstTour() async {
    if (_underTest) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getBool(_tourKey) ?? false) return;
      await Future<void>.delayed(const Duration(seconds: 2));
      if (!mounted ||
          _tab != 0 ||
          _openId != null ||
          _waiting(0) > 0 ||
          !(ModalRoute.of(context)?.isCurrent ?? false)) {
        return;
      }
      await prefs.setBool(_tourKey, true);
      await _showTour();
    } catch (_) {
      // The guide stays behind its button.
    }
  }

  Future<void> _showTour() async {
    final root = _inner.currentContext;
    if (_touring || root == null) return;
    _touring = true;
    if (_scrolled) {
      setState(() => _scrolled = false);
      await WidgetsBinding.instance.endOfFrame;
      if (!root.mounted) return;
    }
    await showAppTour(root, const [
      (
        title: 'الطلبات التي تحتاج إليك',
        text:
            'عدد الطلبات التي تنتظر خطوة منك الآن: قبول طلب جديد، أو اختيار '
            'مندوب لطلب جاهز.',
        target: ValueKey('cashier-hero'),
      ),
      (
        title: 'مراحل الطلب',
        text:
            'اسحب يمينًا ويسارًا للتنقل بين الجديد وقيد التجهيز والجاهز وما '
            'خرج مع المندوب.',
        target: ValueKey('cashier-stages'),
      ),
      (
        title: 'الإشعارات',
        text: 'الطلبات الجديدة وردود الإدارة.',
        target: ValueKey('notification-bell'),
      ),
      (
        title: 'سجل العمل',
        text: 'الطلبات التي عملت عليها وقيمتها ومتوسط وقت التجهيز.',
        target: ValueKey('cashier-section-1'),
      ),
      (
        title: 'حسابي',
        text:
            'بياناتك وصوت التنبيه والاتصال بسنجوب. وتجد هنا شرح التطبيق في '
            'أي وقت.',
        target: ValueKey('cashier-section-2'),
      ),
    ]);
    _touring = false;
  }

  static const _sections = [
    (AppIcons.receiptText, 'الطلبات'),
    (AppIcons.clipboardCheck, 'سجل العمل'),
    (AppIcons.user, 'حسابي'),
  ];

  /// What needs the cashier stays in sight from every section.
  int _waiting(int section) => section != 0
      ? 0
      : _controller.orders
            .where((order) => QueueGroup.of(order) == QueueGroup.yours)
            .length;

  Widget _dock(ValueChanged<int> onSelect) => AppDock(
    keyName: 'cashier-section',
    selected: _page,
    onSelect: onSelect,
    items: [
      for (final (index, (icon, label)) in _sections.indexed)
        (icon: icon, label: label, count: _waiting(index)),
    ],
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
      for (final (index, (icon, label)) in _sections.indexed)
        NavigationRailDestination(
          icon: AppCount(_waiting(index), child: Icon(icon)),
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
    if (order == null) return const SizedBox(width: double.infinity);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Material(
        key: const ValueKey('cashier-arrival'),
        color: Palette.primarySoft,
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
                          style: AppType.work.title(),
                        ),
                        Text(
                          orderSummary(order),
                          style: AppType.work.note(color: Palette.body),
                        ),
                      ],
                    ),
                  ),
                ),
                AppButton(
                  'عرض الطلب',
                  key: const ValueKey('cashier-arrival-open'),
                  onPressed: () => _open(order),
                ),
                AppIconButton(
                  tooltip: 'لاحقًا',
                  icon: AppIcons.x,
                  color: Palette.ink,
                  onPressed: () => setState(() => _arrived.remove(order.id)),
                ),
              ],
            ),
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
      missing: _missing[order.id] ?? const {},
      onToggleItem: (index) => _toggleItem(order, index),
      onPrint: (ticket) => _print(order, ticket),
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
                icon: AppIcons.wifiOff,
                title: problem,
                action: 'إعادة المحاولة',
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
          const Icon(AppIcons.refreshCwOff, size: 20, color: Palette.danger),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'هذه الطلبات غير محدّثة. $problem',
              style: AppType.work.note(color: Palette.danger),
            ),
          ),
          AppButton.quiet(
            'إعادة المحاولة',
            color: Palette.danger,
            onPressed: onRetry,
          ),
        ],
      ),
    ),
  );
}
