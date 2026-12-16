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
              if (open) ...[
                const Divider(height: 20, color: CourierColors.line),
                CourierRow('طريقة الدفع', courierPaymentName(order.paymentMethod)),
                if (order.deliveryFee > 0) ...[
                  CourierRow('قيمة الأصناف', courierMoney(items)),
                  CourierRow('رسوم التوصيل', courierMoney(order.deliveryFee)),
                ],
                CourierRow('الإجمالي', courierMoney(order.total), strong: true, valueColor: CourierColors.green),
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
