import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_service.dart';
import '../../core/utils/arabic_time.dart';
import '../../widgets/courier_photo.dart';
import '../../design/design.dart';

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
      OrderWait.fine => (Palette.muted, Palette.subtle),
      OrderWait.slow => (Palette.warning, Palette.warningSoft),
      OrderWait.late => (Palette.danger, Palette.dangerSoft),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: soft, borderRadius: Corner.small),
      child: Text(
        timeAgo(now.difference(order.createdAt)),
        style: AppType.work.note(color: tone),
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
                          ? Palette.success
                          : i == at
                          ? Palette.primary
                          : Palette.line,
                      borderRadius: Corner.small,
                    ),
                  ),
                  if (named) ...[
                    const SizedBox(height: 4),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        names[i],
                        style: AppType.work.note(
                          strong: i == at,
                          color: i == at ? Palette.primaryText : Palette.muted,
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
              color: ticked ? Palette.successSoft : Palette.subtle,
              borderRadius: Corner.small,
            ),
            child: Text(
              '${item.quantity}×',
              textDirection: TextDirection.ltr,
              style: AppType.work.title(
                color: ticked ? Palette.success : Palette.ink,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Level with the count beside it.
                const SizedBox(height: 5),
                Text(
                  item.name,
                  style: AppType.work.body(
                    strong: true,
                    color: ticked ? Palette.muted : Palette.ink,
                    decoration: ticked ? TextDecoration.lineThrough : null,
                  ),
                ),
                if (item.options.isNotEmpty)
                  Text(
                    item.options.join('، '),
                    style: AppType.work.body(color: Palette.muted),
                  ),
                if (item.notes.isNotEmpty)
                  Text(
                    'ملاحظة: ${item.notes}',
                    style: AppType.work.body(
                      color: Palette.warning,
                      strong: true,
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
              color: ticked ? Palette.success : Palette.muted,
            ),
          ],
        ],
      ),
    );
    if (onTap == null) return row;
    return Semantics(
      checked: ticked,
      child: InkWell(
        borderRadius: Corner.medium,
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
            style: AppType.work.body(strong: true),
          ),
        ),
        if (order.courierPhone.isNotEmpty)
          AppButton.outlined(
            'اتصل',
            icon: Icons.call_rounded,
            onPressed: () =>
                launchUrl(Uri(scheme: 'tel', path: order.courierPhone)),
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
    return AppDialog(
      title: 'كود التسليم',
      text:
          'اطلب من ${courier.isEmpty ? 'المندوب' : courier} الكود اللي ظاهر في تطبيقه للطلب \u2066#${widget.order.orderNumber}\u2069.',
      first: AppButton(
        'تأكيد التسليم',
        busy: _sending,
        onPressed: _ready || _sending ? _send : null,
      ),
      second: AppButton.outlined(
        'إلغاء',
        onPressed: _sending ? null : () => Navigator.of(context).pop(false),
      ),
      child: TextField(
        controller: _code,
        autofocus: true,
        keyboardType: TextInputType.number,
        textAlign: TextAlign.center,
        textDirection: TextDirection.ltr,
        maxLength: 4,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        style: AppType.work.number(),
        decoration: appField(context, label: 'الكود: 4 أرقام', error: _problem),
        onChanged: (_) => setState(() => _problem = null),
        onSubmitted: (_) => _send(),
      ),
    );
  }
}
