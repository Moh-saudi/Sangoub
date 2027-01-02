import 'package:flutter/material.dart';

import '../../core/services/courier_service.dart';
import '../../core/utils/arabic_time.dart';
import '../../design/design.dart';
import '../../providers/courier_controller.dart';
import 'courier_account_card.dart';
import 'courier_ui.dart';

enum _Period { today, yesterday, week, month }

/// "أرباحي": delivered orders, the cash to hand over, and delivery times for
/// today, yesterday and the last seven days.
class CourierEarningsTab extends StatefulWidget {
  const CourierEarningsTab({super.key, required this.controller, this.dock});

  final CourierController controller;

  /// The sections of the app, which stay at the bottom of a page opened
  /// above this one too.
  final WidgetBuilder? dock;

  @override
  State<CourierEarningsTab> createState() => _CourierEarningsTabState();
}

class _CourierEarningsTabState extends State<CourierEarningsTab> {
  _Period _period = _Period.today;

  @override
  Widget build(BuildContext context) {
    final controller = widget.controller;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final data = controller.earnings;
        return RefreshIndicator(
          onRefresh: controller.refreshEarnings,
          child: ListView(
            padding: appListPadding(context),
            children: [
              CourierAccountCard(
                service: controller.service,
                refreshKey: data,
                dock: widget.dock,
              ),
              AppTabs(
                tabs: const [
                  ('اليوم', null),
                  ('أمس', null),
                  ('7 أيام', null),
                  ('30 يومًا', null),
                ],
                selected: _period.index,
                onSelect: (index) =>
                    setState(() => _period = _Period.values[index]),
              ),
              const SizedBox(height: Gap.m),
              if (data == null && controller.earningsError != null)
                AppNotice(
                  icon: AppIcons.wifiOff,
                  title: 'تعذّر تحميل الأرباح',
                  text: 'تحقق من الاتصال بالإنترنت ثم أعد المحاولة.',
                  action: 'إعادة المحاولة',
                  onAction: controller.refreshEarnings,
                )
              else if (data == null)
                const AppLoading()
              else
                ..._body(data),
            ],
          ),
        );
      },
    );
  }

  List<Widget> _body(CourierEarnings data) {
    final bucket = switch (_period) {
      _Period.today => data.today,
      _Period.yesterday => data.yesterday,
      _Period.week => data.week,
      _Period.month => data.month ?? data.week,
    };
    final trips = data.trips.where(
      (trip) => switch (_period) {
        _Period.today => trip.day == data.todayKey,
        _Period.yesterday => trip.day == data.yesterdayKey,
        _Period.week =>
          data.weekStartKey.isEmpty ||
              trip.day.compareTo(data.weekStartKey) >= 0,
        _Period.month => true,
      },
    );
    final days = <String, List<CourierTrip>>{};
    for (final trip in trips) {
      (days[trip.day] ??= []).add(trip);
    }
    return [
      AppCard(
        padding: const EdgeInsets.symmetric(vertical: Gap.l),
        child: Column(
          children: [
            Text(
              'نقد استلمته من العملاء',
              style: context.type.body(color: Palette.muted),
            ),
            Text(
              courierMoney(bucket.cash),
              key: const ValueKey('courier-cash-due'),
              style: context.type.number(),
            ),
            const SizedBox(height: Gap.m),
            const Divider(height: 1, color: Palette.line),
            const SizedBox(height: Gap.m),
            CourierNumbers([
              ('${bucket.count}', 'توصيلات'),
              (courierShortMoney(bucket.fees), 'رسوم التوصيل'),
              (
                bucket.averageMinutes == null
                    ? '-'
                    : '${bucket.averageMinutes} د',
                'متوسط التوصيلة',
              ),
            ]),
          ],
        ),
      ),
      if (bucket.tips > 0) ...[
        const SizedBox(height: Gap.m),
        CourierLine(
          key: const ValueKey('courier-tips'),
          icon: AppIcons.handHeart,
          text: 'إكراميات العملاء',
          value: courierShortMoney(bucket.tips),
          tone: Tone.good,
        ),
      ],
      const SizedBox(height: Gap.l),
      Text('التوصيلات', style: context.type.title()),
      const SizedBox(height: Gap.s),
      if (days.isEmpty)
        const AppNotice(
          icon: AppIcons.motorbike,
          title: 'لا توجد توصيلات',
          text: 'تظهر هنا توصيلاتك خلال هذه الفترة.',
        )
      else
        for (final entry in days.entries) ...[
          if (_period == _Period.week || _period == _Period.month)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: Gap.xs),
              child: Text(
                '${_dayName(entry.key, data)}، ${arabicCount(entry.value.length, one: 'توصيلة واحدة', two: 'توصيلتان', few: 'توصيلات', many: 'توصيلة')}',
                style: context.type.note(strong: true),
              ),
            ),
          AppCard(
            padding: const EdgeInsets.symmetric(horizontal: Gap.l),
            child: Column(
              children: [
                for (final (index, trip) in entry.value.indexed) ...[
                  if (index > 0) const Divider(height: 1, color: Palette.line),
                  _TripRow(trip: trip),
                ],
              ],
            ),
          ),
          const SizedBox(height: Gap.s),
        ],
    ];
  }

  String _dayName(String day, CourierEarnings data) {
    if (day == data.todayKey) return 'اليوم';
    if (day == data.yesterdayKey) return 'أمس';
    final date = DateTime.tryParse(day);
    if (date == null) return day;
    const names = [
      'الاثنين',
      'الثلاثاء',
      'الأربعاء',
      'الخميس',
      'الجمعة',
      'السبت',
      'الأحد',
    ];
    return '${names[date.weekday - 1]} ${date.day}/${date.month}';
  }
}

class _TripRow extends StatelessWidget {
  const _TripRow({required this.trip});
  final CourierTrip trip;

  @override
  Widget build(BuildContext context) {
    final number = trip.orderNumber.length > 6
        ? trip.orderNumber.substring(trip.orderNumber.length - 6)
        : trip.orderNumber;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Gap.m),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  trip.storeName.isEmpty ? 'طلب توصيل' : trip.storeName,
                  style: context.type.body(strong: true),
                ),
                Text(
                  [
                    courierOrderNumber(number),
                    if (trip.deliveredAt != null)
                      courierClock(trip.deliveredAt!),
                    if (trip.minutes != null) 'في ${trip.minutes} دقيقة',
                  ].join('، '),
                  style: context.type.note(),
                ),
                if (trip.tip > 0)
                  Text(
                    'إكرامية ${courierShortMoney(trip.tip)}',
                    style: context.type.note(
                      color: Palette.success,
                      strong: true,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: Gap.s),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                courierShortMoney(trip.total),
                style: context.type.body(strong: true),
              ),
              Text(
                trip.cash > 0
                    ? 'نقد بحوزتك'
                    : courierPaymentName(trip.paymentMethod),
                style: context.type.note(
                  color: trip.cash > 0 ? Palette.warning : Palette.muted,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
