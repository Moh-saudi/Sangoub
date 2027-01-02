import 'package:flutter/material.dart';

import '../../core/services/api_service.dart';
import '../../core/services/courier_service.dart';
import '../../core/utils/arabic_time.dart';
import '../../design/design.dart';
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
        setState(() => _error = 'تحقق من الاتصال بالإنترنت ثم أعد المحاولة.');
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
        padding: appListPadding(context),
        children: [
          if (_error != null && _orders.isEmpty)
            AppNotice(
              icon: AppIcons.wifiOff,
              title: 'تعذّر تحميل الطلبات',
              text: _error!,
              action: 'إعادة المحاولة',
              onAction: reload,
            )
          else if (!_loaded)
            const AppLoading()
          else if (_orders.isEmpty)
            const AppNotice(
              icon: AppIcons.history,
              title: 'لا توجد طلبات بعد',
              text: 'تظهر هنا الطلبات التي سلّمتها بمبلغها ووقتها.',
            )
          else ...[
            for (final order in _orders)
              Padding(
                padding: const EdgeInsets.only(bottom: Gap.m),
                child: _HistoryCard(
                  order: order,
                  open: _open.contains(order.id),
                  onToggle: () => setState(() {
                    if (!_open.remove(order.id)) _open.add(order.id);
                  }),
                ),
              ),
            if (_cursor != null)
              AppButton.outlined(
                'عرض المزيد',
                busy: _loading,
                onPressed: _load,
              ),
          ],
        ],
      ),
    );
  }
}

class _HistoryCard extends StatelessWidget {
  const _HistoryCard({
    required this.order,
    required this.open,
    required this.onToggle,
  });

  final CourierHistoryOrder order;
  final bool open;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final trip = order.tripMinutes;
    return AppCard(
      padding: EdgeInsets.zero,
      child: InkWell(
        onTap: onToggle,
        child: Padding(
          padding: const EdgeInsets.all(Gap.l),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      order.storeName.isEmpty ? 'طلب توصيل' : order.storeName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: context.type.title(),
                    ),
                  ),
                  const SizedBox(width: Gap.s),
                  Text(
                    courierShortMoney(order.total),
                    style: context.type.title(),
                  ),
                ],
              ),
              Text(
                [
                  courierOrderNumber(order.orderNumber),
                  if (order.deliveredAt != null)
                    courierDateTime(order.deliveredAt!),
                ].join('، '),
                style: context.type.note(),
              ),
              const SizedBox(height: Gap.s),
              Row(
                children: [
                  Expanded(
                    child: Wrap(
                      spacing: Gap.s,
                      runSpacing: Gap.xs,
                      children: [
                        order.delivered
                            ? const CourierBadge('تم التسليم', tone: Tone.good)
                            : const CourierBadge('ملغي', tone: Tone.bad),
                        if (order.delivered && trip != null)
                          CourierBadge(
                            _minutes(trip),
                            key: ValueKey('courier-trip-${order.id}'),
                            icon: AppIcons.clock,
                          ),
                        if (order.tip > 0)
                          CourierBadge(
                            'إكرامية ${courierShortMoney(order.tip)}',
                            tone: Tone.good,
                            icon: AppIcons.handHeart,
                          ),
                      ],
                    ),
                  ),
                  Icon(
                    open ? AppIcons.chevronUp : AppIcons.chevronDown,
                    color: Palette.muted,
                  ),
                ],
              ),
              if (open) ..._details(context),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _details(BuildContext context) => [
    const Divider(height: Gap.xl, color: Palette.line),
    CourierRow('طريقة الدفع', courierPaymentName(order.paymentMethod)),
    if (order.deliveryFee > 0)
      CourierRow('رسوم التوصيل', courierMoney(order.deliveryFee)),
    if (order.tip > 0)
      CourierRow(
        'إكرامية من العميل',
        courierMoney(order.tip),
        valueColor: Palette.success,
      ),
    CourierRow('الإجمالي', courierMoney(order.total), strong: true),
    const Divider(height: Gap.xl, color: Palette.line),
    if (order.createdAt != null)
      CourierRow('وقت الطلب', courierClock(order.createdAt!)),
    if (order.readyAt != null)
      CourierRow('جاهز في المتجر', courierClock(order.readyAt!)),
    if (order.pickedUpAt != null)
      CourierRow('تم الاستلام', courierClock(order.pickedUpAt!)),
    if (order.deliveredAt != null && order.delivered)
      CourierRow('تم التسليم', courierClock(order.deliveredAt!)),
    if (order.totalMinutes != null)
      CourierRow('من الطلب إلى التسليم', _minutes(order.totalMinutes!)),
    const SizedBox(height: Gap.s),
    Text(
      'يُخفى رقم العميل بعد التسليم حفاظًا على خصوصيته.',
      style: context.type.note(),
    ),
  ];
}

String _minutes(int minutes) {
  String count(int value) => arabicCount(
    value,
    one: 'دقيقة',
    two: 'دقيقتان',
    few: 'دقائق',
    many: 'دقيقة',
  );
  if (minutes < 60) return count(minutes);
  final hours = arabicCount(
    minutes ~/ 60,
    one: 'ساعة',
    two: 'ساعتان',
    few: 'ساعات',
    many: 'ساعة',
  );
  final rest = minutes % 60;
  return rest == 0 ? hours : '$hours و${count(rest)}';
}
