import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import 'cashier_courier_tracker.dart';
import 'cashier_order_parts.dart';
import '../../design/design.dart';

/// One order from top to bottom: where it is on its road, its items,
/// the paper of its stage and its courier. The next step stays at the bottom edge.
class CashierOrderPage extends StatefulWidget {
  const CashierOrderPage({
    super.key,
    required this.order,
    required this.step,
    this.busy = false,
    this.missing = const {},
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

  /// Items the store does not have, by their place in the order.
  final Set<int> missing;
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

  @override
  State<CashierOrderPage> createState() => _CashierOrderPageState();
}

class _CashierOrderPageState extends State<CashierOrderPage> {
  /// The kitchen found something missing after the order was accepted.
  bool _ranOut = false;

  CashierOrder get order => widget.order;

  bool get _canReport =>
      widget.onToggleItem != null && order.paymentReady && !order.issueOpen;

  /// A new order is where the cashier says what the store has.
  bool get _asking =>
      _canReport &&
      (order.stage == CashierStage.received ||
          order.stage == CashierStage.preparing &&
              (_ranOut || widget.missing.isNotEmpty));

  List<Widget> _paper() {
    final paper = paperOf(order.stage);
    if (widget.onPrint == null || order.prints == null || paper == null) {
      return const [];
    }
    return [
      const SizedBox(height: Gap.l),
      _PaperRow(
        // A new row for each paper, so one's state is not shown on the next.
        key: ValueKey(paper),
        order: order,
        ticket: paper,
        name: paper == StoreTicket.kitchen ? 'بون المطبخ' : 'فاتورة العميل',
        onPrint: widget.onPrint!,
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final clock = widget.now ?? DateTime.now();
    final hasCourier = order.courierName.isNotEmpty;
    final failed = paperFailed(order);
    return Scaffold(
      backgroundColor: Palette.surface,
      appBar: AppBar(
        backgroundColor: Palette.surface,
        surfaceTintColor: Palette.surface,
        automaticallyImplyLeading: false,
        leading: widget.onClose == null
            ? null
            : AppIconButton(
                key: const ValueKey('cashier-order-close'),
                tooltip: 'جميع الطلبات',
                onPressed: widget.onClose,
                icon: AppIcons.arrowLeft,
              ),
        titleSpacing: widget.onClose == null ? 16 : 0,
        title: Text(
          '#${order.shortNumber}',
          textDirection: TextDirection.ltr,
          style: AppType.work.number(),
        ),
        actions: [
          Center(
            child: OrderAgeChip(order: order, now: clock),
          ),
          SizedBox(width: widget.trailing == null ? Gap.l : Gap.xs),
          ?widget.trailing,
          if (widget.trailing != null) const SizedBox(width: Gap.xs),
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
            AppNote.problem(
              order.issue.isEmpty
                  ? 'أبلغت الإدارة بمشكلة في هذا الطلب.'
                  : 'أبلغت الإدارة. ${order.issue}',
            ),
          ] else if (order.issueAnswer.isNotEmpty &&
              (order.stage == CashierStage.received ||
                  order.stage == CashierStage.preparing)) ...[
            const SizedBox(height: 12),
            AppNote.warning('رد الإدارة: ${order.issueAnswer}'),
          ],
          if (hasCourier) ...[
            const SizedBox(height: 16),
            OrderCourierLine(
              order: order,
              text: order.stage == CashierStage.withCourier
                  ? 'استلمه المندوب'
                  : 'المندوب في الطريق للاستلام',
            ),
            if (widget.locateCourier != null &&
                order.stage == CashierStage.ready) ...[
              const SizedBox(height: 8),
              CashierCourierTracker(
                key: ValueKey('cashier-tracker-${order.id}'),
                locate: widget.locateCourier!,
                storeLogo: widget.storeLogo,
              ),
            ],
          ],
          // A paper that did not print comes before the items.
          if (failed) ..._paper(),
          const SizedBox(height: 20),
          Text('الأصناف', style: AppType.work.title()),
          if (_asking)
            Text(
              'إذا لم يتوفر صنف، فاضغط عليه.',
              style: AppType.work.body(color: Palette.muted),
            ),
          const SizedBox(height: 4),
          for (final (index, item) in order.items.indexed)
            OrderItemRow(
              item: item,
              missing: _asking && widget.missing.contains(index),
              onTap: _asking ? () => widget.onToggleItem!(index) : null,
            ),
          if (_canReport && order.stage == CashierStage.preparing && !_asking)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: AppButton.quiet(
                'هل نفد صنف؟',
                key: const ValueKey('cashier-ran-out'),
                onPressed: () => setState(() => _ranOut = true),
              ),
            ),
          if (!failed) ..._paper(),
        ],
      ),
      bottomNavigationBar: _bottom(),
    );
  }

  Widget? _bottom() {
    final action = widget.step;
    final waiting = switch (order.stage) {
      _ when order.issueOpen => 'بانتظار رد الإدارة.',
      CashierStage.received when !order.paymentReady =>
        'بانتظار تأكيد الدفع الإلكتروني قبل التجهيز.',
      CashierStage.withCourier => 'خرج الطلب من المتجر.',
      CashierStage.done => 'انتهى الطلب.',
      _ => null,
    };
    if (action == null && waiting == null && widget.next == null) return null;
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
                          busy: widget.busy,
                          onPressed: action.run,
                        ),
                  second: _next(),
                ),
        ),
      ),
    );
  }

  Widget? _next() => widget.next == null || widget.onNext == null
      ? null
      : AppButton.outlined(
          // The number keeps its reading order inside the Arabic line.
          'التالي \u2066#${widget.next!.shortNumber}\u2069',
          key: const ValueKey('cashier-next-order'),
          onPressed: widget.onNext,
        );
}

/// One paper of the order: whether it printed, and a button to print it again.
class _PaperRow extends StatefulWidget {
  const _PaperRow({
    super.key,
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
      null => (kitchen ? 'لم يُطبع بعد' : 'لم تُطبع بعد', Palette.muted),
      PrintOutcome.waiting => ('جارٍ الإرسال إلى الطابعة…', Palette.muted),
      PrintOutcome.printed => (
        '${kitchen ? 'أُرسل إلى الطابعة' : 'أُرسلت إلى الطابعة'} ${_clock(last!.at)}',
        Palette.success,
      ),
      PrintOutcome.failed => (
        last!.error.isEmpty ? 'فشلت الطباعة.' : last.error,
        Palette.danger,
      ),
      PrintOutcome.missed => (
        'لم يستجب حاسوب المتجر. تأكد من تشغيل برنامج «طابع سنجوب».',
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
            last == null ? 'طباعة' : 'إعادة الطباعة',
            key: ValueKey('cashier-print-${widget.ticket.name}'),
            icon: AppIcons.printer,
            onPressed: waiting ? null : _print,
          ),
        ],
      ),
    );
  }
}
