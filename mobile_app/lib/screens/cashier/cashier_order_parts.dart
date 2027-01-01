import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_service.dart';
import '../../widgets/courier_photo.dart';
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

/// "من 12 دقيقة": how long ago the customer ordered.
String orderAge(Duration wait) {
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

String orderSummary(CashierOrder order) {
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

/// What the cashier does next with an order; null while others act.
typedef OrderStep = ({String label, Color color, VoidCallback run});

/// The age of an order, louder the longer it waits.
class OrderAgeChip extends StatelessWidget {
  const OrderAgeChip({super.key, required this.order, required this.now});
  final CashierOrder order;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final wait = OrderWait.of(order, now);
    final (tone, soft) = switch (wait) {
      OrderWait.fine => (CashierColors.muted, CashierColors.subtle),
      OrderWait.slow => (CashierColors.amber, CashierColors.amberSoft),
      OrderWait.late => (CashierColors.red, CashierColors.redSoft),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: soft,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        orderAge(now.difference(order.createdAt)),
        style: cashierText(13, color: tone),
      ),
    );
  }
}

/// The order's road in four steps, the one it is at named.
class OrderRoad extends StatelessWidget {
  const OrderRoad({super.key, required this.stage, this.named = false});
  final CashierStage stage;

  /// Writes every step's name under it.
  final bool named;

  static const names = ['جديد', 'بيتحضّر', 'جاهز', 'مع المندوب'];

  @override
  Widget build(BuildContext context) {
    final at = stage.index.clamp(0, names.length - 1);
    return Semantics(
      label: 'المرحلة: ${names[at]}',
      excludeSemantics: true,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < names.length; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: Column(
                children: [
                  Container(
                    height: named ? 6 : 4,
                    decoration: BoxDecoration(
                      color: i < at
                          ? CashierColors.green
                          : i == at
                          ? CashierColors.orange
                          : CashierColors.line,
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                  if (named) ...[
                    const SizedBox(height: 4),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        names[i],
                        style: cashierText(
                          13,
                          weight: i == at ? FontWeight.w800 : FontWeight.w600,
                          color: i == at
                              ? CashierColors.orangeText
                              : CashierColors.muted,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// One item: how many, what, and its choices. While preparing, a tap ticks it.
class OrderItemRow extends StatelessWidget {
  const OrderItemRow({
    super.key,
    required this.item,
    required this.ticked,
    this.onTap,
  });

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

class CashierNote extends StatelessWidget {
  const CashierNote(this.text, {super.key});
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

class OrderCourierLine extends StatelessWidget {
  const OrderCourierLine({super.key, required this.order, required this.text});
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
