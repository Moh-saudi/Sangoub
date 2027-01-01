import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import '../../widgets/courier_photo.dart';
import 'cashier_order_parts.dart';
import 'cashier_style.dart';

/// The cashier's orders by who must act, not by a screen for each stage.
enum QueueGroup {
  yours('محتاجة منك دلوقتي'),
  preparing('بتتحضّر'),
  pickup('المندوب جاي يستلم'),
  payment('مستنية تأكيد الدفع'),
  out('خرجت مع المندوب');

  const QueueGroup(this.title);
  final String title;

  static QueueGroup? of(CashierOrder order) => switch (order.stage) {
    CashierStage.received => order.paymentReady ? yours : payment,
    CashierStage.preparing => preparing,
    CashierStage.ready => order.courierName.isEmpty ? yours : pickup,
    CashierStage.withCourier => out,
    CashierStage.done => null,
  };

  /// Every order in the sequence the list shows it: new ones before those
  /// that need a courier, the longest waiting first.
  static List<CashierOrder> sorted(List<CashierOrder> orders) {
    int rank(CashierOrder order) =>
        of(order)!.index * 10 + (order.stage == CashierStage.received ? 0 : 1);
    return orders.where((order) => of(order) != null).toList()..sort((a, b) {
      final byGroup = rank(a).compareTo(rank(b));
      return byGroup != 0 ? byGroup : a.createdAt.compareTo(b.createdAt);
    });
  }
}

/// All the store's orders in one list.
class CashierQueue extends StatefulWidget {
  const CashierQueue({
    super.key,
    required this.orders,
    required this.stepOf,
    required this.isBusy,
    required this.onOpen,
    required this.onRefresh,
    this.openId,
    this.collected = const {},
  });

  final List<CashierOrder> orders;
  final OrderStep? Function(CashierOrder) stepOf;
  final bool Function(String orderId) isBusy;
  final void Function(CashierOrder) onOpen;
  final Future<void> Function() onRefresh;

  /// The order open beside the list on a tablet.
  final String? openId;
  final Map<String, Set<int>> collected;

  @override
  State<CashierQueue> createState() => _CashierQueueState();
}

class _CashierQueueState extends State<CashierQueue> {
  bool _showOut = false;

  @override
  Widget build(BuildContext context) {
    final sorted = QueueGroup.sorted(widget.orders);
    final now = DateTime.now();
    final children = <Widget>[];
    for (final group in QueueGroup.values) {
      final orders = sorted
          .where((order) => QueueGroup.of(order) == group)
          .toList();
      if (orders.isEmpty) continue;
      // Orders that left need nothing: they stay folded.
      final folds = group == QueueGroup.out;
      children.add(
        _GroupTitle(
          group: group,
          count: orders.length,
          open: folds ? _showOut : null,
          onTap: folds ? () => setState(() => _showOut = !_showOut) : null,
        ),
      );
      if (folds && !_showOut) continue;
      for (final order in orders) {
        children.add(
          _OrderTile(
            key: ValueKey('cashier-order-${order.id}'),
            order: order,
            step: widget.stepOf(order),
            busy: widget.isBusy(order.id),
            selected: order.id == widget.openId,
            collected: widget.collected[order.id]?.length ?? 0,
            now: now,
            onOpen: () => widget.onOpen(order),
          ),
        );
      }
    }
    return RefreshIndicator(
      color: CashierColors.orange,
      onRefresh: widget.onRefresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 32),
        children: children.isEmpty
            ? [
                Padding(
                  padding: const EdgeInsets.fromLTRB(24, 96, 24, 0),
                  child: Column(
                    children: [
                      const Icon(
                        Icons.done_all_rounded,
                        size: 44,
                        color: CashierColors.green,
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'مفيش طلبات دلوقتي',
                        style: cashierText(18, weight: FontWeight.w800),
                      ),
                      Text(
                        'أول ما يوصل طلب هتسمع تنبيه وهيظهر هنا.',
                        textAlign: TextAlign.center,
                        style: cashierText(14, color: CashierColors.muted),
                      ),
                    ],
                  ),
                ),
              ]
            : children,
      ),
    );
  }
}

class _GroupTitle extends StatelessWidget {
  const _GroupTitle({
    required this.group,
    required this.count,
    this.open,
    this.onTap,
  });

  final QueueGroup group;
  final int count;

  /// Whether a folding group is open; null for one that never folds.
  final bool? open;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final yours = group == QueueGroup.yours;
    return InkWell(
      key: ValueKey('cashier-group-${group.name}'),
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        constraints: BoxConstraints(minHeight: onTap == null ? 0 : 48),
        padding: const EdgeInsets.fromLTRB(4, 14, 4, 8),
        child: Row(
          children: [
            Text(
              group.title,
              style: cashierText(
                yours ? 18 : 15,
                weight: FontWeight.w800,
                color: yours ? CashierColors.ink : CashierColors.muted,
              ),
            ),
            const SizedBox(width: 8),
            Text(
              '$count',
              style: cashierText(
                yours ? 18 : 15,
                weight: FontWeight.w800,
                color: yours ? CashierColors.orangeText : CashierColors.muted,
              ),
            ),
            if (open != null) ...[
              const Spacer(),
              Icon(
                open! ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                color: CashierColors.muted,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// One order in the list: enough to act on it without opening it.
class _OrderTile extends StatelessWidget {
  const _OrderTile({
    super.key,
    required this.order,
    required this.step,
    required this.busy,
    required this.selected,
    required this.collected,
    required this.now,
    required this.onOpen,
  });

  final CashierOrder order;
  final OrderStep? step;
  final bool busy;
  final bool selected;
  final int collected;
  final DateTime now;
  final VoidCallback onOpen;

  String get _preview =>
      order.items.map((item) => '${item.quantity} ${item.name}').join('، ');

  bool get _hasNotes =>
      order.notes.isNotEmpty ||
      order.items.any((item) => item.notes.isNotEmpty);

  @override
  Widget build(BuildContext context) {
    final late = OrderWait.of(order, now) == OrderWait.late;
    final kitchen = order.printOf(StoreTicket.kitchen)?.outcome;
    final failed =
        kitchen == PrintOutcome.failed || kitchen == PrintOutcome.missed;
    // The list offers the one-tap steps. A preparing order is opened first,
    // where its items are, and one open beside the list has its step there.
    final action = selected || order.stage == CashierStage.preparing
        ? null
        : step;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Material(
        color: selected ? CashierColors.orangeSoft : Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(
            color: late
                ? CashierColors.red
                : selected
                ? CashierColors.orange
                : CashierColors.line,
            width: late || selected ? 1.5 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onOpen,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Text(
                      '#${order.shortNumber}',
                      textDirection: TextDirection.ltr,
                      style: cashierText(20, weight: FontWeight.w900),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        order.customerName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: cashierText(14, color: CashierColors.muted),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OrderAgeChip(order: order, now: now),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  _preview,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: cashierText(15),
                ),
                if (_hasNotes)
                  Text(
                    'فيه ملاحظات من العميل',
                    style: cashierText(13, color: CashierColors.amber),
                  ),
                if (failed)
                  Text(
                    'بون المطبخ ما اتطبعش. افتح الطلب واطبعه تاني.',
                    style: cashierText(13, color: CashierColors.red),
                  ),
                if (order.courierName.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      CourierPhoto(url: order.courierAvatarUrl, size: 28),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          order.courierName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: cashierText(14),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 10),
                OrderRoad(stage: order.stage),
                if (order.stage == CashierStage.preparing && collected > 0)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      'جهّزت $collected من ${order.items.length}',
                      style: cashierText(13, color: CashierColors.green),
                    ),
                  ),
                if (action != null) ...[
                  const SizedBox(height: 12),
                  CashierActionButton(
                    label: action.label,
                    color: action.color,
                    busy: busy,
                    onPressed: action.run,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
