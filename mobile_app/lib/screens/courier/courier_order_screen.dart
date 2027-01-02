import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:image_picker/image_picker.dart';
import 'package:latlong2/latlong.dart';

import '../../core/services/api_service.dart';
import '../../core/services/courier_contact.dart';
import '../../core/services/courier_service.dart';
import '../../design/design.dart';
import '../../providers/courier_controller.dart';
import '../../widgets/app_image.dart';
import 'courier_place.dart';
import 'courier_route_map.dart';
import 'courier_tasks_tab.dart';
import 'courier_ui.dart';

/// One order from pickup to handing it to the customer, as on the web
/// portal's order page: the steps, the customer, the items, the money, and
/// the one action the courier takes next.
class CourierOrderScreen extends StatefulWidget {
  const CourierOrderScreen({
    super.key,
    required this.orderId,
    required this.controller,
    this.dock,
  });

  final String orderId;
  final CourierController controller;

  /// The sections of the app, which stay at the bottom of this page too.
  final WidgetBuilder? dock;

  @override
  State<CourierOrderScreen> createState() => _CourierOrderScreenState();
}

class _CourierOrderScreenState extends State<CourierOrderScreen> {
  final _code = TextEditingController();

  /// Where the phone was last, until the controller follows it.
  LatLng? _place;
  final _reference = TextEditingController();

  /// Photo of the transfer on the customer's phone, sent instead of typing
  /// the long reference number.
  String? _receipt;
  Uint8List? _receiptPreview;
  bool _typeReference = false;
  bool _collected = false;
  bool _working = false;
  Timer? _handoverPoll;

  void _say(String text, {MessageKind kind = MessageKind.done}) =>
      showAppMessage(context, text, kind: kind, type: AppType.work, above: 64);

  @override
  void initState() {
    super.initState();
    if (widget.controller.lastPosition == null) {
      courierLastKnownPlace().then((place) {
        if (mounted && place != null) setState(() => _place = place);
      });
    }
    _handoverPoll = Timer.periodic(const Duration(seconds: 8), (_) {
      if (!mounted) return;
      final task = _task;
      if (task == null || task.onTheWay || task.received) return;
      final waitingForCode = task.pickupPoints.any(
        (p) => p.ready && !p.pickedUp,
      );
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
        _say(
          'تعذّر استخدام الصورة. صوّر الإيصال مرة أخرى.',
          kind: MessageKind.problem,
        );
        return;
      }
      setState(() {
        _receipt = 'data:image/$type;base64,${base64Encode(bytes)}';
        _receiptPreview = bytes;
        _collected = false;
      });
    } on PlatformException {
      if (!mounted) return;
      _say(
        'اسمح لسنجوب باستخدام الكاميرا لتصوير الإيصال.',
        kind: MessageKind.problem,
      );
    }
  }

  static String? _imageType(Uint8List bytes) {
    if (bytes.length < 12) return null;
    if (bytes[0] == 0xFF && bytes[1] == 0xD8) return 'jpeg';
    if (bytes[0] == 0x89 &&
        bytes[1] == 0x50 &&
        bytes[2] == 0x4E &&
        bytes[3] == 0x47) {
      return 'png';
    }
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
    final navigator = Navigator.of(context);
    // Said on the page that is left standing once this one closes.
    final page = navigator.context;
    void say(String text, [MessageKind kind = MessageKind.done]) {
      if (!page.mounted) return;
      showAppMessage(
        page,
        text,
        kind: kind,
        type: AppType.work,
        above: mounted ? 64 : 0,
      );
    }

    try {
      await action();
      await widget.controller.refreshTasks();
      if (close && mounted) navigator.pop();
      say(done);
    } on ApiRequestException catch (error) {
      say(error.message, MessageKind.problem);
    } catch (_) {
      say(
        'لا يوجد اتصال. تحقق من الإنترنت ثم أعد المحاولة.',
        MessageKind.problem,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  void _leave() => Navigator.of(context).pop();

  @override
  Widget build(BuildContext context) => DesignScope(
    type: AppType.work,
    child: ColoredBox(
      color: Palette.canvas,
      child: AppSwipe(
        leavesRoute: true,
        onBack: _leave,
        child: ListenableBuilder(
          listenable: widget.controller,
          builder: (context, _) {
            final task = _task;
            final next = task == null ? null : _next(task);
            final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
            return Scaffold(
              backgroundColor: Palette.canvas,
              appBar: AppBar(
                backgroundColor: Palette.surface,
                surfaceTintColor: Palette.surface,
                automaticallyImplyLeading: false,
                centerTitle: false,
                titleSpacing: 0,
                leading: AppIconButton(
                  icon: AppIcons.arrowLeft,
                  tooltip: 'رجوع',
                  onPressed: _leave,
                ),
                title: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('تفاصيل الطلب', style: context.type.note()),
                    if (task != null)
                      Text(
                        '#${task.orderNumber}',
                        textDirection: TextDirection.ltr,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: context.type.title(),
                      ),
                  ],
                ),
              ),
              body: task == null
                  ? AppNotice(
                      icon: AppIcons.circleCheckBig,
                      title: 'لم يعد هذا الطلب معك',
                      text:
                          'تم تسليمه أو أسندته الإدارة إلى مندوب آخر. تجد الطلبات المسلّمة في «الطلبات».',
                      action: 'العودة',
                      onAction: _leave,
                    )
                  : _page(context, task),
              bottomNavigationBar: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (next != null)
                    DecoratedBox(
                      decoration: const BoxDecoration(
                        color: Palette.surface,
                        border: Border(top: BorderSide(color: Palette.line)),
                      ),
                      child: SafeArea(
                        top: false,
                        bottom: widget.dock == null,
                        child: Padding(
                          padding: const EdgeInsets.all(Gap.m),
                          child: next,
                        ),
                      ),
                    ),
                  // The keyboard needs the room.
                  if (!typing) ?widget.dock?.call(context),
                ],
              ),
            );
          },
        ),
      ),
    ),
  );

  LatLng? get _here {
    final live = widget.controller.lastPosition;
    return live == null ? _place : LatLng(live.latitude, live.longitude);
  }

  /// The map behind, and the order on a sheet pushed down to see more of it.
  Widget _page(BuildContext context, CourierTask task) {
    final parts = _parts(task);
    final padding = appListPadding(context);
    if (!CourierRouteMap.has(task)) {
      return ListView.separated(
        padding: padding,
        itemCount: parts.length,
        itemBuilder: (_, index) => parts[index],
        separatorBuilder: (_, _) => const SizedBox(height: Gap.m),
      );
    }
    return AppMapSheet(
      title: _distance(task),
      full: View.of(context).viewInsets.bottom > 0,
      map: CourierRouteMap(
        task: task,
        here: _here,
        avatarUrl: widget.controller.profile?.avatarUrl,
      ),
      children: [
        for (final part in parts)
          Padding(
            padding: EdgeInsets.fromLTRB(padding.left, 0, padding.right, Gap.m),
            child: part,
          ),
      ],
    );
  }

  /// How far the next stop is.
  String _distance(CourierTask task) {
    final here = _here;
    final next = CourierRouteMap.ahead(task).firstOrNull;
    if (here == null || next == null) return 'تفاصيل التوصيل';
    final km = roadKm(straightMeters(here, next));
    final who = next == CourierRouteMap.customerOf(task) ? 'العميل' : 'المتجر';
    return '$who على بعد ${courierKm(km)}، ${courierMinutes(km)}';
  }

  /// What the courier needs at this stage first, the rest under it.
  List<Widget> _parts(CourierTask task) {
    if (task.onTheWay || task.received) {
      return [
        _Steps(task: task),
        _CustomerPanel(task: task),
        _MoneyPanel(task: task),
        if (task.onTheWay) _delivery(task),
        _ItemsPanel(task: task),
        if (task.pickupPoints.isNotEmpty) _PickupPanel(task: task),
      ];
    }
    return [
      _Steps(task: task),
      for (final point in _waiting(task))
        _HandoverCode(
          key: ValueKey('courier-handover-${point.storeId}'),
          storeName: point.name,
          load: () => widget.controller.handoverCode(task, point.storeId),
        ),
      if (task.pickupPoints.isNotEmpty) _PickupPanel(task: task),
      _ItemsPanel(task: task),
      _CustomerPanel(task: task),
      _MoneyPanel(task: task),
    ];
  }

  static List<CourierPickupPoint> _waiting(CourierTask task) => [
    for (final point in task.pickupPoints)
      if (point.ready && !point.pickedUp) point,
  ];

  bool _readyToDeliver(CourierTask task) =>
      RegExp(r'^[0-9]{4}$').hasMatch(_code.text.trim()) &&
      _collected &&
      (!task.needsTransferConfirmation ||
          _receipt != null ||
          _reference.text.trim().isNotEmpty);

  /// The one step of this stage, always under the thumb.
  Widget? _next(CourierTask task) {
    if (task.onTheWay) {
      final reference = _reference.text.trim();
      return AppButton(
        'تأكيد التسليم',
        key: const ValueKey('courier-delivery-confirm'),
        main: true,
        color: Palette.success,
        busy: _working,
        onPressed: !_readyToDeliver(task)
            ? null
            : () => _run(
                () => widget.controller.deliver(
                  task,
                  code: _code.text.trim(),
                  transferReference:
                      task.needsTransferConfirmation && reference.isNotEmpty
                      ? reference
                      : null,
                  transferReceipt: task.needsTransferConfirmation
                      ? _receipt
                      : null,
                ),
                'الطلب ${courierOrderNumber(task.orderNumber)}: تم التسليم. أحسنت!',
                close: true,
              ),
      );
    }
    if (task.received) {
      return AppButton(
        'بدء التوصيل',
        key: const ValueKey('courier-depart'),
        main: true,
        icon: AppIcons.motorbike,
        busy: _working,
        onPressed: () => _run(
          () => widget.controller.depart(task),
          'يرى العميل موقعك الآن على الخريطة.',
        ),
      );
    }
    if (_waiting(task).isEmpty) return null;
    return AppButton.outlined(
      'أدخل الكاشير الرمز؟ تحديث',
      key: const ValueKey('courier-handover-refresh'),
      main: true,
      icon: AppIcons.refreshCw,
      onPressed: () => unawaited(widget.controller.refreshTasks()),
    );
  }

  /// The customer's code, the transfer's proof, and the courier's word.
  Widget _delivery(CourierTask task) => CourierSection(
    title: 'تسليم الطلب',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'اطلب من العميل الرمز الظاهر في تطبيقه (4 أرقام).',
          style: context.type.body(color: Palette.body),
        ),
        const SizedBox(height: Gap.s),
        TextField(
          key: const ValueKey('courier-delivery-code'),
          controller: _code,
          keyboardType: TextInputType.number,
          textAlign: TextAlign.center,
          textDirection: TextDirection.ltr,
          maxLength: 4,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          onChanged: (value) {
            // The step under the keyboard shows once the code is whole.
            if (value.length == 4) {
              FocusManager.instance.primaryFocus?.unfocus();
            }
            setState(() {});
          },
          style: AppType.work.number(),
          decoration: appField(
            context,
            label: 'رمز العميل',
            icon: AppIcons.keyRound,
          ),
        ),
        if (task.needsTransferConfirmation) ...[
          const SizedBox(height: Gap.m),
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
            AppButton.quiet(
              'أو أدخل رقم التحويل بدلًا من الصورة',
              key: const ValueKey('courier-type-reference'),
              onPressed: () => setState(() => _typeReference = true),
            )
          else ...[
            const SizedBox(height: Gap.m),
            TextField(
              key: const ValueKey('courier-transfer-reference'),
              controller: _reference,
              textDirection: TextDirection.ltr,
              style: AppType.work.body(),
              onChanged: (_) => setState(() => _collected = false),
              decoration: appField(
                context,
                label: 'الرقم المرجعي للتحويل',
                icon: AppIcons.tag,
              ),
            ),
          ],
        ],
        const SizedBox(height: Gap.s),
        CheckboxListTile(
          key: const ValueKey('courier-collected'),
          value: _collected,
          activeColor: Palette.success,
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          onChanged: (value) => setState(() => _collected = value ?? false),
          title: Text(
            task.isCash
                ? 'استلمت ${courierMoney(task.amountToCollect)} نقدًا وسلّمت الطلب'
                : task.needsTransferConfirmation
                ? 'تم تحويل المبلغ كاملًا وسلّمت الطلب'
                : 'سلّمت الطلب إلى العميل',
            style: context.type.body(strong: true),
          ),
        ),
      ],
    ),
  );
}

/// Where the order is on its way, and what to do now.
class _Steps extends StatelessWidget {
  const _Steps({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    const labels = ['التجهيز', 'الاستلام', 'التسليم'];
    final step = task.step;
    final hint = task.onTheWay
        ? 'سلّم الطلب واطلب الرمز من العميل.'
        : task.received
        ? 'الطلب معك. توجّه إلى العميل.'
        : step == 1
        ? 'الطلب جاهز. أخبر الكاشير بالرمز.'
        : 'المتجر يجهّز الطلب. يصلك تنبيه عند الانتهاء.';
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(hint, style: context.type.title()),
          const SizedBox(height: Gap.m),
          Row(
            children: [
              for (final (index, label) in labels.indexed) ...[
                if (index > 0) const SizedBox(width: Gap.s),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        height: 6,
                        decoration: BoxDecoration(
                          color: index < step
                              ? Palette.success
                              : index == step
                              ? Palette.primary
                              : Palette.line,
                          borderRadius: Corner.small,
                        ),
                      ),
                      const SizedBox(height: Gap.xs),
                      Text(
                        label,
                        style: context.type.note(
                          strong: index == step,
                          color: index < step
                              ? Palette.success
                              : index == step
                              ? Palette.ink
                              : Palette.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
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
    return CourierSection(
      title: 'العميل',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(task.customerName, style: context.type.body(strong: true)),
          Text(
            task.address.isEmpty
                ? 'العنوان غير مكتمل، اتصل بالعميل.'
                : task.address,
            style: context.type.body(color: Palette.body),
          ),
          if (task.customerPhone.isNotEmpty)
            Text(
              task.customerPhone,
              textDirection: TextDirection.ltr,
              textAlign: TextAlign.right,
              style: context.type.note(),
            ),
          const SizedBox(height: Gap.m),
          Row(
            children: [
              if (phone != null) ...[
                Expanded(
                  child: _ContactTile(
                    key: const ValueKey('courier-call'),
                    label: 'اتصال',
                    icon: const Icon(
                      AppIcons.phone,
                      size: 28,
                      color: Palette.info,
                    ),
                    onTap: () => openCourierDialer(phone),
                  ),
                ),
                const SizedBox(width: Gap.s),
                Expanded(
                  child: _ContactTile(
                    key: const ValueKey('courier-whatsapp'),
                    label: 'واتساب',
                    icon: SvgPicture.asset(
                      'assets/images/whatsapp.svg',
                      width: 28,
                      height: 28,
                    ),
                    onTap: () => courierOpenWhatsApp(
                      phone,
                      'مرحبًا، أنا كابتن سنجوب ومعي طلبك رقم ${task.orderNumber}.',
                    ),
                  ),
                ),
                const SizedBox(width: Gap.s),
              ],
              Expanded(
                child: _ContactTile(
                  key: const ValueKey('courier-maps'),
                  label: 'الاتجاهات',
                  icon: SvgPicture.asset(
                    'assets/images/google_maps.svg',
                    width: 28,
                    height: 28,
                  ),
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
  const _ContactTile({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
  });
  final Widget icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: Palette.subtle,
    borderRadius: Corner.medium,
    child: InkWell(
      borderRadius: Corner.medium,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(
          vertical: Gap.s,
          horizontal: Gap.xs,
        ),
        child: Column(
          children: [
            icon,
            const SizedBox(height: Gap.xs),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: context.type.note(color: Palette.ink, strong: true),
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
  Widget build(BuildContext context) => CourierSection(
    title: task.pickupPoints.length > 1
        ? 'المتاجر (${task.pickupPoints.length})'
        : 'المتجر',
    child: Column(
      children: [
        for (final point in task.pickupPoints)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: Gap.xs),
            child: Row(
              children: [
                StoreLogo(url: point.logoUrl, size: 40),
                const SizedBox(width: Gap.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(point.name, style: context.type.body(strong: true)),
                      if (point.address.isNotEmpty)
                        Text(point.address, style: context.type.note()),
                    ],
                  ),
                ),
                const SizedBox(width: Gap.s),
                point.pickedUp
                    ? const CourierBadge('تم الاستلام', tone: Tone.good)
                    : point.ready
                    ? const CourierBadge('جاهز', tone: Tone.next)
                    : const CourierBadge('قيد التجهيز'),
                if (!point.pickedUp)
                  AppIconButton(
                    icon: AppIcons.navigation,
                    tooltip: 'الاتجاهات إلى ${point.name}',
                    onPressed: () => openCourierDirections(
                      latitude: point.latitude,
                      longitude: point.longitude,
                      address: '${point.name}، ${point.address}',
                    ),
                  ),
              ],
            ),
          ),
      ],
    ),
  );
}

class _ItemsPanel extends StatelessWidget {
  const _ItemsPanel({required this.task});
  final CourierTask task;

  @override
  Widget build(BuildContext context) {
    final count = task.items.fold<int>(0, (sum, item) => sum + item.quantity);
    return CourierSection(
      title: 'المنتجات ($count)',
      child: Column(
        children: [
          for (final item in task.items)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: Gap.xs),
              child: Row(
                children: [
                  AppImage(
                    urlOrPath: item.imageUrl,
                    width: 48,
                    height: 48,
                    borderRadius: Corner.medium,
                    fallbackIcon: AppIcons.shoppingBag,
                  ),
                  const SizedBox(width: Gap.m),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(item.name, style: context.type.body(strong: true)),
                        if (item.options.isNotEmpty)
                          Text(
                            item.options.join('، '),
                            style: context.type.note(),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(width: Gap.s),
                  Text(
                    '×${item.quantity}',
                    textDirection: TextDirection.ltr,
                    style: context.type.title(color: Palette.primaryText),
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
  Widget build(BuildContext context) => CourierSection(
    title: 'الحساب',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CourierMoneyLine(task: task),
        const SizedBox(height: Gap.s),
        CourierRow('طريقة الدفع', courierPaymentName(task.paymentMethod)),
        CourierRow('إجمالي الطلب', courierMoney(task.total)),
        if (task.tip > 0) ...[
          const SizedBox(height: Gap.s),
          CourierTipLine(tip: task.tip),
          const SizedBox(height: Gap.xs),
          Text('ضمن الإجمالي، ولا تظهر إلا لك.', style: context.type.note()),
        ],
      ],
    ),
  );
}

/// Camera button for the transfer receipt, then its thumbnail.
class _ReceiptPhoto extends StatelessWidget {
  const _ReceiptPhoto({
    required this.preview,
    required this.onTake,
    required this.onRemove,
  });

  final Uint8List? preview;
  final VoidCallback? onTake;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final photo = preview;
    if (photo == null) {
      return AppButton.outlined(
        'صوّر إيصال التحويل',
        key: const ValueKey('courier-receipt-photo'),
        icon: AppIcons.camera,
        onPressed: onTake,
      );
    }
    return Row(
      children: [
        ClipRRect(
          borderRadius: Corner.small,
          child: Image.memory(photo, width: 56, height: 72, fit: BoxFit.cover),
        ),
        const SizedBox(width: Gap.m),
        Expanded(
          child: Text(
            'تم تصوير الإيصال، وسيصل إلى الإدارة.',
            style: context.type.body(color: Palette.success, strong: true),
          ),
        ),
        AppIconButton(
          tooltip: 'إعادة التصوير',
          onPressed: onTake,
          icon: AppIcons.refreshCw,
        ),
        AppIconButton(
          tooltip: 'حذف الصورة',
          onPressed: onRemove,
          icon: AppIcons.x,
        ),
      ],
    );
  }
}

/// The code the courier reads to the store's cashier, who types it to
/// record the pickup.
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
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(Gap.l),
    decoration: const BoxDecoration(
      color: Palette.primarySoft,
      borderRadius: Corner.large,
    ),
    child: FutureBuilder<String>(
      future: _code,
      builder: (context, snapshot) {
        final code = snapshot.data ?? '';
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'أعطِ هذا الرمز لكاشير ${widget.storeName}',
              textAlign: TextAlign.center,
              style: context.type.body(strong: true),
            ),
            const SizedBox(height: Gap.m),
            if (snapshot.connectionState != ConnectionState.done)
              const AppLoading()
            else if (code.length == 4)
              Semantics(
                label: code.split('').join(' '),
                excludeSemantics: true,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  textDirection: TextDirection.ltr,
                  children: [
                    for (final digit in code.split(''))
                      Container(
                        width: 52,
                        height: 60,
                        margin: const EdgeInsets.symmetric(horizontal: Gap.xs),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: Palette.surface,
                          borderRadius: Corner.medium,
                          border: Border.all(color: Palette.primary),
                        ),
                        child: Text(digit, style: context.type.number()),
                      ),
                  ],
                ),
              )
            else
              AppButton.quiet(
                'تعذّر تحميل الرمز. إعادة المحاولة',
                onPressed: () => setState(() => _code = widget.load()),
              ),
            const SizedBox(height: Gap.m),
            Text(
              'ينتقل الطلب إليك تلقائيًا بعد أن يُدخله الكاشير.',
              textAlign: TextAlign.center,
              style: context.type.note(color: Palette.body),
            ),
          ],
        );
      },
    ),
  );
}
