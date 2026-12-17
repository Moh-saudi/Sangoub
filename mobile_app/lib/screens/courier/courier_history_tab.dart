import 'package:flutter/material.dart';

import '../../core/services/api_service.dart';
import '../../core/services/courier_service.dart';
import 'courier_ui.dart';

/// "طلباتي": the orders this courier finished, twenty at a time.
class CourierHistoryTab extends StatefulWidget {
  const CourierHistoryTab({super.key, required this.service});

  final CourierService service;

  @override
  State<CourierHistoryTab> createState() => CourierHistoryTabState();
}

class CourierHistoryTabState extends State<CourierHistoryTab>
    with AutomaticKeepAliveClientMixin {
  final List<CourierHistoryOrder> _orders = [];
  final Set<String> _open = {};
  String? _cursor;
  bool _loaded = false;
  bool _loading = false;
  String? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    reload();
  }

  Future<void> reload() => _load(reset: true);

  Future<void> _load({bool reset = false}) async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await widget.service.history(cursor: reset ? null : _cursor);
      if (!mounted) return;
      setState(() {
        if (reset) _orders.clear();
        final known = _orders.map((order) => order.id).toSet();
        _orders.addAll(page.items.where((order) => known.add(order.id)));
        _cursor = page.nextCursor;
        _loaded = true;
      });
    } on ApiRequestException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'تعذر تحميل سجل التوصيل. تحقق من الإنترنت.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return RefreshIndicator(
      onRefresh: reload,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
        children: [
          Row(
            children: [
              Expanded(child: Text('طلباتي السابقة', style: courierText(17, weight: FontWeight.w800))),
              if (_loaded)
                Text('${_orders.length}${_cursor != null ? '+' : ''} طلب', style: courierText(12, color: CourierColors.muted)),
            ],
          ),
          const SizedBox(height: 12),
          if (_error != null && _orders.isEmpty)
            CourierEmpty(
              icon: Icons.wifi_off_rounded,
              title: 'تعذر التحميل',
              text: _error!,
              action: 'إعادة المحاولة',
              onAction: reload,
            )
          else if (!_loaded)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_orders.isEmpty)
            const CourierEmpty(
              icon: Icons.history_rounded,
              title: 'لا توجد طلبات سابقة',
              text: 'الطلبات التي تسلّمها تظهر هنا مع المبالغ وتاريخ التسليم.',
            )
          else ...[
            for (final order in _orders) ...[
              _HistoryCard(
                order: order,
                open: _open.contains(order.id),
                onToggle: () => setState(() {
                  if (!_open.remove(order.id)) _open.add(order.id);
                }),
              ),
              const SizedBox(height: 10),
            ],
            if (_cursor != null)
              OutlinedButton(
                style: courierSecondaryButton(),
                onPressed: _loading ? null : _load,
                child: _loading
                    ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Text('تحميل المزيد'),
              ),
          ],
        ],
      ),
    );
  }
}

class _HistoryCard extends StatelessWidget {
  const _HistoryCard({required this.order, required this.open, required this.onToggle});

  final CourierHistoryOrder order;
  final bool open;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final items = order.total - order.deliveryFee;
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: const BorderSide(color: CourierColors.line),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onToggle,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Text('#${order.orderNumber}', style: courierText(14, weight: FontWeight.w800)),
                  const SizedBox(width: 8),
                  order.delivered
                      ? const CourierBadge('تم التسليم', color: CourierColors.green, background: CourierColors.greenSoft)
                      : const CourierBadge('ملغي', color: CourierColors.red, background: Color(0xFFFEF2F2)),
                  const Spacer(),
                  Text(courierMoney(order.total), style: courierText(15, weight: FontWeight.w900)),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  const Icon(Icons.storefront_rounded, size: 16, color: CourierColors.orange),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      order.storeName.isEmpty ? 'متجر سنجوب' : order.storeName,
                      style: courierText(13, color: CourierColors.body),
                    ),
                  ),
                  if (order.deliveredAt != null)
                    Text(courierDateTime(order.deliveredAt!), style: courierText(11, color: CourierColors.muted)),
                ],
              ),
              if (order.delivered && (order.pickedUpAt != null || order.tip > 0)) ...[
                const SizedBox(height: 12),
                _TripStrip(order: order),
              ],
              if (open) ...[
                const Divider(height: 20, color: CourierColors.line),
                CourierRow('طريقة الدفع', courierPaymentName(order.paymentMethod)),
                if (order.deliveryFee > 0) ...[
                  CourierRow('قيمة الأصناف', courierMoney(items)),
                  CourierRow('رسوم التوصيل', courierMoney(order.deliveryFee)),
                ],
                CourierRow('الإجمالي', courierMoney(order.total), strong: true, valueColor: CourierColors.green),
                if (order.tip > 0)
                  CourierRow('إكرامية العميل لك', courierMoney(order.tip), valueColor: CourierColors.green),
                const Divider(height: 20, color: CourierColors.line),
                if (order.createdAt != null) CourierRow('وقت الطلب', courierClock(order.createdAt!)),
                if (order.readyAt != null) CourierRow('جاهز في المتجر', courierClock(order.readyAt!)),
                if (order.pickedUpAt != null) CourierRow('الاستلام من المتجر', courierClock(order.pickedUpAt!)),
                if (order.deliveredAt != null && order.delivered)
                  CourierRow('التسليم للعميل', courierClock(order.deliveredAt!)),
                if (order.tripMinutes != null) CourierRow('مدة المشوار', _minutes(order.tripMinutes!)),
                if (order.totalMinutes != null)
                  CourierRow('من الطلب حتى التسليم', _minutes(order.totalMinutes!), strong: true),
                const SizedBox(height: 6),
                Text(
                  'بيانات اتصال العميل تُخفى بعد التسليم لحماية خصوصيته.',
                  style: courierText(11, color: CourierColors.muted),
                ),
              ] else
                Align(
                  alignment: AlignmentDirectional.centerEnd,
                  child: Icon(Icons.expand_more_rounded, color: CourierColors.muted.withValues(alpha: 0.7)),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

String _minutes(int minutes) {
  if (minutes < 60) return '$minutes دقيقة';
  final hours = minutes ~/ 60;
  final rest = minutes % 60;
  return rest == 0 ? '$hours ساعة' : '$hours ساعة و$rest د';
}

/// Pickup and delivery times with the trip length between them, and the tip.
class _TripStrip extends StatelessWidget {
  const _TripStrip({required this.order});

  final CourierHistoryOrder order;

  @override
  Widget build(BuildContext context) {
    final trip = order.tripMinutes;
    return Container(
      key: ValueKey('courier-trip-${order.id}'),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: CourierColors.canvas,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        children: [
          _Point(label: 'استلام', time: order.pickedUpAt, color: CourierColors.orange),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Column(
                children: [
                  Text(
                    trip == null ? '' : _minutes(trip),
                    style: courierText(11, weight: FontWeight.w800, color: CourierColors.body),
                  ),
                  const SizedBox(height: 4),
                  Container(height: 2, color: CourierColors.line),
                ],
              ),
            ),
          ),
          _Point(label: 'تسليم', time: order.deliveredAt, color: CourierColors.green),
          if (order.tip > 0) ...[
            const SizedBox(width: 10),
            CourierBadge(
              'إكرامية ${courierShortMoney(order.tip)}',
              color: CourierColors.green,
              background: CourierColors.greenSoft,
            ),
          ],
        ],
      ),
    );
  }
}

class _Point extends StatelessWidget {
  const _Point({required this.label, required this.time, required this.color});

  final String label;
  final DateTime? time;
  final Color color;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
          const SizedBox(width: 5),
          Text(label, style: courierText(11, color: CourierColors.muted)),
        ],
      ),
      const SizedBox(height: 2),
      Text(time == null ? '-' : courierClock(time!), style: courierText(13, weight: FontWeight.w800)),
    ],
  );
}
