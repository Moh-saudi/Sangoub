import 'package:flutter/material.dart';

import '../../core/services/cashier_service.dart';
import '../../widgets/courier_photo.dart';
import 'cashier_order_parts.dart';
import '../../design/design.dart';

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

/// The pages the cashier swipes between: everything, then each stage of the
/// road that is drawn on every order.
enum QueuePage {
  all('الكل', 'مفيش طلبات دلوقتي', 'أول ما يوصل طلب هتسمع تنبيه وهيظهر هنا.'),
  received('جديد', 'مفيش طلبات جديدة', 'أول ما يوصل طلب هتسمع تنبيه.'),
  preparing('بيتحضّر', 'مفيش طلبات بتتحضّر', 'اقبل طلب جديد وهيظهر هنا.'),
  ready(
    'جاهز',
    'مفيش طلبات جاهزة',
    'الطلب اللي خلص تحضيره بيستنى المندوب هنا.',
  ),
  out('مع المندوب', 'مفيش طلبات مع المناديب', 'الطلب بييجي هنا بعد ما تسلّمه.');

  const QueuePage(this.title, this.empty, this.hint);
  final String title;
  final String empty;
  final String hint;

  bool has(CashierOrder order) => switch (this) {
    all => QueueGroup.of(order) != null,
    received => order.stage == CashierStage.received,
    preparing => order.stage == CashierStage.preparing,
    ready => order.stage == CashierStage.ready,
    out => order.stage == CashierStage.withCourier,
  };
}

/// The store's orders of one page.
class CashierQueue extends StatefulWidget {
  const CashierQueue({
    super.key,
    required this.orders,
    required this.stepOf,
    required this.isBusy,
    required this.onOpen,
    required this.onRefresh,
    this.page = QueuePage.all,
    this.openId,
    this.collected = const {},
  });

  final List<CashierOrder> orders;
  final QueuePage page;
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
    final sorted = QueueGroup.sorted(
      widget.orders.where(widget.page.has).toList(),
    );
    final now = DateTime.now();
    final children = <Widget>[];
    for (final group in QueueGroup.values) {
      final orders = sorted
          .where((order) => QueueGroup.of(order) == group)
          .toList();
      if (orders.isEmpty) continue;
      // Orders that left need nothing: they stay folded.
      final folds = group == QueueGroup.out && widget.page == QueuePage.all;
      // A page of one group is named by its tab.
      if (orders.length < sorted.length || widget.page == QueuePage.all) {
        children.add(
          _GroupTitle(
            group: group,
            count: orders.length,
            open: folds ? _showOut : null,
            onTap: folds ? () => setState(() => _showOut = !_showOut) : null,
          ),
        );
      }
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
      color: Palette.primary,
      onRefresh: widget.onRefresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(Gap.m, Gap.s, Gap.m, Gap.xl),
        children: children.isEmpty
            ? [
                Padding(
                  padding: const EdgeInsets.only(top: 64),
                  child: AppNotice(
                    icon: Icons.done_all_rounded,
                    color: Palette.success,
                    title: widget.page.empty,
                    text: widget.page.hint,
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
      borderRadius: Corner.medium,
      onTap: onTap,
      child: Container(
        constraints: BoxConstraints(minHeight: onTap == null ? 0 : 48),
        padding: const EdgeInsets.fromLTRB(4, 14, 4, 8),
        child: Row(
          children: [
            Text(
              group.title,
              style: yours
                  ? AppType.work.title()
                  : AppType.work.body(color: Palette.muted, strong: true),
            ),
            const SizedBox(width: 8),
            Text(
              '$count',
              style: yours
                  ? AppType.work.title(color: Palette.primaryText)
                  : AppType.work.body(color: Palette.muted, strong: true),
            ),
            if (open != null) ...[
              const Spacer(),
              Icon(
                open! ? Icons.expand_less_rounded : Icons.expand_more_rounded,
                color: Palette.muted,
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
        color: selected ? Palette.primarySoft : Palette.surface,
        shape: RoundedRectangleBorder(
          borderRadius: Corner.large,
          side: BorderSide(
            color: late
                ? Palette.danger
                : selected
                ? Palette.primary
                : Palette.line,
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
                      style: AppType.work.number(),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        order.customerName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppType.work.body(color: Palette.muted),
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
                  style: AppType.work.body(),
                ),
                if (_hasNotes)
                  Text(
                    'فيه ملاحظات من العميل',
                    style: AppType.work.note(color: Palette.warning),
                  ),
                if (failed)
                  Text(
                    'بون المطبخ ما اتطبعش. افتح الطلب واطبعه تاني.',
                    style: AppType.work.note(color: Palette.danger),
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
                          style: AppType.work.body(),
                        ),
                      ),
                    ],
                  ),
                ],
                if (order.stage == CashierStage.preparing && collected > 0)
                  Text(
                    'جهّزت $collected من ${order.items.length}',
                    style: AppType.work.note(color: Palette.success),
                  ),
                const SizedBox(height: Gap.m),
                // The step sits beside the road, so more orders fit.
                Row(
                  children: [
                    Expanded(child: OrderRoad(stage: order.stage)),
                    if (action != null) ...[
                      const SizedBox(width: Gap.l),
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 200),
                        child: AppButton(
                          action.label,
                          color: action.color,
                          busy: busy,
                          onPressed: action.run,
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
