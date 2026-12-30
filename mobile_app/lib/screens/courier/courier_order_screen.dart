import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/services/api_service.dart';
import '../../core/services/courier_contact.dart';
import '../../core/services/courier_service.dart';
import '../../providers/courier_controller.dart';
import '../../widgets/app_image.dart';
import 'courier_route_map.dart';
import 'courier_ui.dart';

/// One order from pickup to handing it to the customer, as on the web
/// portal's order page: the steps, the customer, the items, the money, and
/// the one action the courier takes next.
class CourierOrderScreen extends StatefulWidget {
  const CourierOrderScreen({
    super.key,
    required this.orderId,
    required this.controller,
  });

  final String orderId;
  final CourierController controller;

  @override
  State<CourierOrderScreen> createState() => _CourierOrderScreenState();
}

class _CourierOrderScreenState extends State<CourierOrderScreen> {
  final _code = TextEditingController();
  final _reference = TextEditingController();

  /// Photo of the transfer on the customer's phone, sent instead of typing
  /// the long reference number.
  String? _receipt;
  Uint8List? _receiptPreview;
  bool _typeReference = false;
  bool _collected = false;
  bool _working = false;
  Timer? _handoverPoll;

  @override
  void initState() {
    super.initState();
    _handoverPoll = Timer.periodic(const Duration(seconds: 8), (_) {
      if (!mounted) return;
      final task = _task;
      if (task == null || task.onTheWay || task.received) return;
      final waitingForCode = task.pickupPoints.any((p) => p.ready && !p.pickedUp);
      if (waitingForCode) {
        unawaited(widget.controller.refreshTasks());
      }
    });
  }

  @override
  void dispose() {
    _handoverPoll?.cancel();
    _code.dispose();
    _reference.dispose();
    super.dispose();
  }

  Future<void> _photoReceipt() async {
    final overlay = courierOverlay(context);
    try {
      final picked = await ImagePicker().pickImage(
        source: ImageSource.camera,
        maxWidth: 1280,
        maxHeight: 1600,
        imageQuality: 65,
      );
      if (picked == null || !mounted) return;
      final bytes = await picked.readAsBytes();
      final type = _imageType(bytes);
      if (type == null || bytes.length > 1000 * 1024) {
        showCourierToast(overlay, 'تعذر استخدام الصورة. صوّر الإيصال مرة أخرى.', kind: CourierToastKind.error);
        return;
      }
      setState(() {
        _receipt = 'data:image/$type;base64,${base64Encode(bytes)}';
        _receiptPreview = bytes;
        _collected = false;
      });
    } on PlatformException {
      showCourierToast(overlay, 'اسمح لسنجوب باستخدام الكاميرا لتصوير الإيصال.', kind: CourierToastKind.error);
    }
  }

  static String? _imageType(Uint8List bytes) {
    if (bytes.length < 12) return null;
    if (bytes[0] == 0xFF && bytes[1] == 0xD8) return 'jpeg';
    if (bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47) return 'png';
    if (ascii.decode(bytes.sublist(0, 4), allowInvalid: true) == 'RIFF' &&
        ascii.decode(bytes.sublist(8, 12), allowInvalid: true) == 'WEBP') {
      return 'webp';
    }
    return null;
  }

  CourierTask? get _task => widget.controller.tasks
      .where((task) => task.id == widget.orderId)
      .firstOrNull;

  Future<void> _run(
    Future<void> Function() action,
    String done, {
    bool close = false,
  }) async {
    if (_working) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _working = true);
    final overlay = courierOverlay(context);
    final navigator = Navigator.of(context);
    try {
      await action();
      showCourierToast(overlay, done);
      await widget.controller.refreshTasks();
      if (close && mounted) navigator.pop();
    } on ApiRequestException catch (error) {
      showCourierToast(overlay, error.message, kind: CourierToastKind.error);
    } catch (_) {
      showCourierToast(
        overlay,
        'تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.',
        kind: CourierToastKind.error,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final task = _task;
          return Scaffold(
            backgroundColor: CourierColors.canvas,
            appBar: AppBar(
              backgroundColor: Colors.white,
              surfaceTintColor: Colors.white,
              foregroundColor: CourierColors.ink,
              centerTitle: true,
              title: Column(
                children: [
                  Text('تفاصيل الطلب', style: courierText(16, weight: FontWeight.w800)),
                  if (task != null)
                    Text(
                      '#${task.orderNumber}',
                      style: courierText(12, color: CourierColors.muted),
                    ),
                ],
              ),
            ),
            body: task == null
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: CourierEmpty(
                      icon: Icons.task_alt_rounded,
                      title: 'لم يعد هذا الطلب معك',
                      text: 'تم تسليمه أو أعادت الإدارة توزيعه. تجده في "طلباتي".',
                      action: 'العودة للمهام',
                      onAction: () => Navigator.of(context).pop(),
                    ),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
                    children: [
                      _Steps(task: task),
                      const SizedBox(height: 12),
                      CourierRouteMap(
                        task: task,
                        courier: widget.controller.lastPosition,
                      ),
                      const SizedBox(height: 12),
                      _CustomerPanel(task: task),
                      const SizedBox(height: 12),
                      _PickupPanel(task: task),
                      const SizedBox(height: 12),
                      _ItemsPanel(task: task),
                      const SizedBox(height: 12),
                      _MoneyPanel(task: task),
                      const SizedBox(height: 16),
                      if (_working)
                        const Padding(
                          padding: EdgeInsets.all(16),
                          child: Center(child: CircularProgressIndicator()),
                        )
                      else
                        ..._actions(task),
                    ],
                  ),
          );
        },
      ),
    );
  }

  List<Widget> _actions(CourierTask task) {
    if (task.onTheWay) return _deliveryActions(task);
    if (task.received) {
      return [
        FilledButton.icon(
          key: const ValueKey('courier-depart'),
          style: courierPrimaryButton(const Color(0xFF0F766E)),
          icon: const Icon(Icons.two_wheeler_rounded),
          label: const Text('بدء التوصيل والانطلاق للعميل'),
          onPressed: () => _run(
            () => widget.controller.depart(task),
            'بدأ التوصيل. العميل يتابعك الآن.',
          ),
        ),
      ];
    }
    final ready = task.pickupPoints
        .where((point) => point.ready && !point.pickedUp)
        .toList();
    if (ready.isEmpty) {
      return [
        CourierPanel(
          color: CourierColors.amberSoft,
          borderColor: const Color(0xFFFDE68A),
          child: Text(
            'المتجر يجهّز الطلب الآن. يظهر زر الاستلام هنا عندما يجهز، ويصلك تنبيه.',
            style: courierText(13, weight: FontWeight.w700, color: CourierColors.amber),
          ),
        ),
      ];
    }
    return [
      for (final point in ready)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: _HandoverCode(
            key: ValueKey('courier-handover-${point.storeId}'),
            storeName: point.name,
            load: () => widget.controller.handoverCode(task, point.storeId),
          ),
        ),
      CourierPanel(
        color: CourierColors.blueSoft,
        borderColor: const Color(0xFFBFDBFE),
        child: Text(
          'أعطِ الكود الرباعي أعلاه للكاشير أو التاجر لتأكيد تسليم الطلب لك. بمجرد إدخاله سينتقل الطلب تلقائيًا لمرحلة التوصيل.',
          style: courierText(13, weight: FontWeight.w700, color: CourierColors.blue),
        ),
      ),
      const SizedBox(height: 10),
      OutlinedButton.icon(
        key: const ValueKey('courier-handover-refresh'),
        style: OutlinedButton.styleFrom(
          foregroundColor: CourierColors.ink,
          side: const BorderSide(color: CourierColors.line),
          minimumSize: const Size.fromHeight(50),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: courierText(14, weight: FontWeight.w800),
        ),
        icon: const Icon(Icons.refresh_rounded, size: 20),
        label: const Text('تحديث حالة الاستلام'),
        onPressed: () => unawaited(widget.controller.refreshTasks()),
      ),
    ];
  }

  List<Widget> _deliveryActions(CourierTask task) {
    final code = _code.text.trim();
    final reference = _reference.text.trim();
    final ready =
        RegExp(r'^[0-9]{4}$').hasMatch(code) &&
        _collected &&
        (!task.needsTransferConfirmation || _receipt != null || reference.isNotEmpty);
    return [
      CourierPanel(
        color: CourierColors.amberSoft,
        borderColor: const Color(0xFFFDE68A),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.key_rounded, color: CourierColors.amber, size: 20),
                const SizedBox(width: 8),
                Text(
                  'رمز الاستلام من العميل',
                  style: courierText(14, weight: FontWeight.w800, color: CourierColors.amber),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              'اطلب من العميل الرمز المكوّن من 4 أرقام الظاهر في تطبيقه.',
              style: courierText(12, color: CourierColors.amber),
            ),
            const SizedBox(height: 10),
            TextField(
              key: const ValueKey('courier-delivery-code'),
              controller: _code,
              keyboardType: TextInputType.number,
              textAlign: TextAlign.center,
              maxLength: 4,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              onChanged: (_) => setState(() {}),
              style: courierText(26, weight: FontWeight.w900),
              decoration: InputDecoration(
                counterText: '',
                hintText: '••••',
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ],
        ),
      ),
      if (task.needsTransferConfirmation) ...[
        const SizedBox(height: 10),
        _ReceiptPhoto(
          preview: _receiptPreview,
          onTake: _working ? null : _photoReceipt,
          onRemove: () => setState(() {
            _receipt = null;
            _receiptPreview = null;
            _collected = false;
          }),
        ),
        if (!_typeReference)
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              key: const ValueKey('courier-type-reference'),
              onPressed: () => setState(() => _typeReference = true),
              child: Text('أو اكتب الرقم المرجعي بدل الصورة', style: courierText(12, weight: FontWeight.w700, color: CourierColors.blue)),
            ),
          ),
      ],
      if (task.needsTransferConfirmation && _typeReference) ...[
        const SizedBox(height: 10),
        TextField(
          key: const ValueKey('courier-transfer-reference'),
          controller: _reference,
          textDirection: TextDirection.ltr,
          onChanged: (_) => setState(() => _collected = false),
          decoration: InputDecoration(
            labelText: 'الرقم المرجعي للتحويل',
            filled: true,
            fillColor: Colors.white,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      ],
      const SizedBox(height: 10),
      _CheckLine(
        key: const ValueKey('courier-collected'),
        value: _collected,
        color: CourierColors.green,
        text: task.isCash
            ? 'أؤكد تحصيل ${courierMoney(task.amountToCollect)} نقدًا وتسليم الطلب'
            : task.needsTransferConfirmation
            ? 'أؤكد وصول كامل المبلغ لحساب المستفيد وتسليم الطلب'
            : 'أؤكد تسليم الطلب للعميل',
        onChanged: (value) => setState(() => _collected = value),
      ),
      const SizedBox(height: 12),
      FilledButton.icon(
        key: const ValueKey('courier-delivery-confirm'),
        style: courierPrimaryButton(),
        icon: const Icon(Icons.check_circle_rounded),
        label: const Text('تأكيد التسليم'),
        onPressed: ready
            ? () => _run(
                () => widget.controller.deliver(
                  task,
                  code: code,
                  transferReference: task.needsTransferConfirmation && reference.isNotEmpty ? reference : null,
                  transferReceipt: task.needsTransferConfirmation ? _receipt : null,
                ),
                'تم تسليم الطلب #${task.orderNumber}. أحسنت!',
                close: true,
              )
            : null,
      ),
    ];
  }
}

class _Steps extends StatelessWidget {
  const _Steps({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    const labels = ['تجهيز المتجر', 'الاستلام', 'التسليم للعميل'];
    final step = task.step;
    final hint = task.onTheWay
        ? 'سلّم الطلب للعميل وأدخل رمز الاستلام.'
        : task.received
        ? 'استلمت الطلب. ابدأ التوصيل للعميل.'
        : step == 1
        ? 'الطلب جاهز. طابق الأصناف ثم أكّد الاستلام.'
        : 'المتجر يجهّز الطلب الآن.';
    return CourierPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              for (var index = 0; index < labels.length; index++) ...[
                if (index > 0) const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        height: 6,
                        decoration: BoxDecoration(
                          color: index < step
                              ? CourierColors.green
                              : index == step
                              ? CourierColors.orange
                              : CourierColors.line,
                          borderRadius: BorderRadius.circular(9),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        labels[index],
                        style: courierText(
                          11,
                          weight: FontWeight.w800,
                          color: index == step
                              ? CourierColors.ink
                              : index < step
                              ? CourierColors.green
                              : CourierColors.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 12),
          Text(hint, style: courierText(14, weight: FontWeight.w800)),
        ],
      ),
    );
  }
}

class _CustomerPanel extends StatelessWidget {
  const _CustomerPanel({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    final phone = courierInternationalNumber(task.customerPhone);
    return CourierPanel(
      title: 'العميل',
      icon: Icons.person_rounded,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(task.customerName, style: courierText(16, weight: FontWeight.w800)),
          if (task.customerPhone.isNotEmpty)
            Text(
              task.customerPhone,
              textDirection: TextDirection.ltr,
              textAlign: TextAlign.right,
              style: courierText(13, color: CourierColors.muted),
            ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.location_on_rounded, size: 18, color: CourierColors.muted),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  task.address.isEmpty ? 'العنوان غير مكتمل، اتصل بالعميل.' : task.address,
                  style: courierText(13, color: CourierColors.body, height: 1.5),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              if (phone != null) ...[
                Expanded(
                  child: _ContactTile(
                    key: const ValueKey('courier-call'),
                    label: 'اتصال',
                    icon: Container(
                      width: 34,
                      height: 34,
                      decoration: const BoxDecoration(color: Color(0xFF2563EB), shape: BoxShape.circle),
                      child: const Icon(Icons.phone_rounded, size: 19, color: Colors.white),
                    ),
                    onTap: () => openCourierDialer(phone),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _ContactTile(
                    key: const ValueKey('courier-whatsapp'),
                    label: 'واتساب',
                    icon: SvgPicture.asset('assets/images/whatsapp.svg', width: 34, height: 34),
                    onTap: () => courierOpenWhatsApp(
                      phone,
                      'مرحبًا، أنا كابتن سنجوب ومعي طلبك رقم ${task.orderNumber}.',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: _ContactTile(
                  key: const ValueKey('courier-maps'),
                  label: 'خرائط جوجل',
                  icon: SvgPicture.asset('assets/images/google_maps.svg', width: 34, height: 34),
                  onTap: () => openCourierDirections(
                    latitude: task.latitude,
                    longitude: task.longitude,
                    address: task.address,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// One contact action: the app's own logo above a one-line label.
class _ContactTile extends StatelessWidget {
  const _ContactTile({super.key, required this.icon, required this.label, required this.onTap});
  final Widget icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: CourierColors.canvas,
    borderRadius: BorderRadius.circular(16),
    child: InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
        child: Column(
          children: [
            SizedBox(height: 34, child: Center(child: icon)),
            const SizedBox(height: 6),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: courierText(12.5, weight: FontWeight.w800),
            ),
          ],
        ),
      ),
    ),
  );
}

class _PickupPanel extends StatelessWidget {
  const _PickupPanel({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    if (task.pickupPoints.isEmpty) return const SizedBox.shrink();
    return CourierPanel(
      title: task.pickupPoints.length > 1
          ? 'نقاط الاستلام (${task.pickupPoints.length})'
          : 'الاستلام من',
      icon: Icons.storefront_rounded,
      child: Column(
        children: [
          for (final point in task.pickupPoints)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(point.name, style: courierText(14, weight: FontWeight.w800)),
                        if (point.address.isNotEmpty)
                          Text(point.address, style: courierText(12, color: CourierColors.muted)),
                      ],
                    ),
                  ),
                  point.pickedUp
                      ? const CourierBadge('استلمت', color: CourierColors.green, background: CourierColors.greenSoft)
                      : point.ready
                      ? const CourierBadge('جاهز', color: CourierColors.orange, background: CourierColors.orangeSoft)
                      : const CourierBadge('يجهّز', color: CourierColors.amber, background: CourierColors.amberSoft),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _ItemsPanel extends StatelessWidget {
  const _ItemsPanel({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    final count = task.items.fold<int>(0, (sum, item) => sum + item.quantity);
    return CourierPanel(
      title: 'المنتجات ($count قطعة)',
      icon: Icons.shopping_bag_rounded,
      child: Column(
        children: [
          for (final item in task.items)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  AppImage(
                    urlOrPath: item.imageUrl,
                    width: 48,
                    height: 48,
                    borderRadius: BorderRadius.circular(12),
                    fallbackIcon: Icons.shopping_bag_outlined,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(item.name, style: courierText(13.5, weight: FontWeight.w800)),
                        if (item.options.isNotEmpty)
                          Text(
                            item.options.join(' - '),
                            style: courierText(11, color: CourierColors.muted),
                          ),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: CourierColors.orangeSoft,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '×${item.quantity}',
                      textDirection: TextDirection.ltr,
                      style: courierText(14, weight: FontWeight.w900, color: CourierColors.orange),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _MoneyPanel extends StatelessWidget {
  const _MoneyPanel({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CourierPanel(
          child: Column(
            children: [
              CourierRow('طريقة الدفع', courierPaymentName(task.paymentMethod)),
              const Divider(height: 18, color: CourierColors.line),
              CourierRow('إجمالي الطلب', courierMoney(task.total), strong: true, valueColor: CourierColors.green),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (task.amountToCollect > 0)
          CourierPanel(
            color: CourierColors.amberSoft,
            borderColor: const Color(0xFFFDE68A),
            child: Row(
              children: [
                const Icon(Icons.payments_rounded, color: CourierColors.amber),
                const SizedBox(width: 10),
                Expanded(
                  child: Text('حصّل من العميل نقدًا', style: courierText(14, weight: FontWeight.w800, color: CourierColors.amber)),
                ),
                Text(courierMoney(task.amountToCollect), style: courierText(16, weight: FontWeight.w900, color: CourierColors.amber)),
              ],
            ),
          )
        else if (task.needsTransferConfirmation)
          CourierPanel(
            color: CourierColors.blueSoft,
            borderColor: const Color(0xFFBFDBFE),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.receipt_long_rounded, color: CourierColors.blue),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'لم تتأكد سنجوب من التحويل بعد. لا تحصّل نقدًا: عند التسليم صوّر إيصال التحويل من هاتف العميل.',
                    style: courierText(13, weight: FontWeight.w800, color: CourierColors.blue, height: 1.6),
                  ),
                ),
              ],
            ),
          )
        else if (task.paidOnline)
          CourierPanel(
            color: CourierColors.blueSoft,
            borderColor: const Color(0xFFBFDBFE),
            child: Row(
              children: [
                const Icon(Icons.verified_rounded, color: CourierColors.blue),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'مدفوع بالكامل. لا تحصّل أي مبلغ من العميل.',
                    style: courierText(13, weight: FontWeight.w800, color: CourierColors.blue),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _CheckLine extends StatelessWidget {
  const _CheckLine({
    super.key,
    required this.value,
    required this.text,
    required this.color,
    required this.onChanged,
  });

  final bool value;
  final String text;
  final Color color;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Material(
    color: value ? color.withValues(alpha: 0.06) : Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: BorderSide(color: value ? color : CourierColors.line),
    ),
    child: InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: () => onChanged(!value),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(8, 6, 14, 6),
        child: Row(
          children: [
            Checkbox(
              value: value,
              activeColor: color,
              onChanged: (next) => onChanged(next ?? false),
            ),
            Expanded(child: Text(text, style: courierText(13, weight: FontWeight.w700))),
          ],
        ),
      ),
    ),
  );
}

/// Camera button for the transfer receipt, then its thumbnail.
class _ReceiptPhoto extends StatelessWidget {
  const _ReceiptPhoto({required this.preview, required this.onTake, required this.onRemove});

  final Uint8List? preview;
  final VoidCallback? onTake;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final photo = preview;
    if (photo == null) {
      return OutlinedButton.icon(
        key: const ValueKey('courier-receipt-photo'),
        onPressed: onTake,
        style: OutlinedButton.styleFrom(
          foregroundColor: CourierColors.blue,
          backgroundColor: CourierColors.blueSoft,
          side: const BorderSide(color: Color(0xFFBFDBFE), width: 1.5),
          minimumSize: const Size.fromHeight(64),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          textStyle: courierText(15, weight: FontWeight.w800),
        ),
        icon: const Icon(Icons.photo_camera_rounded, size: 24),
        label: const Text('صوّر إيصال التحويل'),
      );
    }
    return CourierPanel(
      color: CourierColors.greenSoft,
      borderColor: const Color(0xFFA7F3D0),
      child: Row(
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Image.memory(photo, width: 56, height: 72, fit: BoxFit.cover),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('تم تصوير الإيصال', style: courierText(14, weight: FontWeight.w800, color: CourierColors.green)),
                const SizedBox(height: 2),
                Text('يظهر للإدارة مع الطلب في لوحة التحكم.', style: courierText(11, color: CourierColors.body)),
              ],
            ),
          ),
          IconButton(
            tooltip: 'إعادة التصوير',
            onPressed: onTake,
            icon: const Icon(Icons.refresh_rounded, color: CourierColors.blue),
          ),
          IconButton(
            tooltip: 'حذف الصورة',
            onPressed: onRemove,
            icon: const Icon(Icons.close_rounded, color: CourierColors.muted),
          ),
        ],
      ),
    );
  }
}

/// The code the courier reads to the store's cashier, who types it to
/// record the pickup. A store without the cashier screen uses the button.
class _HandoverCode extends StatefulWidget {
  const _HandoverCode({super.key, required this.storeName, required this.load});

  final String storeName;
  final Future<String> Function() load;

  @override
  State<_HandoverCode> createState() => _HandoverCodeState();
}

class _HandoverCodeState extends State<_HandoverCode> {
  late Future<String> _code = widget.load();

  @override
  Widget build(BuildContext context) {
    return CourierPanel(
      color: CourierColors.amberSoft,
      borderColor: const Color(0xFFFDE68A),
      child: FutureBuilder<String>(
        future: _code,
        builder: (context, snapshot) {
          final code = snapshot.data ?? '';
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'كود التسليم في ${widget.storeName}',
                style: courierText(13, weight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              if (snapshot.connectionState != ConnectionState.done)
                const Center(child: CircularProgressIndicator())
              else if (code.length == 4)
                Text(
                  code.split('').join(' '),
                  textAlign: TextAlign.center,
                  textDirection: TextDirection.ltr,
                  style: courierText(34, weight: FontWeight.w900),
                )
              else
                TextButton(
                  onPressed: () => setState(() => _code = widget.load()),
                  child: const Text('تعذر تحميل الكود. اضغط للمحاولة مرة أخرى.'),
                ),
              Text(
                'قول الكود للكاشير عشان يسجّل إنك استلمت الطلب.',
                style: courierText(12, weight: FontWeight.w600, color: CourierColors.amber),
              ),
            ],
          );
        },
      ),
    );
  }
}
