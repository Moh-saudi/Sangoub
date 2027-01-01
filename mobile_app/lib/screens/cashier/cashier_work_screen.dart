import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import '../../design/design.dart';
import 'cashier_style.dart';

String _money(num value) =>
    '${value == value.roundToDouble() ? value.toStringAsFixed(0) : value.toStringAsFixed(2)} ج.م';

String _time(DateTime at) {
  final hour = at.hour % 12 == 0 ? 12 : at.hour % 12;
  final minute = at.minute.toString().padLeft(2, '0');
  return '$hour:$minute ${at.hour < 12 ? 'ص' : 'م'}';
}

String _date(DateTime at) => '${at.day}/${at.month}';

enum WorkPeriod { today, yesterday, week, month }

extension on WorkPeriod {
  String get label => switch (this) {
    WorkPeriod.today => 'النهارده',
    WorkPeriod.yesterday => 'امبارح',
    WorkPeriod.week => 'آخر ٧ أيام',
    WorkPeriod.month => 'الشهر ده',
  };

  (DateTime, DateTime) range(DateTime now) {
    final today = DateTime(now.year, now.month, now.day);
    return switch (this) {
      WorkPeriod.today => (today, today.add(const Duration(days: 1))),
      WorkPeriod.yesterday => (today.subtract(const Duration(days: 1)), today),
      WorkPeriod.week => (
        today.subtract(const Duration(days: 6)),
        today.add(const Duration(days: 1)),
      ),
      WorkPeriod.month => (
        DateTime(now.year, now.month),
        today.add(const Duration(days: 1)),
      ),
    };
  }
}

/// "شغلي": what the cashier did in a day, a week or a month — the orders they
/// accepted, prepared and handed to couriers, their value and the time it
/// took. The same record reaches the store owner and the settlements.
class CashierWorkScreen extends StatefulWidget {
  const CashierWorkScreen({
    super.key,
    required this.storeName,
    required this.load,
    this.now,
  });

  final String storeName;
  final Future<WorkReport> Function(DateTime from, DateTime to) load;

  /// The clock; tests fix it.
  final DateTime Function()? now;

  @override
  State<CashierWorkScreen> createState() => _CashierWorkScreenState();
}

class _CashierWorkScreenState extends State<CashierWorkScreen> {
  WorkPeriod _period = WorkPeriod.today;
  WorkReport? _report;
  String? _error;
  bool _loading = true;
  int _request = 0;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    final request = ++_request;
    setState(() {
      _loading = true;
      _error = null;
    });
    final (from, to) = _period.range((widget.now ?? DateTime.now)());
    try {
      final report = await widget.load(from, to);
      if (!mounted || request != _request) return;
      setState(() => _report = report);
    } catch (error) {
      if (!mounted || request != _request) return;
      setState(() => _error = 'تعذر تحميل سجل شغلك. اسحب لتحت وحاول تاني.');
    } finally {
      if (mounted && request == _request) setState(() => _loading = false);
    }
  }

  void _pick(WorkPeriod period) {
    if (period == _period) return;
    setState(() => _period = period);
    unawaited(_load());
  }

  @override
  Widget build(BuildContext context) {
    final report = _report;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: Palette.canvas,
        body: RefreshIndicator(
          color: Palette.primary,
          onRefresh: _load,
          child: ListView(
            padding: cashierListPadding(context),
            children: [
              Text('شغلي', style: AppType.work.page()),
              const SizedBox(height: Gap.s),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final period in WorkPeriod.values)
                      Padding(
                        padding: const EdgeInsetsDirectional.only(end: 8),
                        child: ChoiceChip(
                          key: ValueKey('work-${period.name}'),
                          label: Text(
                            period.label,
                            style: AppType.work.note(
                              color: period == _period
                                  ? Palette.primaryText
                                  : Palette.ink,
                            ),
                          ),
                          selected: period == _period,
                          selectedColor: Palette.primarySoft,
                          backgroundColor: Palette.surface,
                          showCheckmark: false,
                          side: const BorderSide(color: Palette.line),
                          onSelected: (_) => _pick(period),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              if (_loading && report == null)
                const AppLoading()
              else if (_error != null && report == null)
                AppNote.problem(_error!)
              else if (report != null) ...[
                if (_error != null) AppNote.problem(_error!),
                _Summary(report),
                const SizedBox(height: 16),
                Text(
                  'الطلبات (${report.orders.length})',
                  style: AppType.work.body(strong: true),
                ),
                const SizedBox(height: 8),
                if (report.orders.isEmpty)
                  AppNote('مفيش طلبات اشتغلت عليها في ${_period.label}.')
                else
                  for (final order in report.orders) _OrderCard(order),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _Summary extends StatelessWidget {
  const _Summary(this.report);
  final WorkReport report;

  @override
  Widget build(BuildContext context) {
    final prep = report.avgPrepMinutes;
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('قيمة الطلبات', style: AppType.work.note()),
          Text(
            _money(report.amount),
            key: const ValueKey('work-amount'),
            style: AppType.work.number(),
          ),
          Text(
            '${report.orders.length} طلب'
            '${prep == null ? '' : ' - متوسط التجهيز ${prep.round()} دقيقة'}',
            style: AppType.work.note(),
          ),
          const Divider(height: 24, color: Palette.line),
          Row(
            children: [
              _Count('استلمت', report.accepted),
              _Count('بقت جاهزة', report.ready),
              _Count('طلبت مندوب', report.courierRequests),
              _Count('سلّمت', report.handedOver),
            ],
          ),
        ],
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.label, this.value);
  final String label;
  final int value;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Column(
      children: [
        Text('$value', style: AppType.work.number()),
        Text(label, style: AppType.work.note()),
      ],
    ),
  );
}

class _OrderCard extends StatelessWidget {
  const _OrderCard(this.order);
  final WorkOrder order;

  @override
  Widget build(BuildContext context) {
    final steps = [
      ('استلام', order.acceptedBy),
      ('جاهز', order.readyBy),
      ('تسليم للمندوب', order.handedOverBy),
    ];
    return Padding(
      padding: const EdgeInsets.only(bottom: Gap.s),
      child: AppCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(
                  '#${order.orderNumber}',
                  textDirection: TextDirection.ltr,
                  style: AppType.work.body(strong: true),
                ),
                const Spacer(),
                Text(
                  _money(order.amount),
                  style: AppType.work.body(
                    color: Palette.success,
                    strong: true,
                  ),
                ),
              ],
            ),
            Text(
              '${_date(order.createdAt)} ${_time(order.createdAt)}',
              style: AppType.work.note(),
            ),
            const SizedBox(height: Gap.s),
            for (final (label, step) in steps)
              if (step != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    '$label: ${step.name} - ${_time(step.at)}',
                    style: AppType.work.note(color: Palette.ink),
                  ),
                ),
            if (order.prepMinutes != null || order.courierName.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  [
                    if (order.prepMinutes != null)
                      'التجهيز ${order.prepMinutes!.round()} دقيقة',
                    if (order.courierName.isNotEmpty)
                      'المندوب ${order.courierName}',
                  ].join(' - '),
                  style: AppType.work.note(),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
