import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import 'cashier_courier_tracker.dart';
import 'cashier_order_parts.dart';
import 'cashier_style.dart';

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
          Text('الطباعة', style: cashierText(16, weight: FontWeight.w800)),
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
      backgroundColor: Colors.white,
      appBar: AppBar(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        automaticallyImplyLeading: false,
        leading: onClose == null
            ? null
            : IconButton(
                key: const ValueKey('cashier-order-close'),
                tooltip: 'كل الطلبات',
                onPressed: onClose,
                icon: const Icon(Icons.arrow_back_rounded),
              ),
        titleSpacing: onClose == null ? 16 : 0,
        title: Text(
          '#${order.shortNumber}',
          textDirection: TextDirection.ltr,
          style: cashierText(24, weight: FontWeight.w900),
        ),
        actions: [
          Center(
            child: OrderAgeChip(order: order, now: clock),
          ),
          const SizedBox(width: 16),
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
            style: cashierText(15, weight: FontWeight.w800),
          ),
          if (order.orderNumber != order.shortNumber)
            Text(
              order.orderNumber,
              textDirection: TextDirection.ltr,
              textAlign: TextAlign.right,
              style: cashierText(13, color: CashierColors.muted),
            ),
          if (order.notes.isNotEmpty) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: CashierColors.amberSoft,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                'ملاحظات الطلب: ${order.notes}',
                style: cashierText(
                  15,
                  color: CashierColors.amber,
                  weight: FontWeight.w800,
                ),
              ),
            ),
          ],
          if (order.issueOpen) ...[
            const SizedBox(height: 12),
            Text(
              'فيه مشكلة مفتوحة على الطلب ده. راجعها من لوحة المتجر.',
              style: cashierText(14, color: CashierColors.red),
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
              ),
            ],
          ],
          // A paper that did not print comes before the items.
          if (_printProblem) ..._papers(),
          const SizedBox(height: 20),
          Row(
            children: [
              Expanded(
                child: Text(
                  'الأصناف',
                  style: cashierText(16, weight: FontWeight.w800),
                ),
              ),
              if (_ticking)
                Text(
                  collected.isEmpty
                      ? 'علّم على اللي جهّزته'
                      : 'جهّزت ${collected.length} من ${order.items.length}',
                  style: cashierText(
                    14,
                    color: collected.isEmpty
                        ? CashierColors.muted
                        : CashierColors.green,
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
        color: Colors.white,
        border: Border(top: BorderSide(color: CashierColors.line)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (action != null)
                CashierActionButton(
                  label: action.label,
                  color: action.color,
                  busy: busy,
                  onPressed: action.run,
                )
              else if (waiting != null)
                CashierNote(waiting),
              if (next != null && onNext != null) ...[
                const SizedBox(height: 4),
                TextButton(
                  key: const ValueKey('cashier-next-order'),
                  style: TextButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                  ),
                  onPressed: onNext,
                  child: Text.rich(
                    TextSpan(
                      text: 'الطلب اللي بعده ',
                      children: [
                        TextSpan(
                          // Kept in reading order inside the Arabic line.
                          text: '\u2066#${next!.shortNumber}\u2069',
                        ),
                      ],
                    ),
                    style: cashierText(15, color: CashierColors.orangeText),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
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
      null => (
        kitchen ? 'لسه ما اتطبعش' : 'لسه ما اتطبعتش',
        CashierColors.muted,
      ),
      PrintOutcome.waiting => ('بيتبعت للطابعة…', CashierColors.muted),
      PrintOutcome.printed => (
        '${kitchen ? 'اتبعت للطابعة' : 'اتبعتت للطابعة'} ${_clock(last!.at)}',
        CashierColors.green,
      ),
      PrintOutcome.failed => (
        last!.error.isEmpty ? 'الطباعة فشلت.' : last.error,
        CashierColors.red,
      ),
      PrintOutcome.missed => (
        'كمبيوتر المحل ما ردّش. اتأكد إن برنامج «طابع سنجوب» مفتوح.',
        CashierColors.red,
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
                Text(widget.name, style: cashierText(15)),
                Text(text, style: cashierText(13, color: tone)),
              ],
            ),
          ),
          const SizedBox(width: 12),
          OutlinedButton.icon(
            key: ValueKey('cashier-print-${widget.ticket.name}'),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, 48),
              foregroundColor: CashierColors.ink,
              side: const BorderSide(color: CashierColors.line),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            onPressed: waiting ? null : _print,
            icon: const Icon(Icons.print_rounded, size: 20),
            label: Text(
              last == null ? 'اطبع' : 'اطبع تاني',
              style: cashierText(
                14,
                color: waiting ? CashierColors.muted : CashierColors.ink,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
