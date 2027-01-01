import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import 'cashier_courier_tracker.dart';
import 'cashier_order_parts.dart';
import '../../design/design.dart';

/// One order from top to bottom: where it is on its road, what to prepare,
/// its papers and its courier. The next step stays at the bottom edge.
class CashierOrderPage extends StatelessWidget {
  const CashierOrderPage({
    super.key,
    required this.order,
    required this.step,
    this.busy = false,
    this.collected = const {},
    this.onToggleItem,
    this.onPrint,
    this.locateCourier,
    this.next,
    this.onNext,
    this.onClose,
    this.now,
    this.trailing,
    this.storeLogo,
  });

  final CashierOrder order;
  final OrderStep? step;
  final bool busy;

  /// Items already put in the bag, by their place in the order.
  final Set<int> collected;
  final void Function(int index)? onToggleItem;

  /// Prints a ticket on the store computer; null hides the papers.
  final Future<void> Function(StoreTicket ticket)? onPrint;
  final Future<CourierOnTheWay?> Function()? locateCourier;

  /// The order waiting after this one.
  final CashierOrder? next;
  final VoidCallback? onNext;

  /// Back to the list; null where the list is beside the order.
  final VoidCallback? onClose;
  final DateTime? now;

  /// What stays in the bar of every page, such as the notifications bell.
  final Widget? trailing;

  /// The picture that marks the store on the courier's map.
  final String? storeLogo;

  bool get _ticking =>
      onToggleItem != null && order.stage == CashierStage.preparing;

  bool get _printProblem =>
      order.prints?.any(
        (print) =>
            print.outcome == PrintOutcome.failed ||
            print.outcome == PrintOutcome.missed,
      ) ??
      false;

  List<Widget> _papers() => onPrint == null || order.prints == null
      ? const []
      : [
          const SizedBox(height: 20),
          Text('الطباعة', style: AppType.work.title()),
          const SizedBox(height: 4),
          _PaperRow(
            order: order,
            ticket: StoreTicket.kitchen,
            name: 'بون المطبخ',
            onPrint: onPrint!,
          ),
          _PaperRow(
            order: order,
            ticket: StoreTicket.customer,
            name: 'فاتورة العميل',
            onPrint: onPrint!,
          ),
        ];

  @override
  Widget build(BuildContext context) {
    final clock = now ?? DateTime.now();
    final hasCourier = order.courierName.isNotEmpty;
    return Scaffold(
      backgroundColor: Palette.surface,
      appBar: AppBar(
        backgroundColor: Palette.surface,
        surfaceTintColor: Palette.surface,
        automaticallyImplyLeading: false,
        leading: onClose == null
            ? null
            : AppIconButton(
                key: const ValueKey('cashier-order-close'),
                tooltip: 'كل الطلبات',
                onPressed: onClose,
                icon: Icons.arrow_back_rounded,
              ),
        titleSpacing: onClose == null ? 16 : 0,
        title: Text(
          '#${order.shortNumber}',
          textDirection: TextDirection.ltr,
          style: AppType.work.number(),
        ),
        actions: [
          Center(
            child: OrderAgeChip(order: order, now: clock),
          ),
          SizedBox(width: trailing == null ? Gap.l : Gap.xs),
          ?trailing,
          if (trailing != null) const SizedBox(width: Gap.xs),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: [
          OrderRoad(stage: order.stage, named: true),
          const SizedBox(height: 16),
          Text(
            [
              if (order.customerName.isNotEmpty) order.customerName,
              orderSummary(order),
            ].join('، '),
            style: AppType.work.body(strong: true),
          ),
          if (order.orderNumber != order.shortNumber)
            Text(
              order.orderNumber,
              textDirection: TextDirection.ltr,
              textAlign: TextAlign.right,
              style: AppType.work.note(),
            ),
          if (order.notes.isNotEmpty) ...[
            const SizedBox(height: 12),
            AppNote.warning('ملاحظات الطلب: ${order.notes}'),
          ],
          if (order.issueOpen) ...[
            const SizedBox(height: 12),
            const AppNote.problem(
              'فيه مشكلة مفتوحة على الطلب ده. راجعها من لوحة المتجر.',
            ),
          ],
          if (hasCourier) ...[
            const SizedBox(height: 16),
            OrderCourierLine(
              order: order,
              text: order.stage == CashierStage.withCourier
                  ? 'استلمه المندوب'
                  : 'المندوب جاي يستلم',
            ),
            if (locateCourier != null && order.stage == CashierStage.ready) ...[
              const SizedBox(height: 8),
              CashierCourierTracker(
                key: ValueKey('cashier-tracker-${order.id}'),
                locate: locateCourier!,
                storeLogo: storeLogo,
              ),
            ],
          ],
          // A paper that did not print comes before the items.
          if (_printProblem) ..._papers(),
          const SizedBox(height: 20),
          Row(
            children: [
              Expanded(child: Text('الأصناف', style: AppType.work.title())),
              if (_ticking)
                Text(
                  collected.isEmpty
                      ? 'علّم على اللي جهّزته'
                      : 'جهّزت ${collected.length} من ${order.items.length}',
                  style: AppType.work.body(
                    color: collected.isEmpty ? Palette.muted : Palette.success,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 4),
          for (final (index, item) in order.items.indexed)
            OrderItemRow(
              item: item,
              ticked: _ticking && collected.contains(index),
              onTap: _ticking ? () => onToggleItem!(index) : null,
            ),
          if (!_printProblem) ..._papers(),
        ],
      ),
      bottomNavigationBar: _bottom(),
    );
  }

  Widget? _bottom() {
    final action = step;
    final waiting = switch (order.stage) {
      CashierStage.received when !order.paymentReady =>
        'مستني تأكيد الدفع الإلكتروني قبل التحضير.',
      CashierStage.withCourier => 'الطلب خرج من المحل.',
      CashierStage.done => 'الطلب خلص.',
      _ => null,
    };
    if (action == null && waiting == null && next == null) return null;
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: Palette.surface,
        border: Border(top: BorderSide(color: Palette.line)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: action == null && waiting == null
              ? _next()
              : AppButtonRow(
                  firstShare: 1.5,
                  first: action == null
                      ? AppNote(waiting!)
                      : AppButton(
                          action.label,
                          main: true,
                          color: action.color,
                          busy: busy,
                          onPressed: action.run,
                        ),
                  second: _next(),
                ),
        ),
      ),
    );
  }

  Widget? _next() => next == null || onNext == null
      ? null
      : AppButton.outlined(
          // The number keeps its reading order inside the Arabic line.
          'التالي \u2066#${next!.shortNumber}\u2069',
          key: const ValueKey('cashier-next-order'),
          onPressed: onNext,
        );
}

/// One paper of the order: whether it printed, and a button to print it again.
class _PaperRow extends StatefulWidget {
  const _PaperRow({
    required this.order,
    required this.ticket,
    required this.name,
    required this.onPrint,
  });

  final CashierOrder order;
  final StoreTicket ticket;
  final String name;
  final Future<void> Function(StoreTicket ticket) onPrint;

  @override
  State<_PaperRow> createState() => _PaperRowState();
}

class _PaperRowState extends State<_PaperRow> {
  bool _asking = false;

  Future<void> _print() async {
    setState(() => _asking = true);
    await widget.onPrint(widget.ticket);
    if (mounted) setState(() => _asking = false);
  }

  static String _clock(DateTime at) {
    final hour = at.hour % 12 == 0 ? 12 : at.hour % 12;
    return '$hour:${'${at.minute}'.padLeft(2, '0')} ${at.hour < 12 ? 'ص' : 'م'}';
  }

  @override
  Widget build(BuildContext context) {
    final last = widget.order.printOf(widget.ticket);
    final kitchen = widget.ticket == StoreTicket.kitchen;
    final (text, tone) = switch (last?.outcome) {
      null => (kitchen ? 'لسه ما اتطبعش' : 'لسه ما اتطبعتش', Palette.muted),
      PrintOutcome.waiting => ('بيتبعت للطابعة…', Palette.muted),
      PrintOutcome.printed => (
        '${kitchen ? 'اتبعت للطابعة' : 'اتبعتت للطابعة'} ${_clock(last!.at)}',
        Palette.success,
      ),
      PrintOutcome.failed => (
        last!.error.isEmpty ? 'الطباعة فشلت.' : last.error,
        Palette.danger,
      ),
      PrintOutcome.missed => (
        'كمبيوتر المحل ما ردّش. اتأكد إن برنامج «طابع سنجوب» مفتوح.',
        Palette.danger,
      ),
    };
    final waiting = _asking || last?.outcome == PrintOutcome.waiting;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(widget.name, style: AppType.work.body(strong: true)),
                Text(text, style: AppType.work.note(color: tone)),
              ],
            ),
          ),
          const SizedBox(width: 12),
          AppButton.outlined(
            last == null ? 'اطبع' : 'اطبع تاني',
            key: ValueKey('cashier-print-${widget.ticket.name}'),
            icon: Icons.print_rounded,
            onPressed: waiting ? null : _print,
          ),
        ],
      ),
    );
  }
}
