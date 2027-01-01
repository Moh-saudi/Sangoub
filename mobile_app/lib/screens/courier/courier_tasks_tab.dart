import 'dart:async';
import 'dart:io' show Platform;
import 'dart:math' as math;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/services/courier_service.dart';
import '../../core/utils/arabic_time.dart';
import '../../design/design.dart';
import '../../providers/courier_controller.dart';
import 'courier_ui.dart';
import 'courier_volt_card.dart';

/// "الرئيسية": the orders in hand first, whether new ones arrive, and the
/// numbers of the day.
class CourierTasksTab extends StatelessWidget {
  const CourierTasksTab({
    super.key,
    required this.controller,
    required this.onOpen,
    this.reminder,
  });

  final CourierController controller;
  final ValueChanged<String> onOpen;

  /// What the courier should put right first, such as silent notifications.
  final Widget? reminder;

  @override
  Widget build(BuildContext context) {
    final tasks = controller.tasks;
    final volt = controller.voltRequests;
    final today = controller.earnings?.today;
    return RefreshIndicator(
      onRefresh: controller.refreshTasks,
      child: ListView(
        padding: appListPadding(context),
        children: [
          if (reminder != null) ...[reminder!, const SizedBox(height: Gap.m)],
          if (tasks.isNotEmpty) ...[
            Text('معاك دلوقتي', style: context.type.title()),
            const SizedBox(height: Gap.s),
            _AgingTasks(tasks: tasks, onOpen: onOpen),
          ],
          if (volt.isNotEmpty) ...[
            Text('طلبات فولت (${volt.length})', style: context.type.title()),
            const SizedBox(height: Gap.s),
            for (final trip in volt)
              Padding(
                padding: const EdgeInsets.only(bottom: Gap.m),
                child: CourierVoltCard(
                  key: ValueKey('volt-${trip.id}'),
                  trip: trip,
                  controller: controller,
                ),
              ),
          ],
          _AvailabilityCard(controller: controller),
          const SizedBox(height: Gap.m),
          AppCard(
            padding: const EdgeInsets.symmetric(vertical: Gap.m),
            child: CourierNumbers([
              (today == null ? '-' : '${today.count}', 'توصيلات النهارده'),
              (
                today == null ? '-' : courierShortMoney(today.cash),
                'كاش النهارده',
              ),
              (
                today == null ? '-' : courierShortMoney(today.tips),
                'إكراميات ليك',
              ),
            ]),
          ),
          if (controller.loadingTasks)
            const AppLoading()
          else if (controller.tasksError != null && tasks.isEmpty)
            AppNotice(
              icon: Icons.wifi_off_rounded,
              title: 'الطلبات ما اتحمّلتش',
              text: 'اتأكد من الإنترنت وجرّب تاني.',
              action: 'حاول تاني',
              onAction: controller.refreshTasks,
            )
          else if (tasks.isEmpty)
            _Waiting(
              available:
                  controller.available ||
                  (controller.profile?.storeCourier ?? false) &&
                      !controller.offDuty,
            ),
        ],
      ),
    );
  }
}

/// Something the courier should put right, with the button that does it.
class CourierReminder extends StatelessWidget {
  const CourierReminder({
    super.key,
    required this.icon,
    required this.title,
    required this.text,
    required this.action,
    required this.onAction,
    this.tone = Tone.next,
    this.busy = false,
    this.onClose,
  });

  final IconData icon;
  final String title;
  final String text;
  final String action;
  final VoidCallback onAction;
  final Tone tone;
  final bool busy;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(Gap.m),
    decoration: BoxDecoration(color: tone.fill, borderRadius: Corner.large),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, color: tone.color),
            const SizedBox(width: Gap.s),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: context.type.title(color: tone.color)),
                  Text(text, style: context.type.body(color: Palette.body)),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: Gap.m),
        AppButtonRow(
          firstShare: 1.5,
          first: AppButton(
            action,
            color: tone == Tone.next ? Palette.primary : tone.color,
            busy: busy,
            onPressed: onAction,
          ),
          second: onClose == null
              ? null
              : AppButton.outlined('بعدين', onPressed: onClose),
        ),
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
    return Column(
      children: [
        for (final task in courierTaskOrder(widget.tasks))
          Padding(
            padding: const EdgeInsets.only(bottom: Gap.m),
            child: _TaskCard(
              key: ValueKey('courier-task-${task.id}'),
              task: task,
              waited: task.createdAt == null
                  ? null
                  : now.difference(task.createdAt!),
              onOpen: () => widget.onOpen(task.id),
            ),
          ),
      ],
    );
  }
}

/// Oldest first.
List<CourierTask> courierTaskOrder(List<CourierTask> tasks) {
  final now = DateTime.now();
  return [...tasks]
    ..sort((a, b) => (a.createdAt ?? now).compareTo(b.createdAt ?? now));
}

class _TaskCard extends StatelessWidget {
  const _TaskCard({
    super.key,
    required this.task,
    required this.onOpen,
    this.waited,
  });

  final CourierTask task;
  final VoidCallback onOpen;
  final Duration? waited;

  @override
  Widget build(BuildContext context) {
    final (state, tone, next) = task.onTheWay
        ? ('في الطريق للعميل', Tone.good, 'سلّم الطلب')
        : task.received
        ? ('استلمته', Tone.good, 'ابدأ التوصيل')
        : task.step == 1
        ? ('جاهز للاستلام', Tone.next, 'كود الاستلام')
        : ('المحل بيجهّز', Tone.calm, 'افتح الطلب');
    final minutes = waited?.inMinutes ?? 0;
    final late = minutes >= 5
        ? Tone.bad
        : minutes >= 3
        ? Tone.warn
        : Tone.calm;
    final store =
        task.readyPickup ??
        task.pickupPoints.where((point) => !point.pickedUp).firstOrNull;
    final toStore = !task.onTheWay && !task.received && store != null;
    final count = task.items.fold<int>(0, (sum, item) => sum + item.quantity);
    return Material(
      color: Palette.surface,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: Corner.large,
        side: BorderSide(
          color: late == Tone.calm ? Palette.line : late.color,
          width: late == Tone.calm ? 1 : 2,
        ),
      ),
      child: InkWell(
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(Gap.l),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '#${task.orderNumber}',
                      textDirection: TextDirection.ltr,
                      textAlign: TextAlign.right,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: context.type.page(),
                    ),
                  ),
                  if (waited != null) ...[
                    const SizedBox(width: Gap.s),
                    CourierBadge(
                      timeAgo(waited!),
                      tone: late,
                      icon: Icons.schedule_rounded,
                    ),
                  ],
                ],
              ),
              const SizedBox(height: Gap.xs),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: CourierBadge(state, tone: tone),
              ),
              const SizedBox(height: Gap.m),
              _RouteStops(task: task),
              const SizedBox(height: Gap.m),
              CourierMoneyLine(task: task),
              if (task.tip > 0) ...[
                const SizedBox(height: Gap.s),
                CourierTipLine(tip: task.tip),
              ],
              if (count > 0) ...[
                const SizedBox(height: Gap.s),
                Text(
                  arabicCount(
                    count,
                    one: 'قطعة واحدة',
                    two: 'قطعتين',
                    few: 'قطع',
                    many: 'قطعة',
                  ),
                  style: context.type.note(),
                ),
              ],
              const SizedBox(height: Gap.m),
              AppButtonRow(
                first: AppButton(
                  next,
                  key: ValueKey('courier-open-${task.id}'),
                  onPressed: onOpen,
                ),
                second: AppButton.outlined(
                  toStore ? 'طريق المحل' : 'طريق العميل',
                  icon: Icons.navigation_rounded,
                  onPressed: () => toStore
                      ? openCourierDirections(
                          latitude: store.latitude,
                          longitude: store.longitude,
                          address: '${store.name}، ${store.address}',
                        )
                      : openCourierDirections(
                          latitude: task.latitude,
                          longitude: task.longitude,
                          address: task.address,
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

/// What to take from the customer at the door.
class CourierMoneyLine extends StatelessWidget {
  const CourierMoneyLine({super.key, required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    if (task.amountToCollect > 0) {
      return CourierLine(
        icon: Icons.payments_rounded,
        text: 'خد كاش من العميل',
        value: courierShortMoney(task.amountToCollect),
        tone: Tone.warn,
      );
    }
    if (task.needsTransferConfirmation) {
      return CourierLine(
        icon: Icons.receipt_long_rounded,
        text:
            '${courierPaymentName(task.paymentMethod)}: ماتاخدش كاش. '
            'صوّر إيصال التحويل من موبايل العميل.',
        tone: Tone.warn,
      );
    }
    if (task.paidOnline) {
      return const CourierLine(
        icon: Icons.verified_rounded,
        text: 'مدفوع. ماتاخدش فلوس من العميل.',
        tone: Tone.good,
      );
    }
    return CourierLine(
      icon: Icons.account_balance_wallet_rounded,
      text: courierPaymentName(task.paymentMethod),
      value: courierShortMoney(task.total),
      tone: Tone.calm,
    );
  }
}

/// The customer's tip: the courier's alone, and nobody else sees it.
class CourierTipLine extends StatelessWidget {
  const CourierTipLine({super.key, required this.tip});
  final double tip;

  @override
  Widget build(BuildContext context) => CourierLine(
    key: const ValueKey('courier-tip'),
    icon: Icons.volunteer_activism_rounded,
    text: 'إكرامية العميل ليك',
    value: courierShortMoney(tip),
    tone: Tone.good,
  );
}

/// The store, then the customer, joined by the road between them.
class _RouteStops extends StatelessWidget {
  const _RouteStops({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    final stores = task.pickupPoints.map((point) => point.name).join('، ');
    final done = task.received || task.onTheWay;
    Widget stop(String label, String name, {int lines = 1}) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: context.type.note()),
        Text(
          name,
          maxLines: lines,
          overflow: TextOverflow.ellipsis,
          style: context.type.body(strong: true),
        ),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Opacity(
              opacity: done ? 0.5 : 1,
              child: StoreLogo(
                url: task.pickupPoints.firstOrNull?.logoUrl,
                size: 40,
              ),
            ),
            const SizedBox(width: Gap.m),
            Expanded(
              child: stop(
                done ? 'استلمته من' : 'استلم من',
                stores.isEmpty ? 'المحل' : stores,
              ),
            ),
          ],
        ),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: Container(
            width: 2,
            height: Gap.m,
            margin: const EdgeInsetsDirectional.only(start: 19),
            color: Palette.line,
          ),
        ),
        Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: const BoxDecoration(
                color: Palette.successSoft,
                borderRadius: Corner.medium,
              ),
              child: const Icon(Icons.person_rounded, color: Palette.success),
            ),
            const SizedBox(width: Gap.m),
            Expanded(
              child: stop(
                'سلّم لـ ${task.customerName}',
                task.address.isEmpty ? 'العنوان جوه الطلب' : task.address,
                lines: 2,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// The courier's duty switch, the one strong element of an empty home page:
/// a green panel while receiving requests, and a single clear button to
/// start when not.
class _AvailabilityCard extends StatelessWidget {
  const _AvailabilityCard({required this.controller});
  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final busy = controller.hasActiveTask;
    final blocked = !controller.nearbyEnabled;
    final switching = controller.switching;
    final error = controller.error;
    if (controller.available) return _available(context, switching);

    final storeCourier = controller.profile?.storeCourier ?? false;
    final offDuty = controller.offDuty;
    final problem = error != null && (!storeCourier || offDuty)
        ? AppNote.problem(error)
        : null;
    if (busy) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const AppNote('بعد ما تسلّم اللي معاك هتوصلك الطلبات الجديدة.'),
          if (problem != null) ...[const SizedBox(height: Gap.s), problem],
        ],
      );
    }
    final (title, text) = offDuty
        ? (
            'إنت واقف دلوقتي',
            storeCourier
                ? 'المحل شايف إنك واقف. ابدأ لما ترجع.'
                : 'الطلبات القريبة مش هتوصلك غير لما تبدأ الشغل.',
          )
        : storeCourier
        ? ('مندوب متجر', 'طلبات متجرك بتوصلك هنا لوحدها وبترن.')
        : blocked
        ? (
            'الطلبات القريبة واقفة',
            'الإدارة وقّفتها شوية. اللي الإدارة تديهولك هيوصلك عادي.',
          )
        : ('إنت مش متاح', 'ابدأ عشان توصلك طلبات المحلات القريبة منك.');
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              _Dot(
                color: storeCourier && !offDuty
                    ? Palette.success
                    : Palette.muted,
              ),
              const SizedBox(width: Gap.s),
              Expanded(child: Text(title, style: context.type.page())),
            ],
          ),
          Text(text, style: context.type.body(color: Palette.body)),
          if (offDuty && (storeCourier || blocked)) ...[
            const SizedBox(height: Gap.l),
            AppButton(
              'ابدأ الشغل',
              key: const ValueKey('courier-start-work'),
              main: true,
              color: Palette.success,
              icon: Icons.power_settings_new_rounded,
              busy: controller.changingDuty,
              onPressed: () => controller.setWorking(true),
            ),
          ] else if (!blocked && !storeCourier) ...[
            const SizedBox(height: Gap.l),
            AppButton(
              'ابدأ استقبال الطلبات',
              key: const ValueKey('courier-available'),
              main: true,
              color: Palette.success,
              icon: Icons.power_settings_new_rounded,
              busy: switching,
              onPressed: () => startReceiving(context, controller),
            ),
            if (switching)
              Padding(
                padding: const EdgeInsets.only(top: Gap.s),
                child: Text(
                  'بنحدد مكانك...',
                  textAlign: TextAlign.center,
                  style: context.type.note(),
                ),
              ),
          ],
          if (problem != null) ...[const SizedBox(height: Gap.m), problem],
        ],
      ),
    );
  }

  Widget _available(BuildContext context, bool switching) => Container(
    padding: const EdgeInsets.all(Gap.l),
    decoration: const BoxDecoration(
      color: Palette.success,
      borderRadius: Corner.large,
    ),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const _Dot(color: Palette.surface),
                  const SizedBox(width: Gap.s),
                  Expanded(
                    child: Text(
                      'إنت متاح للطلبات',
                      style: context.type.page(color: Palette.surface),
                    ),
                  ),
                ],
              ),
              Text(
                'الموبايل هيرن لأي طلب قريب، حتى والشاشة مقفولة.',
                style: context.type.body(color: Palette.successSoft),
              ),
              Text(
                controller.lastShared == null
                    ? 'بنبعت مكانك...'
                    : 'مكانك اتبعت ${courierClock(controller.lastShared!)}',
                key: const ValueKey('courier-last-shared'),
                style: context.type.note(color: Palette.successSoft),
              ),
            ],
          ),
        ),
        const SizedBox(width: Gap.m),
        AppButton.outlined(
          'وقّف',
          key: const ValueKey('courier-available'),
          busy: switching,
          onPressed: () => controller.setAvailable(false),
        ),
      ],
    ),
  );
}

class _Dot extends StatelessWidget {
  const _Dot({required this.color});
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    width: 12,
    height: 12,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

/// What the courier sees with no orders.
class _Waiting extends StatefulWidget {
  const _Waiting({required this.available});
  final bool available;

  @override
  State<_Waiting> createState() => _WaitingState();
}

/// The Sangoub scooter waits for the next order: it floats over a moving
/// road while the courier is available, and rests in grey when they are not.
/// Tests and "remove animations" keep it still.
class _WaitingState extends State<_Waiting>
    with SingleTickerProviderStateMixin {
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
    final still = _underTest || MediaQuery.disableAnimationsOf(context);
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

  static const _grey = ColorFilter.matrix(<double>[
    0.33, 0.33, 0.33, 0, 0, //
    0.33, 0.33, 0.33, 0, 0, //
    0.33, 0.33, 0.33, 0, 0, //
    0, 0, 0, 1, 0, //
  ]);

  @override
  Widget build(BuildContext context) {
    final available = widget.available;
    final scooter = Image.asset(
      'assets/images/volt_scooter.webp',
      width: 138,
      height: 136,
      fit: BoxFit.contain,
      excludeFromSemantics: true,
      errorBuilder: (_, _, _) =>
          const Icon(Icons.two_wheeler_rounded, size: 72, color: Palette.muted),
    );
    return Padding(
      padding: const EdgeInsets.only(top: Gap.xl),
      child: Column(
        children: [
          SizedBox(
            width: 200,
            height: 156,
            child: AnimatedBuilder(
              animation: _motion,
              child: available
                  ? scooter
                  : Opacity(
                      opacity: 0.55,
                      child: ColorFiltered(colorFilter: _grey, child: scooter),
                    ),
              builder: (context, scooter) => Stack(
                alignment: Alignment.center,
                children: [
                  Positioned(
                    bottom: 6,
                    left: 10,
                    right: 10,
                    child: SizedBox(
                      height: 6,
                      child: CustomPaint(
                        painter: _RoadPainter(
                          progress: _motion.value,
                          active: available,
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    bottom: 14 - 4 * math.sin(_motion.value * 2 * math.pi),
                    child: scooter!,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: Gap.s),
          Text(
            available ? 'مستنيين طلب جديد' : 'مفيش طلبات معاك',
            style: context.type.title(),
          ),
          if (available)
            Text(
              'خليك قريب من المحلات.',
              textAlign: TextAlign.center,
              style: context.type.body(color: Palette.muted),
            ),
        ],
      ),
    );
  }
}

/// Dashes that slide under the scooter so it looks on the move.
class _RoadPainter extends CustomPainter {
  _RoadPainter({required this.progress, required this.active});
  final double progress;
  final bool active;

  @override
  void paint(Canvas canvas, Size size) {
    final base = Paint()
      ..color = Palette.line
      ..strokeWidth = 3
      ..strokeCap = StrokeCap.round;
    final y = size.height / 2;
    canvas.drawLine(Offset(0, y), Offset(size.width, y), base);
    if (!active) return;
    const dash = 18.0;
    const gap = 16.0;
    final dashes = Paint()
      ..color = Palette.primary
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
  bool shouldRepaint(_RoadPainter old) =>
      old.progress != progress || old.active != active;
}

const _batteryTipKey = 'courier_battery_tip_shown_v1';

/// Starts nearby requests. The first time on Android, tells the courier to
/// let Sangoub run without battery limits: otherwise the phone may stop the
/// app once it is closed, and the stores stop seeing the courier.
Future<void> startReceiving(
  BuildContext context,
  CourierController controller,
) async {
  if (!kIsWeb && Platform.isAndroid) {
    var shown = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      shown = prefs.getBool(_batteryTipKey) ?? false;
      if (!shown) await prefs.setBool(_batteryTipKey, true);
    } catch (_) {}
    if (!shown && context.mounted) {
      final open = await askApp(
        context,
        title: 'خليك متاح والتطبيق مقفول',
        text:
            'هتفضل متاح حتى لو قفلت التطبيق، طول ما إشعار «أنت متاح» ظاهر. '
            'عشان الموبايل مايوقفوش: من الإعدادات افتح «البطارية» واختار '
            '«بدون قيود». ولما تخلص شغلك اضغط «وقّف».',
        yes: 'افتح الإعدادات',
        no: 'بعدين',
      );
      if (open) unawaited(openAppSettings());
    }
  }
  await controller.setAvailable(true);
}
