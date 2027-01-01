import 'dart:async';
import 'dart:io' show Platform;
import 'dart:math' as math;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/courier_profile.dart';
import '../../core/services/courier_service.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/volt_service.dart';
import '../../models/notification_destination.dart';
import '../../models/notification_tap.dart';
import '../../models/volt_request.dart';
import '../../providers/auth_provider.dart';
import '../../providers/courier_controller.dart';
import '../../providers/notification_inbox_provider.dart';
import '../../widgets/app_image.dart';
import '../client/notification_navigation.dart';
import 'courier_earnings_tab.dart';
import 'courier_history_tab.dart';
import 'courier_order_screen.dart';
import 'courier_profile_tab.dart';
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
  int _tab = 0;
  bool _photoReminderClosed = false;

  /// Tabs are built the first time they are opened, then kept.
  final Set<int> _opened = {0};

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
      (data) => _controller.closeRequests('${data['requestIds'] ?? ''}'.split(','), '${data['dispatchClosed']}'),
    );
    _controller.start();
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkPush());
  }

  /// Null until checked, or when the phone cannot tell.
  bool? _pushReady;
  bool _checkingPush = false;

  Future<void> _checkPush({bool openSettings = false}) async {
    if (!mounted || _checkingPush) return;
    final uid = context.read<AuthProvider>().currentUser?.id;
    if (uid == null) return;
    setState(() => _checkingPush = true);
    final check =
        widget.pushStatus ?? NotificationService.instance.pushReady;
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
      await NotificationService.instance.setDeviceNotificationsEnabled(uid, true);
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
      if (_pushReady == false) unawaited(_checkPush());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _controller.removeListener(_watchTasks);
    _controller.removeListener(_watchOpenRequest);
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
    final accept = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialog) {
        _closeRequest = () => Navigator.of(dialog).pop();
        return _NearbyRequestDialog(request: request);
      },
    );
    _openRequest = null;
    _closeRequest = null;
    await _stopRinging();
    _requestOpen = false;
    if (!mounted) return;
    final assigned = accept != null && await _controller.respond(request, accept);
    if (!mounted) return;
    if (accept == true) {
      showCourierToast(
        courierOverlay(context),
        assigned ? 'الطلب أصبح معك. توجّه إلى ${request.storeName}.' : _controller.error ?? 'لم يعد الطلب متاحًا.',
        kind: assigned ? CourierToastKind.success : CourierToastKind.error,
      );
      if (assigned) _select(0);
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
    if (request == null || close == null || _controller.isWaiting(request.id)) return;
    _openRequest = null;
    _closeRequest = null;
    close();
    if (_controller.hasActiveTask) return;
    showCourierToast(
      courierOverlay(context),
      switch (_controller.closedReason(request.id)) {
        'taken' => 'الطلب اتاخد. مندوب تاني سبقك.',
        'cancelled' => 'الطلب ده اتلغى.',
        _ => 'الطلب ده مبقاش متاح.',
      },
      kind: CourierToastKind.info,
    );
  }

  Future<void> _signOut() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تسجيل الخروج'),
          content: const Text('ستتوقف عن استقبال الطلبات القريبة حتى تسجّل الدخول مرة أخرى.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialog, false), child: const Text('إلغاء')),
            FilledButton(
              key: const ValueKey('courier-sign-out-confirm'),
              onPressed: () => Navigator.pop(dialog, true),
              child: const Text('خروج'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true || !mounted) return;
    await _controller.stop();
    if (!mounted) return;
    await context.read<AuthProvider>().signOut();
  }

  final _history = GlobalKey<CourierHistoryTabState>();

  void _select(int tab) {
    final wasOpened = _opened.contains(tab);
    setState(() {
      _tab = tab;
      _opened.add(tab);
    });
    // A tab opened before keeps its list: fetch again so an order delivered
    // a moment ago shows up without pulling to refresh.
    if (wasOpened && tab == 1) _history.currentState?.reload();
    if (tab == 2) _controller.refreshEarnings();
  }

  Future<void> _openOrder(String orderId) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CourierOrderScreen(orderId: orderId, controller: _controller),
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
      await Future.wait([
        _controller.refreshTasks(),
        _controller.checkInbox(),
      ]);
      if (!mounted) return;
      _select(0);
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

  void _openNotifications() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => _NotificationsSheet(
        onOrder: (orderId) {
          if (_controller.tasks.any((task) => task.id == orderId)) {
            _select(0);
            _openOrder(orderId);
          } else {
            _select(1);
          }
        },
        onTarget: (tap) => unawaited(openNotification(tap)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    NotificationInboxProvider? inbox;
    try {
      inbox = context.watch<NotificationInboxProvider>();
    } on ProviderNotFoundException {
      inbox = null;
    }
    return Directionality(
      textDirection: TextDirection.rtl,
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.light,
        child: Scaffold(
          backgroundColor: CourierColors.canvas,
          body: ListenableBuilder(
            listenable: _controller,
            builder: (context, _) => Column(
              children: [
                _Header(
                  controller: _controller,
                  fallbackName: auth.currentUser?.name ?? '',
                  unread: inbox?.unreadCount ?? 0,
                  onNotifications: inbox == null ? null : _openNotifications,
                  onSignOut: _signOut,
                  onProfile: () => _select(3),
                ),
                Expanded(
                  child: IndexedStack(
                    index: _tab,
                    children: [
                      _TasksTab(
                        controller: _controller,
                        onOpen: _openOrder,
                        pushBanner: _pushReady == false
                            ? _PushBanner(
                                checking: _checkingPush,
                                onEnable: _enablePush,
                              )
                            : !_photoReminderClosed &&
                                  _controller.profile != null &&
                                  (_controller.profile!.avatarUrl ?? '').isEmpty
                            ? _PhotoReminder(
                                onAdd: () => _select(3),
                                onClose: () => setState(() => _photoReminderClosed = true),
                              )
                            : null,
                      ),
                      if (_opened.contains(1))
                        CourierHistoryTab(key: _history, service: _controller.service)
                      else
                        const SizedBox.shrink(),
                      if (_opened.contains(2))
                        CourierEarningsTab(controller: _controller)
                      else
                        const SizedBox.shrink(),
                      if (!_opened.contains(3))
                        const SizedBox.shrink()
                      else
                        CourierProfileTab(
                        controller: _controller,
                        email: auth.currentUser?.email ?? '',
                        userId: auth.currentUser?.id,
                        onNotifications: inbox == null ? () {} : _openNotifications,
                        onSignOut: _signOut,
                        onPushChanged: _checkPush,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          bottomNavigationBar: NavigationBarTheme(
            data: NavigationBarThemeData(
              labelTextStyle: WidgetStateProperty.resolveWith(
                (states) => GoogleFonts.cairo(
                  fontSize: 12,
                  fontWeight: states.contains(WidgetState.selected) ? FontWeight.w800 : FontWeight.w600,
                  color: states.contains(WidgetState.selected) ? CourierColors.orange : CourierColors.muted,
                ),
              ),
            ),
            child: NavigationBar(
              height: 68,
              backgroundColor: Colors.white,
              indicatorColor: CourierColors.orangeSoft,
              selectedIndex: _tab,
              onDestinationSelected: _select,
              destinations: [
                NavigationDestination(
                  icon: Badge(
                    isLabelVisible: _controller.tasks.isNotEmpty,
                    label: Text('${_controller.tasks.length}'),
                    backgroundColor: CourierColors.orange,
                    child: const Icon(Icons.home_outlined),
                  ),
                  selectedIcon: const Icon(Icons.home_rounded, color: CourierColors.orange),
                  label: 'الرئيسية',
                ),
                const NavigationDestination(
                  icon: Icon(Icons.receipt_long_outlined),
                  selectedIcon: Icon(Icons.receipt_long_rounded, color: CourierColors.orange),
                  label: 'طلباتي',
                ),
                const NavigationDestination(
                  icon: Icon(Icons.account_balance_wallet_outlined),
                  selectedIcon: Icon(Icons.account_balance_wallet_rounded, color: CourierColors.orange),
                  label: 'أرباحي',
                ),
                const NavigationDestination(
                  icon: Icon(Icons.person_outline_rounded),
                  selectedIcon: Icon(Icons.person_rounded, color: CourierColors.orange),
                  label: 'حسابي',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Who is signed in and today's numbers. Kept quiet so the availability
/// panel below stays the one strong element of the screen.
class _Header extends StatelessWidget {
  const _Header({
    required this.controller,
    required this.fallbackName,
    required this.unread,
    required this.onNotifications,
    required this.onSignOut,
    required this.onProfile,
  });

  final CourierController controller;
  final String fallbackName;
  final int unread;
  final VoidCallback? onNotifications;
  final VoidCallback onSignOut;
  final VoidCallback onProfile;

  @override
  Widget build(BuildContext context) {
    final profile = controller.profile;
    final name = (profile?.fullName.isNotEmpty ?? false) ? profile!.fullName : fallbackName;
    final today = controller.earnings?.today;
    final approved = profile?.approved ?? true;
    final vehicle = [
      ?profile?.vehicleName,
      if ((profile?.vehiclePlate ?? '').isNotEmpty) profile!.vehiclePlate,
    ].join(' - ');
    final hour = DateTime.now().hour;
    final greeting = hour < 12 ? 'صباح الخير' : (hour < 18 ? 'مساء النور' : 'مساء الخير');
    final avatar = profile?.avatarUrl == null
        ? Container(
            width: 46,
            height: 46,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                colors: [Color(0xFFFF8A3D), CourierColors.orange],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              shape: BoxShape.circle,
            ),
            child: Text(
              name.isEmpty ? 'ك' : name.characters.first,
              style: courierText(19, weight: FontWeight.w900, color: Colors.white),
            ),
          )
        : AppImage(
            urlOrPath: profile!.avatarUrl,
            width: 46,
            height: 46,
            borderRadius: BorderRadius.circular(23),
            fallbackIcon: Icons.person_rounded,
          );
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          colors: [Color(0xFF14213D), AppColors.navy],
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
        ),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(26)),
      ),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 6, 16),
          child: Column(
            children: [
              Row(
                children: [
                  InkWell(
                    onTap: onProfile,
                    customBorder: const CircleBorder(),
                    child: Container(
                      padding: const EdgeInsets.all(2.5),
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: approved ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
                          width: 2,
                        ),
                      ),
                      child: avatar,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(greeting, style: courierText(12, color: Colors.white60)),
                        Text(
                          name.isEmpty ? 'كابتن سنجوب' : 'الكابتن $name',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: courierText(17, weight: FontWeight.w900, color: Colors.white, height: 1.3),
                        ),
                        Row(
                          children: [
                            Icon(
                              approved ? Icons.verified_rounded : Icons.hourglass_top_rounded,
                              size: 13,
                              color: approved ? const Color(0xFF34D399) : const Color(0xFFFBBF24),
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                [approved ? 'معتمد' : 'بانتظار الاعتماد', if (vehicle.isNotEmpty) vehicle].join('  |  '),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: courierText(11.5, color: Colors.white70),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  if (onNotifications != null)
                    _HeaderButton(
                      child: IconButton(
                        key: const ValueKey('courier-notifications'),
                        tooltip: 'الإشعارات',
                        onPressed: onNotifications,
                        icon: Badge(
                          isLabelVisible: unread > 0,
                          label: Text(unread > 9 ? '9+' : '$unread'),
                          backgroundColor: CourierColors.orange,
                          child: const Icon(Icons.notifications_none_rounded, color: Colors.white, size: 24),
                        ),
                      ),
                    ),
                  PopupMenuButton<String>(
                    key: const ValueKey('courier-menu'),
                    tooltip: 'المزيد',
                    icon: const Icon(Icons.more_vert_rounded, color: Colors.white),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    onSelected: (value) => value == 'profile' ? onProfile() : onSignOut(),
                    itemBuilder: (_) => [
                      PopupMenuItem(
                        value: 'profile',
                        child: Row(
                          children: [
                            const Icon(Icons.person_outline_rounded, size: 20, color: CourierColors.body),
                            const SizedBox(width: 10),
                            Text('حسابي', style: courierText(14)),
                          ],
                        ),
                      ),
                      PopupMenuItem(
                        key: const ValueKey('courier-sign-out'),
                        value: 'sign-out',
                        child: Row(
                          children: [
                            const Icon(Icons.logout_rounded, size: 20, color: CourierColors.red),
                            const SizedBox(width: 10),
                            Text('تسجيل الخروج', style: courierText(14, color: CourierColors.red)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Container(
                margin: const EdgeInsetsDirectional.only(end: 10),
                padding: const EdgeInsets.symmetric(vertical: 10),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.07),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
                ),
                child: IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _HeaderStat(
                        icon: Icons.inventory_2_outlined,
                        label: 'مهام الآن',
                        value: '${controller.tasks.length + controller.voltRequests.length}',
                      ),
                      const _HeaderDivider(),
                      _HeaderStat(
                        icon: Icons.check_circle_outline_rounded,
                        label: 'توصيلات اليوم',
                        value: today == null ? '-' : '${today.count}',
                      ),
                      const _HeaderDivider(),
                      _HeaderStat(
                        icon: Icons.payments_outlined,
                        label: 'كاش معك',
                        value: today == null ? '-' : courierAmount(today.cash),
                        unit: 'ج.م',
                        highlight: (today?.cash ?? 0) > 0,
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HeaderButton extends StatelessWidget {
  const _HeaderButton({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    width: 42,
    height: 42,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: Colors.white.withValues(alpha: 0.08),
      shape: BoxShape.circle,
    ),
    child: child,
  );
}

class _HeaderStat extends StatelessWidget {
  const _HeaderStat({required this.icon, required this.label, required this.value, this.unit, this.highlight = false});
  final IconData icon;
  final String label;
  final String value;
  final String? unit;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final accent = highlight ? const Color(0xFFFDBA74) : Colors.white;
    return Expanded(
      child: Column(
        children: [
          Text.rich(
            TextSpan(
              children: [
                TextSpan(text: value),
                if (unit != null)
                  TextSpan(text: ' $unit', style: courierText(11, weight: FontWeight.w700, color: Colors.white60)),
              ],
            ),
            style: courierText(21, weight: FontWeight.w900, color: accent, height: 1.15),
          ),
          const SizedBox(height: 3),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 13, color: highlight ? accent : Colors.white54),
              const SizedBox(width: 4),
              Text(label, style: courierText(11, color: Colors.white60)),
            ],
          ),
        ],
      ),
    );
  }
}

class _HeaderDivider extends StatelessWidget {
  const _HeaderDivider();

  @override
  Widget build(BuildContext context) => Container(
    width: 1,
    margin: const EdgeInsets.symmetric(vertical: 4),
    color: Colors.white.withValues(alpha: 0.12),
  );
}

class _PushBanner extends StatelessWidget {
  const _PushBanner({required this.checking, required this.onEnable});

  final bool checking;
  final VoidCallback onEnable;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: CourierPanel(
      key: const ValueKey('courier-push-off'),
      color: const Color(0xFFFEF2F2),
      borderColor: const Color(0xFFFECACA),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(Icons.notifications_off_rounded, color: CourierColors.red),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'الإشعارات متوقفة على هذا الهاتف',
                  style: courierText(14, weight: FontWeight.w800, color: CourierColors.red),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            'لن يصلك الطلب الجديد والتطبيق مقفول. فعّل إشعارات سنجوب من إعدادات الهاتف.',
            style: courierText(12, color: CourierColors.body, height: 1.5),
          ),
          const SizedBox(height: 10),
          FilledButton.icon(
            style: courierPrimaryButton(CourierColors.red).copyWith(
              minimumSize: const WidgetStatePropertyAll(Size.fromHeight(44)),
            ),
            onPressed: checking ? null : onEnable,
            icon: const Icon(Icons.notifications_active_rounded, size: 18),
            label: const Text('تفعيل الإشعارات'),
          ),
        ],
      ),
    ),
  );
}

/// Shown to a courier without a photo, once the notifications are in order.
class _PhotoReminder extends StatelessWidget {
  const _PhotoReminder({required this.onAdd, required this.onClose});

  final VoidCallback onAdd;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: CourierPanel(
      key: const ValueKey('courier-no-photo'),
      color: const Color(0xFFFFF7ED),
      borderColor: const Color(0xFFFED7AA),
      child: Row(
        children: [
          const Icon(Icons.photo_camera_rounded, color: CourierColors.orange),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('أضف صورتك', style: courierText(14, weight: FontWeight.w800)),
                Text(
                  'يراها الكاشير والعميل ليتعرفا عليك.',
                  style: courierText(12, color: CourierColors.body, height: 1.5),
                ),
              ],
            ),
          ),
          TextButton(onPressed: onAdd, child: const Text('إضافة')),
          IconButton(
            tooltip: 'لاحقًا',
            onPressed: onClose,
            icon: const Icon(Icons.close_rounded, size: 18, color: CourierColors.muted),
          ),
        ],
      ),
    ),
  );
}

class _TasksTab extends StatelessWidget {
  const _TasksTab({
    required this.controller,
    required this.onOpen,
    this.pushBanner,
  });

  final CourierController controller;
  final ValueChanged<String> onOpen;
  final Widget? pushBanner;

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: controller.refreshTasks,
    child: ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        ?pushBanner,
        _AvailabilityCard(controller: controller),
        if (controller.voltRequests.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('طلبات توصيل فولت (${controller.voltRequests.length})', style: courierText(16, weight: FontWeight.w800)),
          const SizedBox(height: 8),
          for (final trip in controller.voltRequests)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _VoltCard(key: ValueKey('volt-${trip.id}'), trip: trip, controller: controller),
            ),
        ],
        const SizedBox(height: 20),
        Row(
          children: [
            Text('المهام الحالية', style: courierText(16, weight: FontWeight.w800)),
            if (controller.tasks.isNotEmpty) ...[
              const SizedBox(width: 8),
              CourierBadge('${controller.tasks.length}', color: Colors.white, background: CourierColors.orange),
            ],
            const Spacer(),
            IconButton(
              tooltip: 'تحديث',
              onPressed: controller.refreshTasks,
              icon: const Icon(Icons.refresh_rounded, color: CourierColors.muted),
            ),
          ],
        ),
        if (controller.loadingTasks)
          const Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (controller.tasksError != null && controller.tasks.isEmpty)
          CourierEmpty(
            icon: Icons.wifi_off_rounded,
            title: 'تعذر تحميل المهام',
            text: controller.tasksError!,
            action: 'إعادة المحاولة',
            onAction: controller.refreshTasks,
          )
        else if (controller.tasks.isEmpty)
          _Waiting(available: controller.available || (controller.profile?.storeCourier ?? false))
        else
          _AgingTasks(tasks: controller.tasks, onOpen: onOpen),
      ],
    ),
  );
}

/// The courier's orders, oldest first. Each card warms up as it waits:
/// amber after three minutes, red after five, so a late order stands out.
class _AgingTasks extends StatefulWidget {
  const _AgingTasks({required this.tasks, required this.onOpen});
  final List<CourierTask> tasks;
  final ValueChanged<String> onOpen;

  @override
  State<_AgingTasks> createState() => _AgingTasksState();
}

class _AgingTasksState extends State<_AgingTasks> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 20), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final tasks = [...widget.tasks]
      ..sort((a, b) {
        final first = a.createdAt ?? now;
        final second = b.createdAt ?? now;
        return first.compareTo(second);
      });
    return Column(
      children: [
        for (final task in tasks)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: _TaskCard(
              key: ValueKey('courier-task-${task.id}'),
              task: task,
              waited: task.createdAt == null ? null : now.difference(task.createdAt!),
              onOpen: () => widget.onOpen(task.id),
            ),
          ),
      ],
    );
  }
}

/// How urgent an order looks after waiting this long.
({Color color, Color soft, String label}) _ageTone(Duration? waited) {
  final minutes = waited?.inMinutes ?? 0;
  final label = waited == null
      ? ''
      : (minutes < 1 ? 'الآن' : '$minutes د');
  if (minutes >= 5) return (color: const Color(0xFFDC2626), soft: const Color(0xFFFEF2F2), label: label);
  if (minutes >= 3) return (color: const Color(0xFFD97706), soft: const Color(0xFFFFFBEB), label: label);
  return (color: CourierColors.green, soft: CourierColors.greenSoft, label: label);
}

class _TaskCard extends StatelessWidget {
  const _TaskCard({super.key, required this.task, required this.onOpen, this.waited});

  final CourierTask task;
  final VoidCallback onOpen;
  final Duration? waited;

  ({String label, Color color, Color background}) get _status {
    if (task.onTheWay) {
      return (label: 'في الطريق للعميل', color: CourierColors.green, background: CourierColors.greenSoft);
    }
    if (task.received) {
      return (label: 'استلمت الطلب', color: const Color(0xFF0F766E), background: const Color(0xFFF0FDFA));
    }
    if (task.step == 1) {
      return (label: 'جاهز للاستلام', color: CourierColors.orange, background: CourierColors.orangeSoft);
    }
    return (label: 'المتجر يجهّز', color: CourierColors.amber, background: CourierColors.amberSoft);
  }

  String get _nextAction {
    if (task.onTheWay) return 'تسليم الطلب';
    if (task.received) return 'ابدأ التوصيل';
    if (task.step == 1) return 'تأكيد الاستلام';
    return 'عرض التفاصيل';
  }

  @override
  Widget build(BuildContext context) {
    final status = _status;
    final thumbs = task.items.take(4).toList();
    final more = task.items.length - thumbs.length;
    final stores = task.pickupPoints.map((point) => point.name).join('، ');
    final tone = _ageTone(waited);
    final overdue = (waited?.inMinutes ?? 0) >= 3;
    return Material(
      color: overdue ? tone.soft : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(22),
        side: BorderSide(color: overdue ? tone.color : CourierColors.line, width: overdue ? 1.6 : 1),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  CourierBadge(status.label, color: status.color, background: status.background),
                  const SizedBox(width: 8),
                  Text('#${task.orderNumber}', style: courierText(14, weight: FontWeight.w900)),
                  const Spacer(),
                  if (tone.label.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: overdue ? tone.color : tone.soft,
                        borderRadius: BorderRadius.circular(99),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.schedule_rounded, size: 13, color: overdue ? Colors.white : tone.color),
                          const SizedBox(width: 3),
                          Text(
                            tone.label,
                            style: courierText(11, weight: FontWeight.w800, color: overdue ? Colors.white : tone.color),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  const Icon(Icons.person_rounded, size: 18, color: CourierColors.muted),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(task.customerName, maxLines: 1, overflow: TextOverflow.ellipsis, style: courierText(15, weight: FontWeight.w800)),
                  ),
                  Text(
                    courierMoney(task.total),
                    style: courierText(16, weight: FontWeight.w900, color: CourierColors.green),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              _RouteStops(
                from: stores.isEmpty ? 'المتجر' : stores,
                to: task.address.isEmpty ? 'العنوان في التفاصيل' : task.address,
                fromDone: task.received || task.onTheWay,
              ),
              if (task.amountToCollect > 0)
                Container(
                  margin: const EdgeInsets.only(top: 10),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: CourierColors.amberSoft,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.payments_rounded, size: 18, color: CourierColors.amber),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text('حصّل من العميل نقدًا', style: courierText(12.5, weight: FontWeight.w700, color: CourierColors.amber)),
                      ),
                      Text(
                        courierMoney(task.amountToCollect),
                        style: courierText(14, weight: FontWeight.w900, color: CourierColors.amber),
                      ),
                    ],
                  ),
                )
              else if (task.needsTransferConfirmation)
                Container(
                  margin: const EdgeInsets.only(top: 10),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: CourierColors.blueSoft,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.receipt_long_rounded, size: 18, color: CourierColors.blue),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${courierPaymentName(task.paymentMethod)}: اطلب رقم التحويل عند التسليم',
                          style: courierText(12.5, weight: FontWeight.w700, color: CourierColors.blue),
                        ),
                      ),
                    ],
                  ),
                )
              else if (task.paidOnline)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Row(
                    children: [
                      const Icon(Icons.verified_rounded, size: 16, color: CourierColors.green),
                      const SizedBox(width: 6),
                      Text('مدفوع إلكترونيًا، لا تحصّل شيئًا', style: courierText(12, weight: FontWeight.w700, color: CourierColors.green)),
                    ],
                  ),
                ),
              if (thumbs.isNotEmpty) ...[
                const SizedBox(height: 10),
                Row(
                  children: [
                    for (final item in thumbs)
                      Padding(
                        padding: const EdgeInsetsDirectional.only(end: 6),
                        child: AppImage(
                          urlOrPath: item.imageUrl,
                          width: 42,
                          height: 42,
                          borderRadius: BorderRadius.circular(12),
                          fallbackIcon: Icons.shopping_bag_outlined,
                        ),
                      ),
                    if (more > 0)
                      Container(
                        width: 42,
                        height: 42,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: CourierColors.canvas,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text('+$more', style: courierText(12, weight: FontWeight.w800)),
                      ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      style: courierPrimaryButton(CourierColors.navy).copyWith(
                        minimumSize: const WidgetStatePropertyAll(Size.fromHeight(46)),
                      ),
                      onPressed: () => openCourierDirections(
                        latitude: task.latitude,
                        longitude: task.longitude,
                        address: task.address,
                      ),
                      icon: const Icon(Icons.navigation_rounded, size: 18, color: CourierColors.orange),
                      label: const Text('الملاحة'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: FilledButton(
                      key: ValueKey('courier-open-${task.id}'),
                      style: courierPrimaryButton().copyWith(
                        minimumSize: const WidgetStatePropertyAll(Size.fromHeight(46)),
                      ),
                      onPressed: onOpen,
                      child: Text(_nextAction),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Pickup then drop-off, joined by a line, as delivery apps show a trip.
class _RouteStops extends StatelessWidget {
  const _RouteStops({required this.from, required this.to, required this.fromDone});
  final String from;
  final String to;
  final bool fromDone;

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          width: 20,
          child: Column(
            children: [
              const SizedBox(height: 4),
              Container(
                width: 12,
                height: 12,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: fromDone ? CourierColors.green : Colors.white,
                  border: Border.all(color: fromDone ? CourierColors.green : CourierColors.orange, width: 3),
                ),
              ),
              Expanded(
                child: Container(
                  width: 2,
                  margin: const EdgeInsets.symmetric(vertical: 3),
                  color: CourierColors.line,
                ),
              ),
              const Icon(Icons.location_on_rounded, size: 18, color: CourierColors.navy),
            ],
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('الاستلام', style: courierText(10.5, color: CourierColors.muted)),
              Text(from, maxLines: 1, overflow: TextOverflow.ellipsis, style: courierText(13, weight: FontWeight.w800)),
              const SizedBox(height: 8),
              Text('التسليم', style: courierText(10.5, color: CourierColors.muted)),
              Text(to, maxLines: 2, overflow: TextOverflow.ellipsis, style: courierText(13, weight: FontWeight.w700, color: CourierColors.body)),
            ],
          ),
        ),
      ],
    ),
  );
}

class _VoltCard extends StatefulWidget {
  const _VoltCard({super.key, required this.trip, required this.controller});

  final VoltRequest trip;
  final CourierController controller;

  @override
  State<_VoltCard> createState() => _VoltCardState();
}

class _VoltCardState extends State<_VoltCard> {
  final _amount = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  Future<void> _act(Future<void> Function(VoltService volt) action) async {
    final volt = widget.controller.volt;
    if (volt == null || _busy) return;
    setState(() => _busy = true);
    final overlay = courierOverlay(context);
    try {
      await action(volt);
      await widget.controller.refreshVolt();
    } on ApiRequestException catch (error) {
      showCourierToast(overlay, error.message, kind: CourierToastKind.error);
    } catch (_) {
      showCourierToast(overlay, 'تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.', kind: CourierToastKind.error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _point(String label, VoltPoint point) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Icon(Icons.place_rounded, size: 18, color: CourierColors.orange),
        const SizedBox(width: 6),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: courierText(11, color: CourierColors.muted)),
              Text(point.address, style: courierText(13, weight: FontWeight.w700)),
            ],
          ),
        ),
        if (point.hasCoordinates)
          IconButton(
            tooltip: 'افتح على الخريطة',
            icon: const Icon(Icons.navigation_rounded, color: CourierColors.navy),
            onPressed: () => openCourierDirections(latitude: point.latitude, longitude: point.longitude),
          ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final trip = widget.trip;
    final amount = double.tryParse(_amount.text.trim());
    return CourierPanel(
      title: trip.stageLabel,
      icon: Icons.bolt_rounded,
      trailing: trip.amount == null
          ? null
          : Text(courierMoney(trip.amount!), style: courierText(14, weight: FontWeight.w900, color: CourierColors.green)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _point('الاستلام', trip.pickup),
          _point('التسليم', trip.destination),
          if (trip.description.isNotEmpty)
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: CourierColors.canvas, borderRadius: BorderRadius.circular(12)),
              child: Text(trip.description, style: courierText(13, color: CourierColors.body)),
            ),
          const SizedBox(height: 10),
          if (_busy)
            const Center(child: CircularProgressIndicator())
          else if (trip.state == 'requested') ...[
            TextField(
              controller: _amount,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                labelText: 'سعرك بالجنيه',
                suffixText: 'ج.م',
                filled: true,
                fillColor: CourierColors.canvas,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: FilledButton(
                    style: courierPrimaryButton().copyWith(minimumSize: const WidgetStatePropertyAll(Size.fromHeight(46))),
                    onPressed: amount == null || amount <= 0 || amount > 10000
                        ? null
                        : () => _act((volt) => volt.quote(trip.id, amount)),
                    child: const Text('أرسل عرض السعر'),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  style: courierSecondaryButton().copyWith(minimumSize: const WidgetStatePropertyAll(Size(96, 46))),
                  onPressed: () => _act((volt) => volt.decline(trip.id)),
                  child: const Text('اعتذر'),
                ),
              ],
            ),
          ] else if (trip.state == 'ready')
            FilledButton(
              style: courierPrimaryButton(),
              onPressed: () => _act((volt) => volt.pickedUp(trip.id)),
              child: const Text('تم الاستلام'),
            )
          else if (trip.state == 'with_courier')
            FilledButton(
              style: courierPrimaryButton(CourierColors.green),
              onPressed: () => _act((volt) => volt.delivered(trip.id)),
              child: const Text('تم التسليم'),
            )
          else
            Text('بانتظار العميل.', style: courierText(12, color: CourierColors.muted)),
        ],
      ),
    );
  }
}

class _NotificationsSheet extends StatelessWidget {
  const _NotificationsSheet({required this.onOrder, required this.onTarget});

  final ValueChanged<String> onOrder;

  /// Anything that is not an order: an app update, offers, a store.
  final ValueChanged<NotificationTap> onTarget;

  @override
  Widget build(BuildContext context) {
    final inbox = context.watch<NotificationInboxProvider>();
    final items = inbox.notifications;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.75,
        maxChildSize: 0.95,
        builder: (context, scroll) => Column(
          children: [
            const SizedBox(height: 8),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(color: CourierColors.line, borderRadius: BorderRadius.circular(9)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 12, 4),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('الإشعارات', style: courierText(18, weight: FontWeight.w900)),
                        Text(
                          inbox.unreadCount > 0 ? '${inbox.unreadCount} إشعار جديد' : 'كل الإشعارات مقروءة',
                          style: courierText(12, color: CourierColors.muted),
                        ),
                      ],
                    ),
                  ),
                  if (inbox.unreadCount > 0)
                    TextButton(
                      onPressed: () => inbox.markRead('', all: true).catchError((_) {}),
                      child: Text('تحديد الكل كمقروء', style: courierText(12, weight: FontWeight.w800, color: CourierColors.orange)),
                    ),
                ],
              ),
            ),
            const Divider(height: 1, color: CourierColors.line),
            Expanded(
              child: items.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(32),
                        child: Text(
                          inbox.isLoading
                              ? 'جارٍ التحميل...'
                              : 'لا توجد إشعارات. تصلك هنا الطلبات الجديدة وتحديثات المتاجر والإدارة.',
                          textAlign: TextAlign.center,
                          style: courierText(13, color: CourierColors.muted),
                        ),
                      ),
                    )
                  : ListView.separated(
                      controller: scroll,
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      itemCount: items.length,
                      separatorBuilder: (_, _) => const Divider(height: 1, indent: 20, endIndent: 20, color: CourierColors.line),
                      itemBuilder: (context, index) {
                        final item = items[index];
                        return ListTile(
                          tileColor: item.isRead ? null : CourierColors.orangeSoft.withValues(alpha: 0.5),
                          leading: CircleAvatar(
                            backgroundColor: item.isRead ? CourierColors.canvas : CourierColors.orange,
                            child: Icon(
                              item.targetId != null ? Icons.two_wheeler_rounded : Icons.notifications_rounded,
                              color: item.isRead ? CourierColors.muted : Colors.white,
                              size: 20,
                            ),
                          ),
                          title: Text(item.title, style: courierText(14, weight: item.isRead ? FontWeight.w600 : FontWeight.w800)),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (item.body.isNotEmpty) Text(item.body, style: courierText(12, color: CourierColors.body)),
                              if (item.createdAt != null)
                                Text(courierDateTime(item.createdAt!.toLocal()), style: courierText(11, color: CourierColors.muted)),
                            ],
                          ),
                          onTap: () {
                            if (!item.isRead) inbox.markRead(item.id).catchError((_) {});
                            final target = NotificationDestination.resolve(
                              item.targetScreen,
                              item.targetId,
                              legacyOrder: true,
                            );
                            switch (target.kind) {
                              case NotificationDestinationKind.none:
                                break;
                              case NotificationDestinationKind.courierTask:
                              case NotificationDestinationKind.order:
                                Navigator.of(context).pop();
                                if (target.id case final id?) onOrder(id);
                              case NotificationDestinationKind.offers:
                              case NotificationDestinationKind.store:
                              case NotificationDestinationKind.product:
                              case NotificationDestinationKind.appUpdate:
                                Navigator.of(context).pop();
                                onTarget(
                                  NotificationTap(
                                    screen: item.targetScreen ?? '',
                                    targetId: item.targetId ?? '',
                                  ),
                                );
                            }
                          },
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The courier's duty switch, the one strong element of the home screen:
/// a large dark-green panel while receiving requests, and a single clear
/// button to start when not.
class _AvailabilityCard extends StatelessWidget {
  const _AvailabilityCard({required this.controller});
  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final busy = controller.hasActiveTask;
    final on = controller.available;
    final blocked = !controller.nearbyEnabled;
    final switching = controller.switching;
    final error = controller.error;

    if (on) {
      return Container(
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 14),
        decoration: BoxDecoration(
          color: const Color(0xFF065F46),
          borderRadius: BorderRadius.circular(22),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 12,
                  height: 12,
                  decoration: BoxDecoration(
                    color: const Color(0xFF34D399),
                    shape: BoxShape.circle,
                    boxShadow: [
                      BoxShadow(color: const Color(0xFF34D399).withValues(alpha: 0.45), blurRadius: 0, spreadRadius: 5),
                    ],
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Text('أنت متاح للطلبات', style: courierText(19, weight: FontWeight.w900, color: Colors.white)),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'يرنّ الهاتف عند أي طلب قريب، حتى والشاشة مقفلة.',
              style: courierText(13, color: const Color(0xFFD1FAE5), height: 1.5),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                const Icon(Icons.my_location_rounded, size: 15, color: Color(0xFFA7F3D0)),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    controller.lastShared == null
                        ? 'جارٍ إرسال موقعك...'
                        : 'آخر تحديث للموقع ${courierClock(controller.lastShared!)}',
                    key: const ValueKey('courier-last-shared'),
                    style: courierText(12, weight: FontWeight.w700, color: const Color(0xFFA7F3D0)),
                  ),
                ),
                OutlinedButton(
                  key: const ValueKey('courier-available'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.white,
                    side: const BorderSide(color: Color(0x66FFFFFF)),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    textStyle: courierText(13, weight: FontWeight.w800),
                  ),
                  onPressed: switching ? null : () => controller.setAvailable(false),
                  child: switching
                      ? const SizedBox.square(dimension: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : const Text('إيقاف'),
                ),
              ],
            ),
          ],
        ),
      );
    }

    final storeCourier = controller.profile?.storeCourier ?? false;
    final String title;
    final String text;
    final offDuty = controller.offDuty;
    if (offDuty && !busy) {
      title = 'أنت متوقف عن العمل';
      text = storeCourier
          ? 'يظهر للمتجر أنك متوقف الآن. ابدأ العمل عندما تعود.'
          : 'لن تصلك الطلبات القريبة حتى تبدأ العمل.';
    } else if (storeCourier && !busy) {
      title = 'مندوب متجر';
      text = 'طلبات متجرك تصلك هنا مباشرة مع إشعار ورنين، ولا تحتاج تفعيل استقبال الطلبات القريبة.';
    } else if (busy) {
      title = 'معك طلب الآن';
      text = 'بعد تسليمه تستطيع استقبال طلبات جديدة.';
    } else if (blocked) {
      title = 'الطلبات القريبة متوقفة';
      text = 'أوقفتها الإدارة مؤقتًا. ستصلك الطلبات التي تسندها لك الإدارة.';
    } else {
      title = 'أنت غير متاح';
      text = 'ابدأ لتصلك طلبات المتاجر القريبة منك.';
    }
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: CourierColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 12,
                height: 12,
                decoration: BoxDecoration(
                  color: storeCourier && !busy && !offDuty ? const Color(0xFF34D399) : const Color(0xFFCBD5E1),
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(child: Text(title, style: courierText(18, weight: FontWeight.w900))),
            ],
          ),
          const SizedBox(height: 6),
          Text(text, style: courierText(13, color: CourierColors.muted, height: 1.5)),
          if (offDuty && !busy && (storeCourier || blocked)) ...[
            const SizedBox(height: 16),
            FilledButton.icon(
              key: const ValueKey('courier-start-work'),
              style: courierPrimaryButton(const Color(0xFF059669)),
              onPressed: controller.changingDuty ? null : () => controller.setWorking(true),
              icon: const Icon(Icons.power_settings_new_rounded),
              label: const Text('ابدأ العمل'),
            ),
          ],
          if (!busy && !blocked && !storeCourier) ...[
            const SizedBox(height: 16),
            FilledButton.icon(
              key: const ValueKey('courier-available'),
              style: courierPrimaryButton(const Color(0xFF059669)),
              onPressed: switching ? null : () => startReceiving(context, controller),
              icon: switching
                  ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.power_settings_new_rounded),
              label: Text(switching ? 'جارٍ تحديد موقعك...' : 'ابدأ استقبال الطلبات'),
            ),
          ],
          if (error != null && (!storeCourier || offDuty)) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(12)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.error_outline_rounded, size: 18, color: CourierColors.red),
                  const SizedBox(width: 8),
                  Expanded(child: Text(error, style: courierText(12, weight: FontWeight.w700, color: CourierColors.red))),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// What the courier sees with no orders: waiting when available, and the
/// way to start when not.
class _Waiting extends StatefulWidget {
  const _Waiting({required this.available});
  final bool available;

  @override
  State<_Waiting> createState() => _WaitingState();
}

/// The Sangoub scooter waits for the next order: it floats over a moving
/// road with a soft glow while the courier is available, and rests in grey
/// when they are not. Tests and "remove animations" keep it still.
class _WaitingState extends State<_Waiting> with SingleTickerProviderStateMixin {
  static final bool _underTest =
      !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');
  late final AnimationController _motion = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2400),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(covariant _Waiting oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  void _sync() {
    final still = _underTest || MediaQuery.of(context).disableAnimations;
    if (widget.available && !still) {
      if (!_motion.isAnimating) _motion.repeat();
    } else {
      _motion.stop();
      _motion.value = 0;
    }
  }

  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final available = widget.available;
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
      child: Column(
        children: [
          SizedBox(
            width: 220,
            height: 190,
            child: AnimatedBuilder(
              animation: _motion,
              builder: (context, _) {
                final wave = math.sin(_motion.value * 2 * math.pi);
                final glow = available ? 0.55 + 0.25 * wave : 0.0;
                return Stack(
                  alignment: Alignment.center,
                  children: [
                    Container(
                      width: 170,
                      height: 170,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: RadialGradient(
                          colors: [
                            (available ? CourierColors.orange : CourierColors.line).withValues(alpha: available ? 0.28 * glow : 0.35),
                            (available ? CourierColors.orange : CourierColors.line).withValues(alpha: 0),
                          ],
                        ),
                      ),
                    ),
                    Positioned(
                      bottom: 18,
                      left: 20,
                      right: 20,
                      child: _Road(progress: _motion.value, active: available),
                    ),
                    Positioned(
                      bottom: 26 - (available ? 4 * wave : 0),
                      child: Opacity(
                        opacity: available ? 1 : 0.55,
                        child: ColorFiltered(
                          colorFilter: available
                              ? const ColorFilter.mode(Colors.transparent, BlendMode.dst)
                              : const ColorFilter.matrix(<double>[
                                  0.33, 0.33, 0.33, 0, 0,
                                  0.33, 0.33, 0.33, 0, 0,
                                  0.33, 0.33, 0.33, 0, 0,
                                  0, 0, 0, 1, 0,
                                ]),
                          child: Image.asset(
                            'assets/images/volt_scooter.webp',
                            width: 138,
                            height: 136,
                            fit: BoxFit.contain,
                            errorBuilder: (_, _, _) => Icon(
                              Icons.two_wheeler_rounded,
                              size: 72,
                              color: available ? CourierColors.orange : CourierColors.muted,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
          const SizedBox(height: 6),
          Text(
            available ? 'بانتظار طلب جديد' : 'لا توجد مهام الآن',
            style: courierText(17, weight: FontWeight.w900),
          ),
          const SizedBox(height: 6),
          Text(
            available
                ? 'خليك قريب من المتاجر. سيرنّ الهاتف عندما يطلبك متجر قريب، وما تسنده لك الإدارة يظهر هنا مباشرة.'
                : 'ابدأ استقبال الطلبات لتصلك طلبات المتاجر القريبة.',
            textAlign: TextAlign.center,
            style: courierText(13, color: CourierColors.muted, height: 1.7),
          ),
        ],
      ),
    );
  }
}

/// Dashes that slide under the scooter so it looks on the move.
class _Road extends StatelessWidget {
  const _Road({required this.progress, required this.active});
  final double progress;
  final bool active;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 6,
    child: CustomPaint(painter: _RoadPainter(progress: progress, active: active)),
  );
}

class _RoadPainter extends CustomPainter {
  _RoadPainter({required this.progress, required this.active});
  final double progress;
  final bool active;

  @override
  void paint(Canvas canvas, Size size) {
    final base = Paint()
      ..color = const Color(0xFFE2E8F0)
      ..strokeWidth = 3
      ..strokeCap = StrokeCap.round;
    final y = size.height / 2;
    canvas.drawLine(Offset(0, y), Offset(size.width, y), base);
    if (!active) return;
    const dash = 18.0;
    const gap = 16.0;
    final dashes = Paint()
      ..color = CourierColors.orange.withValues(alpha: 0.7)
      ..strokeWidth = 3
      ..strokeCap = StrokeCap.round;
    // The scooter faces left, so the road runs to the right.
    var x = -dash - gap + progress * 2 * (dash + gap);
    while (x < size.width) {
      final from = x.clamp(0.0, size.width);
      final to = (x + dash).clamp(0.0, size.width);
      if (to > from) canvas.drawLine(Offset(from, y), Offset(to, y), dashes);
      x += dash + gap;
    }
  }

  @override
  bool shouldRepaint(_RoadPainter old) => old.progress != progress || old.active != active;
}

class _NearbyRequestDialog extends StatefulWidget {
  const _NearbyRequestDialog({required this.request});
  final CourierDispatchRequest request;

  @override
  State<_NearbyRequestDialog> createState() => _NearbyRequestDialogState();
}

class _NearbyRequestDialogState extends State<_NearbyRequestDialog> {
  late Timer _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      if (_secondsLeft <= 0) {
        Navigator.of(context).pop();
      } else {
        setState(() {});
      }
    });
  }

  int get _secondsLeft =>
      widget.request.expiresAt.difference(DateTime.now()).inSeconds;

  @override
  void dispose() {
    _tick.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final left = _secondsLeft.clamp(0, 60);
    final request = widget.request;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Dialog(
        insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              color: AppColors.primary,
              padding: const EdgeInsets.fromLTRB(20, 22, 20, 22),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('طلب توصيل قريب منك', style: courierText(13, weight: FontWeight.w700, color: Colors.white70)),
                        const SizedBox(height: 4),
                        Text(
                          request.storeName,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: courierText(22, weight: FontWeight.w900, color: Colors.white, height: 1.3),
                        ),
                        if (request.orderNumber.isNotEmpty)
                          Text('طلب #${request.orderNumber}', style: courierText(13, weight: FontWeight.w700, color: Colors.white)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  SizedBox.square(
                    dimension: 64,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        SizedBox.expand(
                          child: CircularProgressIndicator(
                            value: left / 60,
                            strokeWidth: 5,
                            color: Colors.white,
                            backgroundColor: Colors.white24,
                          ),
                        ),
                        Text('$left', style: courierText(20, weight: FontWeight.w900, color: Colors.white)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (request.pay != null) ...[
                    _OfferPay(pay: request.pay!),
                    const SizedBox(height: 14),
                  ],
                  Text(
                    'اقبل خلال $left ثانية، وإلا يذهب الطلب لمندوب آخر.',
                    textAlign: TextAlign.center,
                    style: courierText(13, color: CourierColors.muted),
                  ),
                  const SizedBox(height: 16),
                  FilledButton(
                    key: const ValueKey('courier-request-accept'),
                    style: courierPrimaryButton(const Color(0xFF059669)).copyWith(
                      minimumSize: const WidgetStatePropertyAll(Size.fromHeight(58)),
                    ),
                    onPressed: () => Navigator.of(context).pop(true),
                    child: Text('قبول الطلب', style: courierText(18, weight: FontWeight.w900, color: Colors.white)),
                  ),
                  const SizedBox(height: 6),
                  TextButton(
                    key: const ValueKey('courier-request-decline'),
                    onPressed: () => Navigator.of(context).pop(false),
                    child: Text('رفض', style: courierText(14, weight: FontWeight.w700, color: CourierColors.muted)),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// What the courier keeps from this trip, and how it adds up.
class _OfferPay extends StatelessWidget {
  const _OfferPay({required this.pay});
  final CourierTripPay pay;

  static String _amount(double value) =>
      value == value.roundToDouble() ? value.toStringAsFixed(0) : value.toStringAsFixed(2);

  @override
  Widget build(BuildContext context) {
    final parts = [
      'توصيل ${_amount(pay.fee)}',
      if (pay.commission > 0) 'ناقص عمولة ${_amount(pay.commission)}',
      if (pay.tip > 0) 'زائد إكرامية ${_amount(pay.tip)}',
    ];
    return Column(
      key: const ValueKey('courier-request-pay'),
      children: [
        Text('صافي ربحك', style: courierText(13, weight: FontWeight.w700, color: CourierColors.muted)),
        Text(
          '${_amount(pay.net)} ج.م',
          style: courierText(30, weight: FontWeight.w900, color: const Color(0xFF047857), height: 1.3),
        ),
        if (parts.length > 1)
          Text(parts.join('، '), textAlign: TextAlign.center, style: courierText(12, color: CourierColors.muted)),
      ],
    );
  }
}

const _batteryTipKey = 'courier_battery_tip_shown_v1';

/// Starts nearby requests. The first time on Android, tells the courier to
/// let Sangoub run without battery limits: otherwise the phone may stop the
/// app once it is closed, and the stores stop seeing the courier.
Future<void> startReceiving(BuildContext context, CourierController controller) async {
  if (!kIsWeb && Platform.isAndroid) {
    var shown = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      shown = prefs.getBool(_batteryTipKey) ?? false;
      if (!shown) await prefs.setBool(_batteryTipKey, true);
    } catch (_) {}
    if (!shown && context.mounted) {
      final open = await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          key: const ValueKey('courier-battery-tip'),
          title: Text('خليك متاح والتطبيق مقفول', style: courierText(17, weight: FontWeight.w900)),
          content: Text(
            'هتفضل متاح للمحلات القريبة حتى لو قفلت التطبيق، طول ما إشعار «أنت متاح» ظاهر. '
            'عشان الموبايل مايوقفوش لوحده: من الإعدادات افتح «البطارية» واختار «بدون قيود». '
            'ولما تخلص شغلك اضغط «غير متاح».',
            style: courierText(14, height: 1.6),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialog).pop(false),
              child: const Text('بعدين'),
            ),
            FilledButton(
              key: const ValueKey('courier-battery-settings'),
              onPressed: () => Navigator.of(dialog).pop(true),
              child: const Text('افتح الإعدادات'),
            ),
          ],
        ),
      );
      if (open == true) unawaited(openAppSettings());
    }
  }
  await controller.setAvailable(true);
}
