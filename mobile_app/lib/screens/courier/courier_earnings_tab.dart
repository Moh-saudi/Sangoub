import 'package:flutter/material.dart';

import '../../core/services/courier_service.dart';
import '../../providers/courier_controller.dart';
import 'courier_account_card.dart';
import 'courier_ui.dart';

enum _Period { today, yesterday, week, month }

/// "أرباحي": delivered orders, the cash to hand over, and delivery times for
/// today, yesterday and the last seven days.
class CourierEarningsTab extends StatefulWidget {
  const CourierEarningsTab({super.key, required this.controller});

  final CourierController controller;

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
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
            children: [
              Text('أرباحي', style: courierText(17, weight: FontWeight.w800)),
              const SizedBox(height: 12),
              CourierAccountCard(service: controller.service, refreshKey: data),
              SegmentedButton<_Period>(
                showSelectedIcon: false,
                style: SegmentedButton.styleFrom(
                  selectedBackgroundColor: CourierColors.navy,
                  selectedForegroundColor: Colors.white,
                  textStyle: courierText(13, weight: FontWeight.w800),
                ),
                segments: const [
                  ButtonSegment(value: _Period.today, label: Text('اليوم')),
                  ButtonSegment(value: _Period.yesterday, label: Text('أمس')),
                  ButtonSegment(value: _Period.week, label: Text('7 أيام')),
                  ButtonSegment(value: _Period.month, label: Text('30 يوم')),
                ],
                selected: {_period},
                onSelectionChanged: (value) => setState(() => _period = value.first),
              ),
              const SizedBox(height: 14),
              if (data == null && controller.earningsError != null)
                CourierEmpty(
                  icon: Icons.wifi_off_rounded,
                  title: 'تعذر تحميل الأرباح',
                  text: controller.earningsError!,
                  action: 'إعادة المحاولة',
                  onAction: controller.refreshEarnings,
                )
              else if (data == null)
                const Padding(
                  padding: EdgeInsets.all(40),
                  child: Center(child: CircularProgressIndicator()),
                )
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
          data.weekStartKey.isEmpty || trip.day.compareTo(data.weekStartKey) >= 0,
        _Period.month => true,
      },
    );
    final days = <String, List<CourierTrip>>{};
    for (final trip in trips) {
      (days[trip.day] ??= []).add(trip);
    }
    return [
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: CourierColors.navy,
          borderRadius: BorderRadius.circular(24),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('كاش مطلوب توريده', style: courierText(13, color: Colors.white70)),
            const SizedBox(height: 4),
            Text(
              courierMoney(bucket.cash),
              key: const ValueKey('courier-cash-due'),
              style: courierText(30, weight: FontWeight.w900, color: Colors.white),
            ),
            Text(
              'قيمة الطلبات النقدية التي حصّلتها من العملاء',
              style: courierText(12, color: Colors.white60),
            ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      Row(
        children: [
          _Stat(icon: Icons.inventory_2_rounded, label: 'توصيلات', value: '${bucket.count}'),
          const SizedBox(width: 8),
          _Stat(icon: Icons.account_balance_wallet_rounded, label: 'رسوم التوصيل', value: courierShortMoney(bucket.fees)),
          const SizedBox(width: 8),
          _Stat(
            icon: Icons.timer_rounded,
            label: 'متوسط التوصيل',
            value: bucket.averageMinutes == null ? '-' : '${bucket.averageMinutes} د',
          ),
        ],
      ),
      if (bucket.tips > 0) ...[
        const SizedBox(height: 10),
        CourierRow('إكراميات العملاء لك', courierMoney(bucket.tips), valueColor: CourierColors.green),
      ],
      const SizedBox(height: 18),
      Text('التوصيلات', style: courierText(15, weight: FontWeight.w800)),
      const SizedBox(height: 8),
      if (days.isEmpty)
        const CourierEmpty(
          icon: Icons.two_wheeler_rounded,
          title: 'لا توجد توصيلات',
          text: 'لم تكمل توصيلات في هذه الفترة بعد.',
        )
      else
        for (final entry in days.entries) ...[
          if (_period == _Period.week || _period == _Period.month)
            Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 6),
              child: Text(
                '${_dayName(entry.key, data)} - ${entry.value.length} توصيلات',
                style: courierText(12, weight: FontWeight.w800, color: CourierColors.muted),
              ),
            ),
          CourierPanel(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            child: Column(
              children: [
                for (final (index, trip) in entry.value.indexed) ...[
                  if (index > 0) const Divider(height: 1, color: CourierColors.line),
                  _TripRow(trip: trip),
                ],
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
    ];
  }

  String _dayName(String day, CourierEarnings data) {
    if (day == data.todayKey) return 'اليوم';
    if (day == data.yesterdayKey) return 'أمس';
    final date = DateTime.tryParse(day);
    if (date == null) return day;
    const names = ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
    return '${names[date.weekday - 1]} ${date.day}/${date.month}';
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.icon, required this.label, required this.value});

  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Expanded(
    child: CourierPanel(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: CourierColors.orange),
          const SizedBox(height: 6),
          Text(value, style: courierText(16, weight: FontWeight.w900)),
          Text(label, style: courierText(11, color: CourierColors.muted)),
        ],
      ),
    ),
  );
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
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(trip.storeName.isEmpty ? 'طلب توصيل' : trip.storeName, style: courierText(14, weight: FontWeight.w800)),
                Text(
                  [
                    '#$number',
                    if (trip.deliveredAt != null) courierClock(trip.deliveredAt!),
                    if (trip.minutes != null) 'استغرق ${trip.minutes} دقيقة',
                  ].join('  ·  '),
                  style: courierText(11, color: CourierColors.muted),
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(courierMoney(trip.total), style: courierText(14, weight: FontWeight.w800)),
              Text(
                trip.cash > 0 ? 'كاش محصّل' : courierPaymentName(trip.paymentMethod),
                style: courierText(11, weight: FontWeight.w700, color: trip.cash > 0 ? CourierColors.amber : CourierColors.muted),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
