import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../core/constants/colors.dart';
import '../../core/services/api_service.dart';
import '../../core/services/courier_contact.dart';
import '../../core/services/courier_service.dart';
import '../../providers/auth_provider.dart';
import '../../providers/courier_controller.dart';

/// The app for a Sangoub courier: the orders they carry, the switch that
/// makes them available for nearby requests, and the request itself.
class CourierHomeScreen extends StatefulWidget {
  const CourierHomeScreen({super.key, this.controller});

  /// Tests pass a controller with a fake server.
  final CourierController? controller;

  @override
  State<CourierHomeScreen> createState() => _CourierHomeScreenState();
}

class _CourierHomeScreenState extends State<CourierHomeScreen>
    with WidgetsBindingObserver {
  late final CourierController _controller;
  AudioPlayer? _ring;
  bool _requestOpen = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _controller = widget.controller ?? CourierController();
    _controller.onNewRequest = _showRequest;
    _controller.start();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_controller.refreshTasks());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_ring?.dispose());
    if (widget.controller == null) _controller.dispose();
    super.dispose();
  }

  Future<void> _startRinging() async {
    try {
      final player = _ring ??= AudioPlayer();
      await player.setReleaseMode(ReleaseMode.loop);
      await player.play(AssetSource('sounds/sangoub_chime.wav'));
    } catch (_) {
      // Vibration below still tells the courier.
    }
    unawaited(HapticFeedback.heavyImpact());
  }

  Future<void> _stopRinging() async {
    try {
      await _ring?.stop();
    } catch (_) {}
  }

  Future<void> _showRequest(CourierDispatchRequest request) async {
    if (!mounted || _requestOpen) return;
    _requestOpen = true;
    unawaited(_startRinging());
    final accept = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => _NearbyRequestDialog(request: request),
    );
    await _stopRinging();
    _requestOpen = false;
    if (!mounted || accept == null) return;
    final assigned = await _controller.respond(request, accept);
    if (!mounted) return;
    if (accept) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            assigned
                ? 'الطلب أصبح معك. توجّه إلى ${request.storeName}.'
                : _controller.error ?? 'لم يعد الطلب متاحًا.',
          ),
        ),
      );
    }
    // Another request may have arrived while this one was open.
    final next = _controller.requests
        .where((item) => item.id != request.id)
        .firstOrNull;
    if (next != null) unawaited(_showRequest(next));
  }

  Future<void> _signOut() async {
    await _controller.stop();
    if (!mounted) return;
    await context.read<AuthProvider>().signOut();
  }

  @override
  Widget build(BuildContext context) {
    final name = context.watch<AuthProvider>().currentUser?.name ?? '';
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          backgroundColor: AppColors.navy,
          foregroundColor: Colors.white,
          // The app theme draws navy titles and icons for white bars.
          iconTheme: const IconThemeData(color: Colors.white),
          actionsIconTheme: const IconThemeData(color: Colors.white),
          titleTextStyle: GoogleFonts.cairo(
            fontWeight: FontWeight.w800,
            fontSize: 17,
            color: Colors.white,
          ),
          title: Text(name.isEmpty ? 'مندوب سنجوب' : 'الكابتن $name'),
          actions: [
            IconButton(
              key: const ValueKey('courier-sign-out'),
              tooltip: 'تسجيل الخروج',
              icon: const Icon(Icons.logout_rounded),
              onPressed: _signOut,
            ),
          ],
        ),
        body: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) => RefreshIndicator(
            onRefresh: _controller.refreshTasks,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
              children: [
                _AvailabilityCard(controller: _controller),
                const SizedBox(height: 16),
                Text(
                  'مهامي',
                  style: GoogleFonts.cairo(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: AppColors.textPrimary,
                  ),
                ),
                const SizedBox(height: 8),
                if (_controller.loadingTasks)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (_controller.tasksError != null &&
                    _controller.tasks.isEmpty)
                  _Notice(
                    text: _controller.tasksError!,
                    action: 'إعادة المحاولة',
                    onAction: _controller.refreshTasks,
                  )
                else if (_controller.tasks.isEmpty)
                  _Notice(
                    text: _controller.available
                        ? 'لا توجد طلبات معك الآن. عندما يطلبك متجر قريب يرنّ الهاتف، وتظهر هنا الطلبات التي تقبلها.'
                        : 'لا توجد طلبات معك الآن. فعّل "متاح" لتصلك الطلبات القريبة.',
                  )
                else
                  for (final task in _controller.tasks)
                    _TaskCard(
                      key: ValueKey('courier-task-${task.id}'),
                      task: task,
                      controller: _controller,
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AvailabilityCard extends StatelessWidget {
  const _AvailabilityCard({required this.controller});
  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final busy = controller.hasActiveTask;
    final on = controller.available;
    final String status;
    if (busy) {
      status = 'معك طلب الآن. تصلك الطلبات القريبة بعد تسليمه.';
    } else if (!controller.nearbyEnabled) {
      status = 'الطلبات القريبة متوقفة من الإدارة حاليًا.';
    } else if (on) {
      status =
          'تصلك الطلبات القريبة حتى لو أقفلت الشاشة. موقعك يتحدّث كل نصف دقيقة.';
    } else {
      status = 'فعّل "متاح" لتصلك الطلبات القريبة منك.';
    }
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: on ? const Color(0xFFECFDF5) : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: on ? const Color(0xFF10B981) : const Color(0xFFE2E8F0),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  on ? 'أنت متاح' : 'غير متاح',
                  style: GoogleFonts.cairo(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: on ? const Color(0xFF047857) : AppColors.textPrimary,
                  ),
                ),
              ),
              if (controller.switching)
                const SizedBox.square(
                  dimension: 24,
                  child: CircularProgressIndicator(strokeWidth: 2.5),
                )
              else
                Switch(
                  key: const ValueKey('courier-available'),
                  value: on,
                  activeThumbColor: const Color(0xFF10B981),
                  onChanged: busy || !controller.nearbyEnabled
                      ? null
                      : controller.setAvailable,
                ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            status,
            style: GoogleFonts.cairo(fontSize: 13, color: const Color(0xFF475569)),
          ),
          if (on && controller.lastShared != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'آخر إرسال لموقعك: ${TimeOfDay.fromDateTime(controller.lastShared!).format(context)}',
                key: const ValueKey('courier-last-shared'),
                style: GoogleFonts.cairo(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: const Color(0xFF047857),
                ),
              ),
            ),
          if (controller.error != null) ...[
            const SizedBox(height: 8),
            Text(
              controller.error!,
              style: GoogleFonts.cairo(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: const Color(0xFFB91C1C),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _NearbyRequestDialog extends StatefulWidget {
  const _NearbyRequestDialog({required this.request});
  final CourierDispatchRequest request;

  @override
  State<_NearbyRequestDialog> createState() => _NearbyRequestDialogState();
}

class _NearbyRequestDialogState extends State<_NearbyRequestDialog> {
  late Timer _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      if (_secondsLeft <= 0) {
        Navigator.of(context).pop();
      } else {
        setState(() {});
      }
    });
  }

  int get _secondsLeft =>
      widget.request.expiresAt.difference(DateTime.now()).inSeconds;

  @override
  void dispose() {
    _tick.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final left = _secondsLeft.clamp(0, 60);
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Dialog(
        insetPadding: const EdgeInsets.all(20),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'طلب توصيل قريب منك',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(
                  fontSize: 20,
                  fontWeight: FontWeight.w900,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '${widget.request.storeName} يطلبك لتوصيل الطلب #${widget.request.orderNumber}',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(fontSize: 15, color: const Color(0xFF334155)),
              ),
              const SizedBox(height: 16),
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: LinearProgressIndicator(
                  value: left / 60,
                  minHeight: 8,
                  color: AppColors.primary,
                  backgroundColor: const Color(0xFFFFE4D5),
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'باقي $left ثانية',
                textAlign: TextAlign.center,
                style: GoogleFonts.cairo(fontSize: 13, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 16),
              FilledButton(
                key: const ValueKey('courier-request-accept'),
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF059669),
                  minimumSize: const Size.fromHeight(54),
                ),
                onPressed: () => Navigator.of(context).pop(true),
                child: Text(
                  'قبول الطلب',
                  style: GoogleFonts.cairo(fontSize: 17, fontWeight: FontWeight.w800),
                ),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                key: const ValueKey('courier-request-decline'),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                ),
                onPressed: () => Navigator.of(context).pop(false),
                child: Text('رفض', style: GoogleFonts.cairo(fontWeight: FontWeight.w700)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _TaskCard extends StatefulWidget {
  const _TaskCard({super.key, required this.task, required this.controller});
  final CourierTask task;
  final CourierController controller;

  @override
  State<_TaskCard> createState() => _TaskCardState();
}

class _TaskCardState extends State<_TaskCard> {
  bool _working = false;

  Future<void> _run(Future<void> Function() action, String done) async {
    if (_working) return;
    setState(() => _working = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await action();
      messenger.showSnackBar(SnackBar(content: Text(done)));
      await widget.controller.refreshTasks();
    } on ApiRequestException catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(error.message)));
    } catch (_) {
      messenger.showSnackBar(
        const SnackBar(content: Text('تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.')),
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _deliver() async {
    final result = await showModalBottomSheet<_DeliveryInput>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _DeliverySheet(task: widget.task),
    );
    if (result == null || !mounted) return;
    await _run(
      () => widget.controller.deliver(
        widget.task,
        code: result.code,
        transferReference: result.transferReference,
      ),
      'تم تسليم الطلب #${widget.task.orderNumber}.',
    );
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.task;
    final phone = courierInternationalNumber(task.customerPhone);
    final pending = task.pickupPoints.where((point) => !point.pickedUp).toList();
    final String step;
    if (task.onTheWay) {
      step = 'في الطريق للعميل: سلّمه وأدخل رمز الاستلام.';
    } else if (task.received) {
      step = 'استلمت الطلب. ابدأ التوصيل للعميل.';
    } else if (pending.any((point) => point.ready)) {
      step = 'الطلب جاهز في المتجر. طابق الأصناف ثم أكّد الاستلام.';
    } else {
      step = 'المتجر يجهّز الطلب. سيظهر زر الاستلام عندما يجهز.';
    }
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'طلب #${task.orderNumber}',
                    style: GoogleFonts.cairo(fontSize: 17, fontWeight: FontWeight.w800),
                  ),
                ),
                if (task.amountToCollect > 0)
                  Text(
                    'حصّل ${task.amountToCollect.toStringAsFixed(0)} ج.م',
                    style: GoogleFonts.cairo(
                      fontWeight: FontWeight.w800,
                      color: const Color(0xFFB45309),
                    ),
                  ),
              ],
            ),
            Text(step, style: GoogleFonts.cairo(fontSize: 13, color: const Color(0xFF475569))),
            const Divider(height: 20),
            for (final point in task.pickupPoints)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text(
                  '${point.pickedUp ? 'تم الاستلام من' : 'الاستلام من'} ${point.name}'
                  '${point.address.isEmpty ? '' : ' - ${point.address}'}',
                  style: GoogleFonts.cairo(fontSize: 14, fontWeight: FontWeight.w700),
                ),
              ),
            Text(
              'العميل: ${task.customerName}${task.address.isEmpty ? '' : ' - ${task.address}'}',
              style: GoogleFonts.cairo(fontSize: 14),
            ),
            const SizedBox(height: 6),
            for (final item in task.items)
              Text(
                '${item.quantity}× ${item.name}',
                style: GoogleFonts.cairo(fontSize: 13, color: const Color(0xFF334155)),
              ),
            const SizedBox(height: 12),
            if (_working)
              const Center(child: CircularProgressIndicator())
            else
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (phone != null)
                    OutlinedButton.icon(
                      icon: const Icon(Icons.call_rounded),
                      label: const Text('اتصل بالعميل'),
                      onPressed: () => openCourierDialer(phone),
                    ),
                  if (!task.onTheWay && !task.received)
                    for (final point in pending.where((point) => point.ready))
                      FilledButton(
                        key: ValueKey('courier-pickup-${point.storeId}'),
                        onPressed: () => _run(
                          () => widget.controller.pickUp(task, point.storeId),
                          'تم تأكيد الاستلام من ${point.name}.',
                        ),
                        child: Text('استلمت من ${point.name}'),
                      ),
                  if (!task.onTheWay && task.received)
                    FilledButton(
                      key: const ValueKey('courier-depart'),
                      onPressed: () => _run(
                        () => widget.controller.depart(task),
                        'بدأ التوصيل. العميل يتابعك الآن.',
                      ),
                      child: const Text('ابدأ التوصيل للعميل'),
                    ),
                  if (task.onTheWay)
                    FilledButton(
                      key: const ValueKey('courier-deliver'),
                      style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF059669),
                      ),
                      onPressed: _deliver,
                      child: const Text('تم التسليم'),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _DeliveryInput {
  const _DeliveryInput(this.code, this.transferReference);
  final String code;
  final String? transferReference;
}

class _DeliverySheet extends StatefulWidget {
  const _DeliverySheet({required this.task});
  final CourierTask task;

  @override
  State<_DeliverySheet> createState() => _DeliverySheetState();
}

class _DeliverySheetState extends State<_DeliverySheet> {
  final _code = TextEditingController();
  final _reference = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _code.dispose();
    _reference.dispose();
    super.dispose();
  }

  void _submit() {
    final code = _code.text.trim();
    if (!RegExp(r'^[0-9]{4}$').hasMatch(code)) {
      setState(() => _error = 'اكتب رمز الاستلام المكوّن من 4 أرقام من العميل.');
      return;
    }
    final reference = _reference.text.trim();
    if (widget.task.needsTransferConfirmation && reference.isEmpty) {
      setState(() => _error = 'اكتب الرقم المرجعي للتحويل.');
      return;
    }
    Navigator.of(context).pop(
      _DeliveryInput(
        code,
        widget.task.needsTransferConfirmation ? reference : null,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.task;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          20,
          20,
          20,
          20 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'تسليم الطلب #${task.orderNumber}',
              style: GoogleFonts.cairo(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            if (task.amountToCollect > 0)
              Text(
                'حصّل من العميل ${task.amountToCollect.toStringAsFixed(2)} ج.م نقدًا.',
                style: GoogleFonts.cairo(
                  fontWeight: FontWeight.w700,
                  color: const Color(0xFFB45309),
                ),
              ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('courier-delivery-code'),
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 4,
              decoration: const InputDecoration(
                labelText: 'رمز الاستلام من العميل',
                border: OutlineInputBorder(),
              ),
            ),
            if (task.needsTransferConfirmation)
              TextField(
                controller: _reference,
                decoration: const InputDecoration(
                  labelText: 'الرقم المرجعي للتحويل',
                  border: OutlineInputBorder(),
                ),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _error!,
                  style: GoogleFonts.cairo(color: const Color(0xFFB91C1C)),
                ),
              ),
            const SizedBox(height: 12),
            FilledButton(
              key: const ValueKey('courier-delivery-confirm'),
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
              onPressed: _submit,
              child: const Text('تأكيد التسليم'),
            ),
          ],
        ),
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.text, this.action, this.onAction});
  final String text;
  final String? action;
  final Future<void> Function()? onAction;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(20),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: const Color(0xFFE2E8F0)),
    ),
    child: Column(
      children: [
        Text(
          text,
          textAlign: TextAlign.center,
          style: GoogleFonts.cairo(fontSize: 14, color: const Color(0xFF475569)),
        ),
        if (action != null && onAction != null) ...[
          const SizedBox(height: 8),
          TextButton(onPressed: onAction, child: Text(action!)),
        ],
      ],
    ),
  );
}
