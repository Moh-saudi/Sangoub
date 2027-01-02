import 'dart:async';
import 'dart:io' show Platform;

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

/// "الرئيسية": what the courier earned today, the switch that starts and ends
/// the work, the orders in hand or what the app is waiting for, and the last
/// deliveries.
class CourierTasksTab extends StatelessWidget {
  const CourierTasksTab({
    super.key,
    required this.controller,
    required this.onOpen,
    required this.name,
    required this.actions,
    required this.onAllTrips,
    this.reminder,
  });

  final CourierController controller;
  final ValueChanged<String> onOpen;
  final String name;

  /// The round buttons over the scooter.
  final List<Widget> actions;
  final VoidCallback onAllTrips;

  /// What the courier should put right first, such as silent notifications.
  final Widget? reminder;

  @override
  Widget build(BuildContext context) {
    final tasks = controller.tasks;
    final volt = controller.voltRequests;
    final duty = _Duty.of(context, controller);
    final side = appListPadding(context).left;
    Widget padded(Widget child, {double top = Gap.l}) =>
        Padding(padding: EdgeInsets.fromLTRB(side, top, side, 0), child: child);
    return Stack(
      children: [
        RefreshIndicator(
          edgeOffset: MediaQuery.paddingOf(context).top,
          onRefresh: () => Future.wait([
            controller.refreshTasks(),
            controller.refreshEarnings(),
          ]),
          child: ListView(
            padding: const EdgeInsets.only(bottom: Gap.xl),
            children: [
              _hero(duty),
              _DutyRow(duty: duty),
              const Divider(height: 1, color: Palette.line),
              if (controller.missed != null && tasks.isEmpty)
                _Missed(controller: controller, duty: duty),
              if (reminder != null) padded(reminder!),
              if (tasks.isNotEmpty) ...[
                padded(Text('الطلبات الجارية', style: context.type.title())),
                padded(
                  _AgingTasks(tasks: tasks, onOpen: onOpen),
                  top: Gap.s,
                ),
              ],
              if (volt.isNotEmpty) ...[
                padded(
                  Text(
                    'طلبات فولت (${volt.length})',
                    style: context.type.title(),
                  ),
                ),
                for (final trip in volt)
                  padded(
                    CourierVoltCard(
                      key: ValueKey('volt-${trip.id}'),
                      trip: trip,
                      controller: controller,
                    ),
                    top: Gap.s,
                  ),
              ],
              if (controller.loadingTasks)
                const AppLoading()
              else if (controller.tasksError != null && tasks.isEmpty)
                AppNotice(
                  icon: AppIcons.wifiOff,
                  title: 'تعذّر تحميل الطلبات',
                  text: 'تحقق من الاتصال بالإنترنت ثم أعد المحاولة.',
                  action: 'إعادة المحاولة',
                  onAction: controller.refreshTasks,
                )
              else if (tasks.isEmpty &&
                  volt.isEmpty &&
                  (controller.missed == null || duty.on))
                _Waiting(duty: duty),
              const SizedBox(height: Gap.l),
              const ColoredBox(
                color: Palette.subtle,
                child: SizedBox(height: Gap.s),
              ),
              padded(_LastTrips(controller: controller, onAll: onAllTrips)),
            ],
          ),
        ),
        // The clock of the phone stays readable over what scrolls under it.
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          height: MediaQuery.paddingOf(context).top,
          child: const ColoredBox(color: RideHero.color),
        ),
      ],
    );
  }

  Widget _hero(_Duty duty) {
    final today = controller.earnings?.today;
    // A store's own courier is paid by the store: the app knows the trips.
    final ownStore = controller.profile?.storeCourier ?? false;
    final trips = today == null
        ? '-'
        : arabicCount(
            today.count,
            one: 'توصيلة واحدة',
            two: 'توصيلتان',
            few: 'توصيلات',
            many: 'توصيلة',
          );
    return RideHero(
      name: name,
      moving: duty.on,
      actions: actions,
      label: ownStore ? 'توصيلات اليوم' : 'أرباح اليوم',
      value: ownStore
          ? '${today?.count ?? '-'}'
          : today?.net == null
          ? '-'
          : courierShortMoney(today!.net!),
      note: today == null
          ? null
          : ownStore
          ? (today.tips > 0
                ? 'إكراميات ${courierShortMoney(today.tips)}'
                : null)
          : today.count == 0
          ? 'لا توجد توصيلات بعد'
          : trips,
    );
  }
}

/// Whether the courier works now, and what can be done about it: one answer
/// for the switch, its words and the scooter.
class _Duty {
  const _Duty({
    required this.on,
    required this.title,
    required this.text,
    required this.waiting,
    this.busy = false,
    this.problem,
    required this.change,
  });

  final bool on;
  final bool busy;
  final String title;
  final String text;

  /// What is said where the orders will be, while on.
  final String waiting;
  final String? problem;

  final ValueChanged<bool> change;

  /// The same state as the switch in the account: off means off duty, and no
  /// new order reaches the courier until it is on again.
  static _Duty of(BuildContext context, CourierController controller) {
    final ownStore = controller.profile?.storeCourier ?? false;
    final off = controller.offDuty;
    final busy = controller.switching || controller.changingDuty;

    _Duty duty({
      required bool on,
      required String title,
      required String text,
      String waiting = 'لا توجد طلبات الآن',
    }) => _Duty(
      on: on,
      title: title,
      text: text,
      waiting: waiting,
      busy: busy,
      problem: controller.error,
      change: (on) => changeDuty(context, controller, on),
    );

    if (controller.hasActiveTask) {
      return duty(
        on: !off,
        title: 'لديك طلب جارٍ',
        text: off
            ? 'أكمل طلبك. لن تصلك طلبات جديدة بعده.'
            : 'تصلك الطلبات الجديدة بعد التسليم.',
      );
    }
    if (off) {
      return duty(
        on: false,
        title: 'أنت خارج الخدمة',
        text: ownStore ? 'يظهر للمتجر أنك غير متاح.' : 'لن تصلك طلبات جديدة.',
      );
    }
    if (controller.available) {
      return duty(
        on: true,
        title: 'أنت متصل',
        text: controller.lastShared == null
            ? 'جارٍ تحديد موقعك...'
            : 'آخر تحديث للموقع ${courierClock(controller.lastShared!)}',
        waiting: 'جارٍ البحث عن طلبات قريبة',
      );
    }
    if (ownStore) {
      return duty(
        on: true,
        title: 'أنت في الخدمة',
        text: 'تصلك طلبات متجرك تلقائيًا.',
      );
    }
    if (!controller.nearbyEnabled) {
      return duty(
        on: controller.record != null,
        title: 'الطلبات القريبة متوقفة',
        text: 'أوقفتها الإدارة مؤقتًا. تصلك الطلبات المسندة إليك.',
      );
    }
    return duty(
      on: false,
      title: 'أنت غير متصل',
      text: controller.switching
          ? 'جارٍ تحديد موقعك...'
          : 'فعّل المفتاح لتصلك الطلبات القريبة.',
    );
  }
}

class _DutyRow extends StatelessWidget {
  const _DutyRow({required this.duty});
  final _Duty duty;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: Palette.surface,
    child: Padding(
      padding: const EdgeInsets.all(Gap.l),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      duty.title,
                      style: context.type.page(
                        color: duty.on ? Palette.success : Palette.ink,
                      ),
                    ),
                    Text(
                      duty.text,
                      key: const ValueKey('courier-duty-text'),
                      style: context.type.note(),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: Gap.m),
              KeyedSubtree(
                key: const ValueKey('courier-duty-switch'),
                child: DutySwitch(
                  key: const ValueKey('courier-available'),
                  on: duty.on,
                  busy: duty.busy,
                  label: duty.on ? 'إيقاف استقبال الطلبات' : 'استقبال الطلبات',
                  onChanged: duty.change,
                ),
              ),
            ],
          ),
          if (duty.problem != null) ...[
            const SizedBox(height: Gap.m),
            AppNote.problem(duty.problem!),
          ],
        ],
      ),
    ),
  );
}

/// What the courier's area brought while they were away, and the way back.
class _Missed extends StatelessWidget {
  const _Missed({required this.controller, required this.duty});
  final CourierController controller;
  final _Duty duty;

  @override
  Widget build(BuildContext context) {
    final missed = controller.missed!;
    final arrived = arabicCount(
      missed.count,
      one: 'وصل طلب واحد',
      two: 'وصل طلبان',
      few: 'طلبات وصلت',
      many: 'طلبًا وصلت',
    );
    final start = duty.on || duty.busy ? null : duty.change;
    return ColoredBox(
      key: const ValueKey('courier-missed'),
      color: Palette.primarySoft,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(Gap.l, Gap.s, Gap.l, Gap.l),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text('أثناء غيابك', style: context.type.title()),
                ),
                AppIconButton(
                  key: const ValueKey('courier-missed-close'),
                  icon: AppIcons.x,
                  tooltip: 'إغلاق',
                  onPressed: controller.closeMissed,
                ),
              ],
            ),
            if (missed.net > 0)
              Text(
                courierShortMoney(missed.net),
                style: context.type.hero(color: Palette.primaryText),
              ),
            Text(
              '$arrived إلى منطقتك، '
              '${missed.net > 0 ? 'وفاتتك هذه الأرباح' : 'وأنت غير متصل'}.',
              style: context.type.body(),
            ),
            if (start != null) ...[
              const SizedBox(height: Gap.m),
              AppButton(
                key: const ValueKey('courier-missed-start'),
                'ابدأ استقبال الطلبات',
                main: true,
                onPressed: () {
                  unawaited(controller.closeMissed());
                  start(true);
                },
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// With no order in hand: what the app is doing, or how to start.
class _Waiting extends StatelessWidget {
  const _Waiting({required this.duty});
  final _Duty duty;

  @override
  Widget build(BuildContext context) => ColoredBox(
    key: const ValueKey('courier-waiting'),
    color: Palette.surface,
    child: Padding(
      padding: const EdgeInsets.all(Gap.l),
      child: Row(
        children: [
          AnimatedOpacity(
            duration: context.motion(300),
            opacity: duty.on ? 1 : 0.6,
            child: Image.asset(
              'assets/images/mascot_delivery.png',
              width: 72,
              height: 86,
              excludeFromSemantics: true,
            ),
          ),
          const SizedBox(width: Gap.l),
          Expanded(
            child: AnimatedSwitcher(
              duration: context.motion(260),
              layoutBuilder: (now, before) => Stack(
                alignment: AlignmentDirectional.centerStart,
                children: [...before, ?now],
              ),
              child: Column(
                key: ValueKey(duty.on),
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  CourierBadge(
                    duty.on ? 'متصل' : 'غير متصل',
                    tone: duty.on ? Tone.good : Tone.calm,
                    icon: duty.on ? AppIcons.mapPin : null,
                  ),
                  const SizedBox(height: Gap.xs),
                  Text(
                    duty.on ? duty.waiting : 'فعّل الاتصال لاستقبال الطلبات',
                    style: context.type.title(),
                  ),
                  Text(
                    duty.on
                        ? 'يرن الهاتف عند وصول طلب، حتى والشاشة مغلقة.'
                        : 'اضغط على المفتاح بالأعلى للبدء.',
                    style: context.type.note(),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

/// The last deliveries and what each one brought.
class _LastTrips extends StatelessWidget {
  const _LastTrips({required this.controller, required this.onAll});
  final CourierController controller;
  final VoidCallback onAll;

  @override
  Widget build(BuildContext context) {
    final data = controller.earnings;
    final trips = data?.trips.take(5).toList() ?? const <CourierTrip>[];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text('آخر التوصيلات', style: context.type.title())),
            if (trips.isNotEmpty)
              AppButton.quiet(
                'عرض الكل',
                key: const ValueKey('courier-all-trips'),
                onPressed: onAll,
              ),
          ],
        ),
        if (data == null)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: Gap.l),
            child: Text(
              controller.earningsError == null
                  ? 'جارٍ التحميل...'
                  : 'تعذّر تحميل التوصيلات. اسحب الصفحة لأسفل للتحديث.',
              style: context.type.note(),
            ),
          )
        else if (trips.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: Gap.l),
            child: Text(
              'تظهر هنا توصيلاتك المكتملة.',
              style: context.type.note(),
            ),
          )
        else
          for (final (index, trip) in trips.indexed) ...[
            if (index > 0) const Divider(height: 1, color: Palette.line),
            _LastTrip(trip: trip, today: trip.day == data.todayKey),
          ],
      ],
    );
  }
}

class _LastTrip extends StatelessWidget {
  const _LastTrip({required this.trip, required this.today});
  final CourierTrip trip;
  final bool today;

  @override
  Widget build(BuildContext context) {
    final at = trip.deliveredAt;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Gap.m),
      child: Row(
        children: [
          const CircleAvatar(
            radius: 20,
            backgroundColor: Palette.subtle,
            child: Icon(AppIcons.check, size: 20, color: Palette.body),
          ),
          const SizedBox(width: Gap.m),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  trip.storeName.isEmpty ? 'طلب توصيل' : trip.storeName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: context.type.body(strong: true),
                ),
                Text(
                  [
                    if (at != null)
                      today
                          ? 'اليوم ${courierClock(at)}'
                          : '${at.day}/${at.month}، ${courierClock(at)}',
                    if (trip.minutes != null) '${trip.minutes} دقيقة',
                  ].join('، '),
                  style: context.type.note(),
                ),
              ],
            ),
          ),
          const SizedBox(width: Gap.s),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              if (trip.net != null)
                Text(
                  courierShortMoney(trip.net!),
                  style: context.type.body(
                    strong: true,
                    color: Palette.success,
                  ),
                ),
              if (trip.tip > 0)
                Text(
                  'إكرامية ${courierShortMoney(trip.tip)}',
                  style: context.type.note(),
                ),
            ],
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
              : AppButton.outlined('لاحقًا', onPressed: onClose),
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
        ? ('في الطريق إلى العميل', Tone.good, 'تسليم الطلب')
        : task.received
        ? ('تم الاستلام', Tone.good, 'بدء التوصيل')
        : task.step == 1
        ? ('جاهز للاستلام', Tone.next, 'رمز الاستلام')
        : ('قيد التجهيز', Tone.calm, 'عرض الطلب');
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
                      icon: AppIcons.clock,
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
                    two: 'قطعتان',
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
                  toStore ? 'موقع المتجر' : 'موقع العميل',
                  icon: AppIcons.navigation,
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
        icon: AppIcons.banknote,
        text: 'المبلغ المطلوب نقدًا',
        value: courierShortMoney(task.amountToCollect),
        tone: Tone.warn,
      );
    }
    if (task.needsTransferConfirmation) {
      return CourierLine(
        icon: AppIcons.receiptText,
        text:
            '${courierPaymentName(task.paymentMethod)}: لا تستلم نقدًا. '
            'صوّر إيصال التحويل من هاتف العميل.',
        tone: Tone.warn,
      );
    }
    if (task.paidOnline) {
      return const CourierLine(
        icon: AppIcons.badgeCheck,
        text: 'مدفوع مسبقًا. لا تستلم أي مبلغ.',
        tone: Tone.good,
      );
    }
    return CourierLine(
      icon: AppIcons.wallet,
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
    icon: AppIcons.handHeart,
    text: 'إكرامية من العميل',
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
                done ? 'تم الاستلام من' : 'الاستلام من',
                stores.isEmpty ? 'المتجر' : stores,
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
              child: const Icon(AppIcons.user, color: Palette.success),
            ),
            const SizedBox(width: Gap.m),
            Expanded(
              child: stop(
                'التسليم إلى ${task.customerName}',
                task.address.isEmpty ? 'العنوان داخل الطلب' : task.address,
                lines: 2,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

const _batteryTipKey = 'courier_battery_tip_shown_v1';

/// Starts or stops the courier's work, from the home and from the account.
Future<void> changeDuty(
  BuildContext context,
  CourierController controller,
  bool on,
) async {
  final nearby =
      controller.nearbyEnabled && !(controller.profile?.storeCourier ?? false);
  if (on && nearby) {
    await startReceiving(context, controller);
  } else {
    await controller.setWorking(on);
  }
}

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
        title: 'استمرار استقبال الطلبات',
        text:
            'تبقى متصلًا حتى بعد إغلاق التطبيق، ما دام إشعار «أنت متاح» ظاهرًا. '
            'لكي لا يوقفه الهاتف: افتح «البطارية» من الإعدادات واختر '
            '«بدون قيود». وعند انتهاء عملك أغلق المفتاح من الرئيسية.',
        yes: 'فتح الإعدادات',
        no: 'لاحقًا',
      );
      if (open) unawaited(openAppSettings());
    }
  }
  await controller.setAvailable(true);
}
