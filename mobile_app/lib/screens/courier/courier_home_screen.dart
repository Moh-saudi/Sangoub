import 'dart:async';
import 'dart:io' show Platform;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:latlong2/latlong.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/services/courier_profile.dart';
import '../../core/services/courier_service.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/volt_service.dart';
import '../../design/design.dart';
import '../../models/notification_destination.dart';
import '../../models/notification_tap.dart';
import '../../providers/auth_provider.dart';
import '../../providers/courier_controller.dart';
import '../../widgets/courier_photo.dart';
import '../../widgets/notification_bell.dart';
import '../client/notification_navigation.dart';
import 'courier_earnings_tab.dart';
import 'courier_history_tab.dart';
import 'courier_offer_dialog.dart';
import 'courier_order_screen.dart';
import 'courier_profile_tab.dart';
import 'courier_tasks_tab.dart';
import 'courier_ui.dart';

/// The app for a Sangoub courier, with the same pages as the web courier
/// portal: current tasks and nearby requests, finished orders, earnings,
/// and the account.
class CourierHomeScreen extends StatefulWidget {
  const CourierHomeScreen({super.key, this.controller, this.pushStatus});

  /// Tests pass a controller with a fake server.
  final CourierController? controller;

  /// Whether requests reach this phone with the app closed; tests replace it.
  final Future<bool?> Function(String uid)? pushStatus;

  @override
  State<CourierHomeScreen> createState() => CourierHomeScreenState();
}

class CourierHomeScreenState extends State<CourierHomeScreen>
    with WidgetsBindingObserver {
  late final CourierController _controller;
  AudioPlayer? _ring;
  AudioPlayer? _call;
  Timer? _ringWatchdog;
  StreamSubscription<void>? _pushes;
  Set<String>? _knownTasks;
  bool _requestOpen = false;

  /// The request on the screen, and how to close it when it is over.
  CourierDispatchRequest? _openRequest;
  VoidCallback? _closeRequest;
  StreamSubscription<Map<String, dynamic>>? _closedOffers;
  static final bool _underTest =
      !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');
  bool _photoReminderClosed = false;

  /// The open page: home, past orders, earnings, account. They lie beside
  /// each other and are swiped between.
  int _tab = 0;
  final _pages = PageController();
  static const _accountTab = 3;

  /// Inside the design, where dialogs and messages take their text from.
  final _inner = GlobalKey();
  BuildContext get _look => _inner.currentContext ?? context;

  void _say(String text, {MessageKind kind = MessageKind.done}) =>
      showAppMessage(_look, text, kind: kind, type: AppType.work);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _controller =
        widget.controller ??
        CourierController(
          volt: VoltService(),
          profiles: const CourierProfileStore(),
        );
    _controller.onNewRequest = _showRequest;
    _controller.addListener(_watchTasks);
    _controller.addListener(_watchOpenRequest);
    // A courier push in the foreground means work changed: fetch it now
    // instead of waiting for the next poll.
    _pushes = NotificationService.inboxUpdates.listen((_) {
      unawaited(_controller.refreshTasks());
      unawaited(_controller.checkInbox());
    });
    _closedOffers = NotificationService.closedOffers.listen(
      (data) => _controller.closeRequests(
        '${data['requestIds'] ?? ''}'.split(','),
        '${data['dispatchClosed']}',
      ),
    );
    _controller.start();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _checkPush();
      unawaited(_firstTour());
    });
  }

  /// Null until checked, or when the phone cannot tell.
  bool? _pushReady;
  bool _checkingPush = false;

  Future<void> _checkPush({bool openSettings = false}) async {
    if (!mounted || _checkingPush) return;
    final uid = context.read<AuthProvider>().currentUser?.id;
    if (uid == null) return;
    setState(() => _checkingPush = true);
    final check = widget.pushStatus ?? NotificationService.instance.pushReady;
    final ready = await check(uid);
    if (!mounted) return;
    setState(() {
      _pushReady = ready;
      _checkingPush = false;
    });
    if (ready == false && openSettings) await openAppSettings();
  }

  /// Turns notifications back on, also when the courier had stopped them
  /// from the settings, or opens the phone's settings when it refuses.
  Future<void> _enablePush() async {
    final uid = context.read<AuthProvider>().currentUser?.id;
    if (uid != null && widget.pushStatus == null) {
      await NotificationService.instance.setDeviceNotificationsEnabled(
        uid,
        true,
      );
    }
    await _checkPush(openSettings: true);
  }

  Future<bool> _muted() async {
    final uid = context.read<AuthProvider>().currentUser?.id;
    return uid != null && await NotificationService.instance.isMuted(uid);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_controller.refreshTasks());
      unawaited(_controller.refreshMissed());
      if (_pushReady == false) unawaited(_checkPush());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _controller.removeListener(_watchTasks);
    _controller.removeListener(_watchOpenRequest);
    _pages.dispose();
    unawaited(_closedOffers?.cancel());
    unawaited(_pushes?.cancel());
    _ringWatchdog?.cancel();
    _ringWatchdog = null;
    unawaited(_ring?.dispose());
    unawaited(_call?.dispose());
    if (widget.controller == null) _controller.dispose();
    super.dispose();
  }

  /// Plays the courier call once when an order is newly handed to the
  /// courier (by the store, the admin or an accepted request).
  void _watchTasks() {
    if (_controller.loadingTasks) return;
    final ids = {for (final task in _controller.tasks) task.id};
    final known = _knownTasks;
    _knownTasks = ids;
    if (known == null || ids.difference(known).isEmpty) return;
    unawaited(_announceTask());
  }

  Future<void> _announceTask() async {
    unawaited(HapticFeedback.heavyImpact());
    if (_underTest || _requestOpen) return;
    try {
      if (await _muted()) return;
      final player = _call ??= AudioPlayer();
      await player.stop();
      await player.play(AssetSource('sounds/sangoub_courier_call.wav'));
    } catch (_) {
      // The vibration above still tells the courier.
    }
  }

  Future<void> _startRinging() async {
    unawaited(HapticFeedback.heavyImpact());
    if (_underTest) return;
    try {
      if (await _muted() || !_requestOpen) return;
      final player = _ring ??= AudioPlayer();
      await player.setAudioContext(
        AudioContext(
          android: const AudioContextAndroid(
            isSpeakerphoneOn: false,
            stayAwake: true,
            contentType: AndroidContentType.sonification,
            usageType: AndroidUsageType.notificationRingtone,
            audioFocus: AndroidAudioFocus.gain,
          ),
          iOS: AudioContextIOS(
            category: AVAudioSessionCategory.playback,
            options: const {AVAudioSessionOptions.mixWithOthers},
          ),
        ),
      );
      await player.setReleaseMode(ReleaseMode.loop);
      await player.play(AssetSource('sounds/sangoub_courier_call.wav'));
      _ringWatchdog?.cancel();
      _ringWatchdog = Timer.periodic(const Duration(seconds: 2), (_) async {
        if (!_requestOpen || !mounted) {
          _ringWatchdog?.cancel();
          _ringWatchdog = null;
          return;
        }
        unawaited(HapticFeedback.heavyImpact());
        try {
          if (player.state != PlayerState.playing) {
            await player.play(AssetSource('sounds/sangoub_courier_call.wav'));
          }
        } catch (_) {}
      });
    } catch (_) {
      // The vibration above still tells the courier.
    }
  }

  Future<void> _stopRinging() async {
    _ringWatchdog?.cancel();
    _ringWatchdog = null;
    unawaited(NotificationService.instance.stopCourierRing());
    try {
      await _ring?.stop();
    } catch (_) {}
  }

  Future<void> _showRequest(CourierDispatchRequest request) async {
    if (!mounted || _requestOpen) return;
    _requestOpen = true;
    _openRequest = request;
    unawaited(_startRinging());
    final accept = await showAppDialog<bool>(
      _look,
      dismissible: false,
      builder: (dialog) {
        _closeRequest = () => Navigator.of(dialog).pop();
        final live = _controller.lastPosition;
        return CourierOfferDialog(
          request: request,
          here: live == null ? null : LatLng(live.latitude, live.longitude),
        );
      },
    );
    _openRequest = null;
    _closeRequest = null;
    await _stopRinging();
    _requestOpen = false;
    if (!mounted) return;
    final assigned =
        accept != null && await _controller.respond(request, accept);
    if (!mounted) return;
    if (accept == true) {
      _say(
        assigned
            ? 'تم قبول الطلب. توجّه إلى ${request.storeName}.'
            : _controller.error ?? 'لم يعد الطلب متاحًا.',
        kind: assigned ? MessageKind.done : MessageKind.problem,
      );
      if (assigned) _goTo(0);
    }
    if (accept == null) {
      // The request closed by itself. Without a pause, a press meant for it
      // would accept the next one that takes its place.
      await Future<void>.delayed(const Duration(milliseconds: 1500));
      if (!mounted) return;
    }
    // Another request may have arrived while this one was open.
    final next = _controller.requests
        .where((item) => item.id != request.id)
        .firstOrNull;
    if (next != null) unawaited(_showRequest(next));
  }

  /// Closes the request on the screen as soon as it is no longer waiting, and
  /// says why, so no courier presses accept on an order that is gone.
  void _watchOpenRequest() {
    final request = _openRequest;
    final close = _closeRequest;
    if (request == null || close == null || _controller.isWaiting(request.id)) {
      return;
    }
    _openRequest = null;
    _closeRequest = null;
    close();
    if (_controller.hasActiveTask) return;
    _say(switch (_controller.closedReason(request.id)) {
      'taken' => 'قبل مندوب آخر هذا الطلب.',
      'cancelled' => 'أُلغي هذا الطلب.',
      _ => 'لم يعد الطلب متاحًا.',
    }, kind: MessageKind.info);
  }

  Future<void> _signOut() async {
    final confirmed = await askApp(
      _look,
      title: 'تسجيل الخروج؟',
      text: 'لن تصلك طلبات حتى تسجّل الدخول مرة أخرى.',
      yes: 'تسجيل الخروج',
      color: Palette.danger,
    );
    if (!confirmed || !mounted) return;
    await _controller.stop();
    if (!mounted) return;
    await context.read<AuthProvider>().signOut();
  }

  final _history = GlobalKey<CourierHistoryTabState>();

  /// Turns to a page: slides to the one beside it, jumps to a far one.
  void _goTo(int tab) {
    if (tab == _tab || !_pages.hasClients) return;
    if ((tab - _tab).abs() == 1) {
      _pages.animateToPage(
        tab,
        duration: _look.motion(260),
        curve: Curves.easeOutCubic,
      );
    } else {
      _pages.jumpToPage(tab);
    }
  }

  void _turned(int tab) {
    setState(() => _tab = tab);
    // A page opened before keeps its list: fetch again so an order delivered
    // a moment ago shows up without pulling to refresh.
    if (tab == 1) _history.currentState?.reload();
    if (tab == 2) _controller.refreshEarnings();
  }

  Future<void> _openOrder(String orderId) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CourierOrderScreen(
          orderId: orderId,
          controller: _controller,
          dock: _dockAbove,
        ),
      ),
    );
    if (!mounted) return;
    _history.currentState?.reload();
    _controller.refreshEarnings();
  }

  /// Opens what a tapped notification is about: the courier's order, the
  /// store page for an app update, the offers, a store or a product.
  Future<void> openNotification(NotificationTap tap) async {
    if (!mounted) return;
    if (tap.isInbox) return _openNotifications();
    final target = NotificationDestination.resolve(
      tap.screen,
      tap.targetId,
      legacyOrder: true,
    );
    if (target.kind == NotificationDestinationKind.courierTask ||
        target.kind == NotificationDestinationKind.order) {
      // The order or nearby request may have arrived while the app was closed.
      await Future.wait([_controller.refreshTasks(), _controller.checkInbox()]);
      if (!mounted) return;
      _goTo(0);
      final id = target.id;
      if (id != null && _controller.tasks.any((task) => task.id == id)) {
        unawaited(_openOrder(id));
      }
      return;
    }
    await openCustomerNotificationTarget(
      context,
      screen: tap.screen,
      targetId: tap.targetId,
      waitForClose: false,
      expectedOwnerId: tap.ownerId,
    );
  }

  final _bell = GlobalKey();
  final _homeBell = GlobalKey();

  void _openNotifications() {
    final bell = (_tab == 0 ? _homeBell : _bell).currentContext;
    if (bell != null) unawaited(NotificationBell.openIn(bell));
  }

  void _openFromBell(String orderId) {
    if (_controller.tasks.any((task) => task.id == orderId)) {
      _goTo(0);
      unawaited(_openOrder(orderId));
    } else {
      _goTo(1);
    }
  }

  @override
  Widget build(BuildContext context) => DesignScope(
    type: AppType.work,
    child: AnnotatedRegion<SystemUiOverlayStyle>(
      value: _tab == 0 ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      child: PopScope(
        key: _inner,
        canPop: _tab == 0,
        onPopInvokedWithResult: (popped, _) {
          if (!popped) _goTo(0);
        },
        child: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) => Scaffold(
            backgroundColor: Palette.canvas,
            body: Column(
              children: [
                // Home has its own top: the scooter and the day's money.
                AnimatedSize(
                  duration: context.motion(200),
                  alignment: Alignment.bottomCenter,
                  child: _tab == 0
                      ? const SizedBox(width: double.infinity)
                      : _header(),
                ),
                Expanded(
                  child: MediaQuery.removePadding(
                    context: context,
                    removeTop: _tab != 0,
                    child: PageView(
                      controller: _pages,
                      onPageChanged: _turned,
                      children: [
                        CourierTasksTab(
                          controller: _controller,
                          onOpen: _openOrder,
                          reminder: _reminder(),
                          name: _name,
                          onAllTrips: () => _goTo(2),
                          actions: [
                            IconButton(
                              key: const ValueKey('courier-hero-account'),
                              tooltip: 'حسابي',
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(
                                minWidth: Tall.normal,
                                minHeight: Tall.normal,
                              ),
                              onPressed: () => _goTo(_accountTab),
                              icon: CourierPhoto(
                                url: _controller.profile?.avatarUrl,
                              ),
                            ),
                            Material(
                              color: Palette.surface,
                              shape: const CircleBorder(),
                              child: NotificationBell(
                                key: _homeBell,
                                onOrder: _openFromBell,
                                onOther: (tap) =>
                                    unawaited(openNotification(tap)),
                              ),
                            ),
                            RideHeroButton(
                              key: const ValueKey('courier-help'),
                              icon: AppIcons.circleHelp,
                              label: 'شرح التطبيق',
                              onPressed: _showTour,
                            ),
                          ],
                        ),
                        CourierHistoryTab(
                          key: _history,
                          service: _controller.service,
                        ),
                        CourierEarningsTab(
                          controller: _controller,
                          dock: _dockAbove,
                        ),
                        _account(),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            bottomNavigationBar: _dock(_goTo),
          ),
        ),
      ),
    ),
  );

  Widget _account() {
    final user = context.watch<AuthProvider>().currentUser;
    return CourierProfileTab(
      controller: _controller,
      email: user?.email ?? '',
      userId: user?.id,
      onNotifications: _openNotifications,
      onSignOut: _signOut,
      onPushChanged: _checkPush,
    );
  }

  /// One thing to put right at a time: first hearing about orders at all.
  Widget? _reminder() {
    if (_pushReady == false) {
      return CourierReminder(
        key: const ValueKey('courier-push-off'),
        icon: AppIcons.bellOff,
        tone: Tone.bad,
        title: 'الإشعارات مغلقة على هذا الهاتف',
        text: 'لن تصلك الطلبات الجديدة والتطبيق مغلق.',
        action: 'تفعيل الإشعارات',
        busy: _checkingPush,
        onAction: _enablePush,
      );
    }
    final profile = _controller.profile;
    if (_photoReminderClosed ||
        profile == null ||
        (profile.avatarUrl ?? '').isNotEmpty) {
      return null;
    }
    return CourierReminder(
      key: const ValueKey('courier-no-photo'),
      icon: AppIcons.camera,
      title: 'أضف صورتك الشخصية',
      text: 'يتعرف عليك المتجر والعميل من خلالها.',
      action: 'إضافة الصورة',
      onAction: () => _goTo(_accountTab),
      onClose: () => setState(() => _photoReminderClosed = true),
    );
  }

  String get _name {
    final own = _controller.profile?.fullName ?? '';
    final name = own.isNotEmpty
        ? own
        : context.watch<AuthProvider>().currentUser?.name ?? '';
    return name.isEmpty ? 'كابتن سنجوب' : 'الكابتن $name';
  }

  static const _tourKey = 'courier_tour_shown_v1';
  bool _touring = false;

  /// The first time the app is opened, when nothing else waits for an answer.
  Future<void> _firstTour() async {
    if (_underTest) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getBool(_tourKey) ?? false) return;
      await Future<void>.delayed(const Duration(seconds: 2));
      if (!mounted ||
          _tab != 0 ||
          _requestOpen ||
          _controller.hasActiveTask ||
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
    if (_touring) return;
    _touring = true;
    final ownStore = _controller.profile?.storeCourier ?? false;
    await showAppTour(_look, [
      (
        title: 'ابدأ استقبال الطلبات',
        text: ownStore
            ? 'يوضح المفتاح هل أنت في الخدمة. تصلك طلبات متجرك وأنت في الخدمة.'
            : 'فعّل المفتاح لتصلك الطلبات القريبة، وأغلقه عند انتهاء عملك.',
        target: const ValueKey('courier-duty-switch'),
      ),
      if (!_controller.hasActiveTask)
        (
          title: 'الطلبات الجديدة',
          text:
              'يرن الهاتف عند وصول طلب، ويظهر لك الربح والمسافة والوقت. '
              'راجع التفاصيل ثم اختر القبول أو الرفض قبل انتهاء المهلة.',
          target: const ValueKey('courier-waiting'),
        ),
      (
        title: ownStore ? 'توصيلات اليوم' : 'أرباح اليوم',
        text: ownStore
            ? 'عدد الطلبات التي سلّمتها اليوم.'
            : 'يُضاف ربحك من كل توصيلة مع الإكرامية بعد التسليم مباشرة.',
        target: const ValueKey('ride-hero-value'),
      ),
      (
        title: 'الطلبات',
        text: 'سجل الطلبات التي سلّمتها، مع وقت الاستلام والتسليم.',
        target: const ValueKey('courier-section-1'),
      ),
      (
        title: 'المحفظة',
        text: 'أرباحك والنقد الذي استلمته من العملاء، باليوم والأسبوع والشهر.',
        target: const ValueKey('courier-section-2'),
      ),
      (
        title: 'هل تحتاج إلى الشرح مرة أخرى؟',
        text: 'اضغط على علامة الاستفهام في أي وقت. رافقتك السلامة.',
        target: const ValueKey('courier-help'),
      ),
    ]);
    _touring = false;
  }

  /// Who is working and what was said to him: on every page but the first.
  Widget _header() {
    final profile = _controller.profile;
    final store = _controller.record?.storeName ?? '';
    return Material(
      color: Palette.surface,
      child: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(
                Gap.s,
                Gap.s,
                Gap.s,
                Gap.xs,
              ),
              child: Row(
                children: [
                  IconButton(
                    key: const ValueKey('courier-header-account'),
                    tooltip: 'حسابي',
                    constraints: const BoxConstraints(
                      minWidth: Tall.normal,
                      minHeight: Tall.normal,
                    ),
                    padding: EdgeInsets.zero,
                    onPressed: () => _goTo(_accountTab),
                    icon: CourierPhoto(url: profile?.avatarUrl),
                  ),
                  const SizedBox(width: Gap.s),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppType.work.title(),
                        ),
                        Text(
                          profile != null && !profile.approved
                              ? 'بانتظار موافقة الإدارة'
                              : (profile?.storeCourier ?? false) &&
                                    store.isNotEmpty
                              ? 'مندوب $store'
                              : 'مندوب سنجوب',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppType.work.note(),
                        ),
                      ],
                    ),
                  ),
                  NotificationBell(
                    key: _bell,
                    onOrder: _openFromBell,
                    onOther: (tap) => unawaited(openNotification(tap)),
                  ),
                ],
              ),
            ),
            const Divider(height: 1, color: Palette.line),
          ],
        ),
      ),
    );
  }

  static const _sections = [
    (AppIcons.house, 'الرئيسية'),
    (AppIcons.receiptText, 'الطلبات'),
    (AppIcons.wallet, 'المحفظة'),
    (AppIcons.user, 'حسابي'),
  ];

  /// The orders in hand stay in sight from every page.
  Widget _dock(ValueChanged<int> onSelect) => AppDock(
    keyName: 'courier-section',
    selected: _tab,
    onSelect: onSelect,
    items: [
      for (final (index, (icon, label)) in _sections.indexed)
        (
          icon: icon,
          label: label,
          count: index == 0
              ? _controller.tasks.length + _controller.voltRequests.length
              : 0,
        ),
    ],
  );

  /// The dock of a page opened above these: a section closes that page.
  Widget _dockAbove(BuildContext page) => ListenableBuilder(
    listenable: _controller,
    builder: (_, _) => _dock((section) {
      Navigator.of(page).pop();
      _goTo(section);
    }),
  );
}
