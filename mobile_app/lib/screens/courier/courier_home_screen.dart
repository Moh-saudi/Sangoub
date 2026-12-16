import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/courier_profile.dart';
import '../../core/services/courier_service.dart';
import '../../core/services/notification_service.dart';
import '../../core/services/volt_service.dart';
import '../../models/volt_request.dart';
import '../../providers/auth_provider.dart';
import '../../providers/courier_controller.dart';
import '../../providers/notification_inbox_provider.dart';
import '../../widgets/app_image.dart';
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
  State<CourierHomeScreen> createState() => _CourierHomeScreenState();
}

class _CourierHomeScreenState extends State<CourierHomeScreen>
    with WidgetsBindingObserver {
  late final CourierController _controller;
  AudioPlayer? _ring;
  bool _requestOpen = false;
  int _tab = 0;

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
    unawaited(_ring?.dispose());
    if (widget.controller == null) _controller.dispose();
    super.dispose();
  }

  Future<void> _startRinging() async {
    try {
      final player = _ring ??= AudioPlayer();
      await player.setReleaseMode(ReleaseMode.loop);
      await player.play(AssetSource('sounds/sangoub_chime.wav'));
    } catch (_) {
      // Vibration below still tells the courier.
    }
    unawaited(HapticFeedback.heavyImpact());
  }

  Future<void> _stopRinging() async {
    try {
      await _ring?.stop();
    } catch (_) {}
  }

  Future<void> _showRequest(CourierDispatchRequest request) async {
    if (!mounted || _requestOpen) return;
    _requestOpen = true;
    unawaited(_startRinging());
    final accept = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => _NearbyRequestDialog(request: request),
    );
    await _stopRinging();
    _requestOpen = false;
    if (!mounted || accept == null) return;
    final assigned = await _controller.respond(request, accept);
    if (!mounted) return;
    if (accept) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            assigned
                ? 'الطلب أصبح معك. توجّه إلى ${request.storeName}.'
                : _controller.error ?? 'لم يعد الطلب متاحًا.',
          ),
        ),
      );
      if (assigned) _select(0);
    }
    // Another request may have arrived while this one was open.
    final next = _controller.requests
        .where((item) => item.id != request.id)
        .firstOrNull;
    if (next != null) unawaited(_showRequest(next));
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

  void _select(int tab) => setState(() {
    _tab = tab;
    _opened.add(tab);
  });

  void _openOrder(String orderId) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CourierOrderScreen(orderId: orderId, controller: _controller),
      ),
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
                                onEnable: () => _checkPush(openSettings: true),
                              )
                            : null,
                      ),
                      if (_opened.contains(1))
                        CourierHistoryTab(service: _controller.service)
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

/// Who is signed in, the connection to new requests, and today's numbers.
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
    final details = [
      (profile?.approved ?? true) ? 'مندوب معتمد' : 'بانتظار الاعتماد',
      ?profile?.vehicleName,
      if ((profile?.vehiclePlate ?? '').isNotEmpty) profile!.vehiclePlate,
    ].join('  ·  ');
    return Container(
      color: AppColors.navy,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 8, 14),
          child: Column(
            children: [
              Row(
                children: [
                  GestureDetector(
                    onTap: onProfile,
                    child: Stack(
                      clipBehavior: Clip.none,
                      children: [
                        profile?.avatarUrl == null
                            ? Container(
                                width: 46,
                                height: 46,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.12),
                                  borderRadius: BorderRadius.circular(16),
                                ),
                                child: Text(
                                  name.isEmpty ? 'ك' : name.characters.first,
                                  style: courierText(20, weight: FontWeight.w900, color: Colors.white),
                                ),
                              )
                            : AppImage(
                                urlOrPath: profile!.avatarUrl,
                                width: 46,
                                height: 46,
                                borderRadius: BorderRadius.circular(16),
                                fallbackIcon: Icons.person_rounded,
                              ),
                        PositionedDirectional(
                          bottom: -2,
                          end: -2,
                          child: Container(
                            width: 14,
                            height: 14,
                            decoration: BoxDecoration(
                              color: controller.available ? const Color(0xFF10B981) : const Color(0xFF94A3B8),
                              shape: BoxShape.circle,
                              border: Border.all(color: AppColors.navy, width: 2),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name.isEmpty ? 'كابتن سنجوب' : 'الكابتن $name',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: courierText(17, weight: FontWeight.w900, color: Colors.white),
                        ),
                        Text(details, maxLines: 1, overflow: TextOverflow.ellipsis, style: courierText(12, color: Colors.white70)),
                      ],
                    ),
                  ),
                  if (onNotifications != null)
                    IconButton(
                      key: const ValueKey('courier-notifications'),
                      tooltip: 'الإشعارات',
                      onPressed: onNotifications,
                      icon: Badge(
                        isLabelVisible: unread > 0,
                        label: Text(unread > 9 ? '9+' : '$unread'),
                        backgroundColor: CourierColors.orange,
                        child: const Icon(Icons.notifications_rounded, color: Colors.white),
                      ),
                    ),
                  IconButton(
                    key: const ValueKey('courier-sign-out'),
                    tooltip: 'تسجيل الخروج',
                    onPressed: onSignOut,
                    icon: const Icon(Icons.logout_rounded, color: Colors.white70),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Padding(
                padding: const EdgeInsetsDirectional.only(end: 8),
                child: Row(
                  children: [
                    _HeaderStat(label: 'مهامي الآن', value: '${controller.tasks.length + controller.voltRequests.length}'),
                    const SizedBox(width: 8),
                    _HeaderStat(label: 'توصيلات اليوم', value: today == null ? '-' : '${today.count}'),
                    const SizedBox(width: 8),
                    _HeaderStat(label: 'كاش للتوريد', value: today == null ? '-' : courierShortMoney(today.cash)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HeaderStat extends StatelessWidget {
  const _HeaderStat({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Container(
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        children: [
          Text(value, style: courierText(16, weight: FontWeight.w900, color: Colors.white)),
          Text(label, style: courierText(11, color: Colors.white70)),
        ],
      ),
    ),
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
        const SizedBox(height: 16),
        Row(
          children: [
            Text('طلباتي الحالية', style: courierText(16, weight: FontWeight.w800)),
            const SizedBox(width: 8),
            if (controller.tasks.isNotEmpty)
              CourierBadge('${controller.tasks.length}', color: Colors.white, background: CourierColors.orange),
            const Spacer(),
            TextButton.icon(
              onPressed: controller.refreshTasks,
              icon: const Icon(Icons.refresh_rounded, size: 18, color: CourierColors.orange),
              label: Text('تحديث', style: courierText(13, weight: FontWeight.w800)),
            ),
          ],
        ),
        const SizedBox(height: 4),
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
          CourierEmpty(
            icon: Icons.inventory_2_rounded,
            title: 'لا توجد مهام الآن',
            text: controller.available
                ? 'أنت متاح. عندما يطلبك متجر قريب يرنّ الهاتف، وتظهر هنا الطلبات التي تقبلها أو تسندها لك الإدارة.'
                : 'فعّل "متاح" لتصلك الطلبات القريبة. الطلبات التي تسندها لك الإدارة تظهر هنا أيضًا.',
          )
        else
          for (final task in controller.tasks)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: _TaskCard(
                key: ValueKey('courier-task-${task.id}'),
                task: task,
                onOpen: () => onOpen(task.id),
              ),
            ),
      ],
    ),
  );
}

class _TaskCard extends StatelessWidget {
  const _TaskCard({super.key, required this.task, required this.onOpen});

  final CourierTask task;
  final VoidCallback onOpen;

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
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(22),
        side: const BorderSide(color: CourierColors.line),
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
                  if (task.createdAt != null)
                    Text(courierElapsed(task.createdAt), style: courierText(11, color: CourierColors.muted)),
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
              const SizedBox(height: 4),
              if (stores.isNotEmpty)
                _Line(icon: Icons.storefront_rounded, text: 'من $stores'),
              _Line(icon: Icons.location_on_rounded, text: task.address.isEmpty ? 'العنوان في التفاصيل' : task.address),
              if (task.amountToCollect > 0)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    'حصّل نقدًا ${courierMoney(task.amountToCollect)}',
                    style: courierText(13, weight: FontWeight.w800, color: CourierColors.amber),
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

class _Line extends StatelessWidget {
  const _Line({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 16, color: CourierColors.muted),
        const SizedBox(width: 6),
        Expanded(
          child: Text(text, maxLines: 2, overflow: TextOverflow.ellipsis, style: courierText(13, color: CourierColors.body)),
        ),
      ],
    ),
  );
}

/// A Volt trip: a customer asks a courier to carry something from one point
/// to another. The courier prices it, then picks it up and delivers it.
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
    final messenger = ScaffoldMessenger.of(context);
    try {
      await action(volt);
      await widget.controller.refreshVolt();
    } on ApiRequestException catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(error.message)));
    } catch (error) {
      messenger.showSnackBar(SnackBar(content: Text('$error')));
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
  const _NotificationsSheet({required this.onOrder});

  final ValueChanged<String> onOrder;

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
                            final target = item.targetId;
                            if (target != null && target.isNotEmpty) {
                              Navigator.of(context).pop();
                              onOrder(target);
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

class _AvailabilityCard extends StatelessWidget {
  const _AvailabilityCard({required this.controller});
  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final busy = controller.hasActiveTask;
    final on = controller.available;
    final String status;
    if (busy) {
      status = 'معك طلب الآن. تصلك الطلبات القريبة بعد تسليمه.';
    } else if (!controller.nearbyEnabled) {
      status = 'الطلبات القريبة متوقفة من الإدارة حاليًا.';
    } else if (on) {
      status =
          'تصلك الطلبات القريبة حتى لو أقفلت الشاشة. موقعك يتحدّث كل نصف دقيقة.';
    } else {
      status = 'فعّل "متاح" لتصلك الطلبات القريبة منك.';
    }
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: on ? const Color(0xFFECFDF5) : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: on ? const Color(0xFF10B981) : const Color(0xFFE2E8F0),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  on ? 'أنت متاح' : 'غير متاح',
                  style: GoogleFonts.cairo(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: on ? const Color(0xFF047857) : AppColors.textPrimary,
                  ),
                ),
              ),
              if (controller.switching)
                const SizedBox.square(
                  dimension: 24,
                  child: CircularProgressIndicator(strokeWidth: 2.5),
                )
              else
                Switch(
                  key: const ValueKey('courier-available'),
                  value: on,
                  activeThumbColor: const Color(0xFF10B981),
                  onChanged: busy || !controller.nearbyEnabled
                      ? null
                      : controller.setAvailable,
                ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            status,
            style: GoogleFonts.cairo(fontSize: 13, color: const Color(0xFF475569)),
          ),
          if (on && controller.lastShared != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'آخر إرسال لموقعك: ${TimeOfDay.fromDateTime(controller.lastShared!).format(context)}',
                key: const ValueKey('courier-last-shared'),
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: const Color(0xFF047857),
                ),
              ),
            ),
          if (controller.error != null) ...[
            const SizedBox(height: 8),
            Text(
              controller.error!,
              style: GoogleFonts.cairo(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: const Color(0xFFB91C1C),
              ),
            ),
          ],
        ],
      ),
    );
  }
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
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Dialog(
        insetPadding: const EdgeInsets.all(20),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'طلب توصيل قريب منك',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(
                  fontSize: 20,
                  fontWeight: FontWeight.w900,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '${widget.request.storeName} يطلبك لتوصيل الطلب #${widget.request.orderNumber}',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(fontSize: 15, color: const Color(0xFF334155)),
              ),
              const SizedBox(height: 16),
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: LinearProgressIndicator(
                  value: left / 60,
                  minHeight: 8,
                  color: AppColors.primary,
                  backgroundColor: const Color(0xFFFFE4D5),
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'باقي $left ثانية',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(fontSize: 13, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 16),
              FilledButton(
                key: const ValueKey('courier-request-accept'),
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF059669),
                  minimumSize: const Size.fromHeight(54),
                ),
                onPressed: () => Navigator.of(context).pop(true),
                child: Text(
                  'قبول الطلب',
                  style: GoogleFonts.cairo(fontSize: 17, fontWeight: FontWeight.w800),
                ),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                key: const ValueKey('courier-request-decline'),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                ),
                onPressed: () => Navigator.of(context).pop(false),
                child: Text('رفض', style: GoogleFonts.cairo(fontWeight: FontWeight.w700)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

