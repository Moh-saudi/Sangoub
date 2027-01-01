import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_service.dart';
import '../../widgets/courier_photo.dart';
import 'cashier_courier_tracker.dart';
import 'cashier_style.dart';

/// How long an order may wait before the card warns, then alarms, counted
/// from when the customer placed it.
enum OrderWait {
  fine,
  slow,
  late;

  static OrderWait of(CashierOrder order, DateTime now) {
    final limits = switch (order.stage) {
      CashierStage.received when order.paymentReady => (5, 10),
      CashierStage.preparing => (20, 35),
      CashierStage.ready => (30, 45),
      _ => null,
    };
    if (limits == null) return fine;
    final minutes = now.difference(order.createdAt).inMinutes;
    if (minutes >= limits.$2) return late;
    return minutes >= limits.$1 ? slow : fine;
  }
}

/// One order as the cashier handles it: what to prepare, and the next step.
class CashierOrderCard extends StatefulWidget {
  const CashierOrderCard({
    super.key,
    required this.order,
    required this.onAdvance,
    this.onHandOver,
    this.onPickCourier,
    this.locateCourier,
    this.collected = const {},
    this.onToggleItem,
    this.busy = false,
    this.now,
  });

  final CashierOrder order;
  final bool busy;
  final void Function(CashierStage next) onAdvance;

  /// Asks for the courier's code; null hides the button.
  final VoidCallback? onHandOver;

  /// Opens the courier choice; null hides the button.
  final VoidCallback? onPickCourier;

  /// Where the courier coming for the order is; null hides the map.
  final Future<CourierOnTheWay?> Function()? locateCourier;

  /// Items already put in the bag, by their place in the order.
  final Set<int> collected;

  /// Ticks an item while preparing; null leaves a plain list.
  final void Function(int index)? onToggleItem;

  /// Tests fix the clock.
  final DateTime? now;

  @override
  State<CashierOrderCard> createState() => _CashierOrderCardState();
}

class _CashierOrderCardState extends State<CashierOrderCard> {
  /// A long order is shortened unless it is being prepared.
  static const _shown = 4;
  bool _expanded = false;

  CashierOrder get order => widget.order;
  bool get _ticking =>
      widget.onToggleItem != null && order.stage == CashierStage.preparing;

  static String _age(Duration wait) {
    final minutes = wait.inMinutes;
    if (minutes < 1) return 'دلوقتي';
    if (minutes < 60) {
      return 'من ${arabicCount(minutes, one: 'دقيقة', two: 'دقيقتين', few: 'دقايق', many: 'دقيقة')}';
    }
    if (wait.inHours < 24) {
      return 'من ${arabicCount(wait.inHours, one: 'ساعة', two: 'ساعتين', few: 'ساعات', many: 'ساعة')}';
    }
    return 'من ${arabicCount(wait.inDays, one: 'يوم', two: 'يومين', few: 'أيام', many: 'يوم')}';
  }

  String _summary() {
    final items = arabicCount(
      order.items.length,
      one: 'صنف واحد',
      two: 'صنفين',
      few: 'أصناف',
      many: 'صنف',
    );
    final pieces = arabicCount(
      order.pieces,
      one: 'قطعة واحدة',
      two: 'قطعتين',
      few: 'قطع',
      many: 'قطعة',
    );
    return '$items، $pieces';
  }

  @override
  Widget build(BuildContext context) {
    final now = widget.now ?? DateTime.now();
    final wait = OrderWait.of(order, now);
    final (tone, soft) = switch (wait) {
      OrderWait.fine => (CashierColors.muted, CashierColors.subtle),
      OrderWait.slow => (CashierColors.amber, CashierColors.amberSoft),
      OrderWait.late => (CashierColors.red, CashierColors.redSoft),
    };
    final shorten = !_expanded && !_ticking && order.items.length > _shown + 1;
    final visible = shorten ? _shown : order.items.length;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: wait == OrderWait.late
              ? CashierColors.red
              : order.stage == CashierStage.received
              ? CashierColors.orange
              : CashierColors.line,
          width: wait == OrderWait.late || order.stage == CashierStage.received
              ? 1.5
              : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '#${order.orderNumber}',
                  textDirection: TextDirection.ltr,
                  textAlign: TextAlign.right,
                  style: cashierText(20, weight: FontWeight.w900),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: soft,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      wait == OrderWait.late
                          ? Icons.priority_high_rounded
                          : Icons.schedule_rounded,
                      size: 15,
                      color: tone,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      _age(now.difference(order.createdAt)),
                      style: cashierText(13, color: tone),
                    ),
                  ],
                ),
              ),
            ],
          ),
          Text(
            _ticking && widget.collected.isNotEmpty
                ? 'جهّزت ${widget.collected.length} من ${order.items.length}'
                : _summary(),
            key: const ValueKey('cashier-order-summary'),
            style: cashierText(
              13,
              color: _ticking && widget.collected.isNotEmpty
                  ? CashierColors.green
                  : CashierColors.muted,
            ),
          ),
          if (order.notes.isNotEmpty)
            Container(
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: CashierColors.amberSoft,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                'ملاحظات الطلب: ${order.notes}',
                style: cashierText(
                  14,
                  color: CashierColors.amber,
                  weight: FontWeight.w800,
                ),
              ),
            ),
          const Divider(height: 18, color: CashierColors.line),
          for (var index = 0; index < visible; index++)
            _ItemRow(
              item: order.items[index],
              ticked: widget.collected.contains(index),
              onTap: _ticking ? () => widget.onToggleItem!(index) : null,
            ),
          if (shorten)
            TextButton(
              key: const ValueKey('cashier-more-items'),
              style: TextButton.styleFrom(
                minimumSize: const Size.fromHeight(48),
                foregroundColor: CashierColors.orangeText,
              ),
              onPressed: () => setState(() => _expanded = true),
              child: Text(
                'عرض كل الأصناف (${order.items.length})',
                style: cashierText(14, color: CashierColors.orangeText),
              ),
            ),
          if (order.issueOpen)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'فيه مشكلة مفتوحة على الطلب ده. راجعها من لوحة المتجر.',
                style: cashierText(13, color: CashierColors.red),
              ),
            ),
          const SizedBox(height: 8),
          _footer(),
        ],
      ),
    );
  }

  Widget _footer() {
    switch (order.stage) {
      case CashierStage.received:
        if (!order.paymentReady) {
          return const _Note('مستني تأكيد الدفع الإلكتروني قبل التحضير.');
        }
        return CashierActionButton(
          label: 'قبول وبدء التحضير',
          busy: widget.busy,
          onPressed: () => widget.onAdvance(CashierStage.preparing),
        );
      case CashierStage.preparing:
        return CashierActionButton(
          label: 'الطلب جاهز للتسليم',
          busy: widget.busy,
          color: CashierColors.green,
          onPressed: () => widget.onAdvance(CashierStage.ready),
        );
      case CashierStage.ready:
        if (order.courierName.isEmpty) {
          if (widget.onPickCourier == null || !order.paymentReady) {
            return const _Note('جاهز، ومستني مندوب يقبل الطلب.');
          }
          return CashierActionButton(
            label: 'اختيار مندوب',
            busy: widget.busy,
            onPressed: widget.onPickCourier!,
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _CourierLine(order: order, text: 'المندوب جاي يستلم'),
            if (widget.locateCourier != null) ...[
              const SizedBox(height: 8),
              CashierCourierTracker(
                key: ValueKey('cashier-tracker-${order.id}'),
                locate: widget.locateCourier!,
              ),
            ],
            if (widget.onHandOver != null) ...[
              const SizedBox(height: 8),
              CashierActionButton(
                label: 'تسليم للمندوب بالكود',
                busy: widget.busy,
                color: CashierColors.ink,
                onPressed: widget.onHandOver!,
              ),
            ],
          ],
        );
      case CashierStage.withCourier:
        return _CourierLine(order: order, text: 'استلمه المندوب');
      case CashierStage.done:
        return const SizedBox.shrink();
    }
  }
}

/// One item: how many, what, and its choices. While preparing, a tap ticks it.
class _ItemRow extends StatelessWidget {
  const _ItemRow({required this.item, required this.ticked, this.onTap});

  final CashierItem item;
  final bool ticked;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            constraints: const BoxConstraints(minWidth: 40, minHeight: 34),
            padding: const EdgeInsets.symmetric(horizontal: 6),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: ticked ? CashierColors.greenSoft : CashierColors.subtle,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              '${item.quantity}×',
              textDirection: TextDirection.ltr,
              style: cashierText(
                17,
                weight: FontWeight.w900,
                color: ticked ? CashierColors.green : CashierColors.ink,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name,
                  style: cashierText(
                    16,
                    weight: FontWeight.w800,
                    color: ticked ? CashierColors.muted : CashierColors.ink,
                    decoration: ticked ? TextDecoration.lineThrough : null,
                  ),
                ),
                if (item.options.isNotEmpty)
                  Text(
                    item.options.join('، '),
                    style: cashierText(14, color: CashierColors.muted),
                  ),
                if (item.notes.isNotEmpty)
                  Text(
                    'ملاحظة: ${item.notes}',
                    style: cashierText(
                      14,
                      color: CashierColors.amber,
                      weight: FontWeight.w800,
                    ),
                  ),
              ],
            ),
          ),
          if (onTap != null) ...[
            const SizedBox(width: 8),
            Icon(
              ticked
                  ? Icons.check_circle_rounded
                  : Icons.radio_button_unchecked_rounded,
              size: 28,
              color: ticked ? CashierColors.green : const Color(0xFF94A3B8),
            ),
          ],
        ],
      ),
    );
    if (onTap == null) return row;
    return Semantics(
      checked: ticked,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () {
          HapticFeedback.selectionClick();
          onTap!();
        },
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: row,
        ),
      ),
    );
  }
}

class CashierActionButton extends StatelessWidget {
  const CashierActionButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.color = CashierColors.orange,
  });

  final String label;
  final VoidCallback onPressed;
  final bool busy;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return FilledButton(
      style: FilledButton.styleFrom(
        backgroundColor: color,
        disabledBackgroundColor: color.withValues(alpha: 0.7),
        minimumSize: const Size.fromHeight(56),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      onPressed: busy ? null : onPressed,
      child: busy
          ? const SizedBox(
              width: 22,
              height: 22,
              child: CircularProgressIndicator(
                strokeWidth: 2.5,
                color: Colors.white,
              ),
            )
          : Text(
              label,
              textAlign: TextAlign.center,
              style: cashierText(
                18,
                color: Colors.white,
                weight: FontWeight.w800,
              ),
            ),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
    decoration: BoxDecoration(
      color: CashierColors.subtle,
      borderRadius: BorderRadius.circular(12),
    ),
    child: Text(text, style: cashierText(14, color: const Color(0xFF475569))),
  );
}

class _CourierLine extends StatelessWidget {
  const _CourierLine({required this.order, required this.text});
  final CashierOrder order;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        CourierPhoto(url: order.courierAvatarUrl, size: 44),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            order.courierName.isEmpty ? text : '$text: ${order.courierName}',
            style: cashierText(15, weight: FontWeight.w800),
          ),
        ),
        if (order.courierPhone.isNotEmpty)
          IconButton.filledTonal(
            tooltip: 'اتصال بالمندوب',
            constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
            onPressed: () =>
                launchUrl(Uri(scheme: 'tel', path: order.courierPhone)),
            icon: const Icon(Icons.call_rounded),
          ),
      ],
    );
  }
}

/// Asks the cashier for the 4-digit code shown in the courier's app. A wrong
/// code is said here, so the cashier types it again without starting over.
class HandoverCodeDialog extends StatefulWidget {
  const HandoverCodeDialog({
    super.key,
    required this.order,
    required this.onConfirm,
  });

  final CashierOrder order;

  /// Sends the code; returns what went wrong, or null.
  final Future<String?> Function(String code) onConfirm;

  @override
  State<HandoverCodeDialog> createState() => _HandoverCodeDialogState();
}

class _HandoverCodeDialogState extends State<HandoverCodeDialog> {
  final _code = TextEditingController();
  bool _sending = false;
  String? _problem;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  bool get _ready => !_sending && RegExp(r'^[0-9]{4}$').hasMatch(_code.text);

  Future<void> _send() async {
    if (!_ready) return;
    setState(() {
      _sending = true;
      _problem = null;
    });
    final problem = await widget.onConfirm(_code.text);
    if (!mounted) return;
    if (problem == null) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _sending = false;
      _problem = problem;
    });
  }

  @override
  Widget build(BuildContext context) {
    final courier = widget.order.courierName;
    return AlertDialog(
      scrollable: true,
      title: Text(
        'كود التسليم',
        style: cashierText(18, weight: FontWeight.w800),
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'اطلب من ${courier.isEmpty ? 'المندوب' : courier} الكود اللي ظاهر في تطبيقه للطلب #${widget.order.orderNumber}.',
            style: cashierText(14, color: CashierColors.muted),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _code,
            autofocus: true,
            keyboardType: TextInputType.number,
            textAlign: TextAlign.center,
            textDirection: TextDirection.ltr,
            maxLength: 4,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            style: cashierText(30, weight: FontWeight.w900),
            decoration: InputDecoration(
              counterText: '',
              hintText: '----',
              errorText: _problem,
              errorMaxLines: 3,
              errorStyle: cashierText(13, color: CashierColors.red),
            ),
            onChanged: (_) => setState(() => _problem = null),
            onSubmitted: (_) => _send(),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _sending ? null : () => Navigator.of(context).pop(false),
          child: Text('إلغاء', style: cashierText(15)),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: CashierColors.orange,
            minimumSize: const Size(0, 48),
          ),
          onPressed: _ready ? _send : null,
          child: Text(
            _sending ? 'جارٍ التأكيد…' : 'تأكيد التسليم',
            style: cashierText(
              15,
              color: _ready ? Colors.white : CashierColors.muted,
            ),
          ),
        ),
      ],
    );
  }
}
