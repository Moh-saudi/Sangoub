import 'dart:async';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/services/cashier_service.dart';
import 'cashier_style.dart';

const _ink = CashierColors.ink;
const _muted = CashierColors.muted;
const _orange = CashierColors.orange;
const _green = CashierColors.green;
const _line = CashierColors.line;

TextStyle _text(
  double size, {
  Color color = _ink,
  FontWeight weight = FontWeight.w700,
}) => GoogleFonts.cairo(fontSize: size, color: color, fontWeight: weight);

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
        backgroundColor: CashierColors.canvas,
        appBar: AppBar(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.white,
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('شغلي', style: _text(17, weight: FontWeight.w800)),
              Text(widget.storeName, style: _text(12, color: _muted)),
            ],
          ),
        ),
        body: RefreshIndicator(
          color: _orange,
          onRefresh: _load,
          child: ListView(
            padding: cashierListPadding(context),
            children: [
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
                            style: _text(
                              13,
                              color: period == _period
                                  ? CashierColors.orangeText
                                  : _ink,
                            ),
                          ),
                          selected: period == _period,
                          selectedColor: CashierColors.orangeSoft,
                          backgroundColor: Colors.white,
                          showCheckmark: false,
                          side: const BorderSide(color: _line),
                          onSelected: (_) => _pick(period),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              if (_loading && report == null)
                const Padding(
                  padding: EdgeInsets.only(top: 80),
                  child: Center(
                    child: CircularProgressIndicator(color: _orange),
                  ),
                )
              else if (_error != null && report == null)
                _Notice(_error!)
              else if (report != null) ...[
                if (_error != null) _Notice(_error!),
                _Summary(report),
                const SizedBox(height: 16),
                Text(
                  'الطلبات (${report.orders.length})',
                  style: _text(15, weight: FontWeight.w800),
                ),
                const SizedBox(height: 8),
                if (report.orders.isEmpty)
                  _Notice('مفيش طلبات اشتغلت عليها في ${_period.label}.')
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

class _Notice extends StatelessWidget {
  const _Notice(this.message);
  final String message;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 12),
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(color: _line),
    ),
    child: Text(
      message,
      textAlign: TextAlign.center,
      style: _text(14, color: _muted, weight: FontWeight.w600),
    ),
  );
}

class _Summary extends StatelessWidget {
  const _Summary(this.report);
  final WorkReport report;

  @override
  Widget build(BuildContext context) {
    final prep = report.avgPrepMinutes;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('قيمة الطلبات', style: _text(13, color: _muted)),
          Text(
            _money(report.amount),
            key: const ValueKey('work-amount'),
            style: _text(28, weight: FontWeight.w900),
          ),
          Text(
            '${report.orders.length} طلب'
            '${prep == null ? '' : ' - متوسط التجهيز ${prep.round()} دقيقة'}',
            style: _text(13, color: _muted, weight: FontWeight.w600),
          ),
          const Divider(height: 24, color: _line),
          Row(
            children: [
              _Count('استلمت', report.accepted),
              _Count('جهّزت', report.ready),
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
        Text('$value', style: _text(20, weight: FontWeight.w900)),
        Text(
          label,
          style: _text(12, color: _muted, weight: FontWeight.w600),
        ),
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
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                '#${order.orderNumber}',
                textDirection: TextDirection.ltr,
                style: _text(15, weight: FontWeight.w800),
              ),
              const SizedBox(width: 8),
              Text(
                '${_date(order.createdAt)} ${_time(order.createdAt)}',
                style: _text(12, color: _muted, weight: FontWeight.w600),
              ),
              const Spacer(),
              Text(_money(order.amount), style: _text(15, color: _green)),
            ],
          ),
          const SizedBox(height: 8),
          for (final (label, step) in steps)
            if (step != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Text(
                  '$label: ${step.name} - ${_time(step.at)}',
                  style: _text(13, weight: FontWeight.w600),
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
                style: _text(12, color: _muted, weight: FontWeight.w600),
              ),
            ),
        ],
      ),
    );
  }
}
