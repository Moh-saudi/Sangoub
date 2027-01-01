import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/cashier_alerts.dart';
import '../../core/services/cashier_service.dart';
import '../../widgets/courier_photo.dart';
import 'cashier_courier_tracker.dart';
import '../../providers/auth_provider.dart';
import '../../providers/cashier_controller.dart';
import '../../providers/courier_picker_controller.dart';
import '../merchant/merchant_account_screen.dart';
import 'cashier_account_screen.dart';
import 'cashier_work_screen.dart';
import 'courier_picker_screen.dart';

const _ink = Color(0xFF111827);
const _muted = Color(0xFF6B7280);
const _orange = Color(0xFFFF5900);
const _line = Color(0xFFE5E7EB);

TextStyle _text(
  double size, {
  Color color = _ink,
  FontWeight weight = FontWeight.w700,
}) => GoogleFonts.cairo(
  fontSize: size,
  color: color,
  fontWeight: weight,
  height: 1.45,
);

/// The store's orders for a cashier: new ones ring, then each moves from
/// "new" to "preparing" to "ready" until a courier takes it.
class CashierHomeScreen extends StatefulWidget {
  const CashierHomeScreen({
    super.key,
    required this.profile,
    this.controller,
    this.ring,
    this.alerts = const CashierAlerts(),
  });

  final CashierProfile profile;

  /// Tests pass their own controller and ring.
  final CashierController? controller;
  final Future<void> Function()? ring;

  /// Whether a new order rings and vibrates.
  final CashierAlerts alerts;

  @override
  State<CashierHomeScreen> createState() => _CashierHomeScreenState();
}

class _CashierHomeScreenState extends State<CashierHomeScreen>
    with WidgetsBindingObserver {
  late final CashierController _controller;
  AudioPlayer? _player;

  static const _tabs = [
    (CashierStage.received, 'جديدة'),
    (CashierStage.preparing, 'قيد التحضير'),
    (CashierStage.ready, 'جاهزة'),
    (CashierStage.withCourier, 'مع المندوب'),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _controller =
        widget.controller ?? CashierController(storeId: widget.profile.storeId);
    _controller.onNewOrder = (_) => unawaited(_ring());
    _controller.start();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _controller.start();
    } else if (state == AppLifecycleState.paused) {
      _controller.stop();
    }
  }

  Future<void> _ring() async {
    final alerts = await widget.alerts.load().catchError(
      (_) => (sound: true, vibrate: true),
    );
    if (alerts.vibrate) unawaited(widget.alerts.vibrate());
    if (!alerts.sound) return;
    try {
      if (widget.ring != null) {
        await widget.ring!();
        return;
      }
      final player = _player ??= AudioPlayer();
      await player.play(AssetSource('sounds/sangoub_courier_call.wav'));
    } catch (_) {
      // A phone that cannot play the sound still shows the order.
    }
  }

  Future<void> _advance(CashierOrder order, CashierStage next) async {
    final problem = await _controller.advance(order, next);
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        backgroundColor: problem == null ? const Color(0xFF047857) : null,
        content: Text(
          problem ??
              (next == CashierStage.ready
                  ? 'الطلب #${order.orderNumber} جاهز، وبلّغنا المناديب.'
                  : 'بدأ تحضير الطلب #${order.orderNumber}.'),
          style: _text(13, color: Colors.white),
        ),
      ),
    );
  }

  Future<void> _pickCourier(CashierOrder order) async {
    await Navigator.of(context).push(
      MaterialPageRoute<bool>(
        builder: (_) => CourierPickerScreen(
          order: order,
          controller: CourierPickerController(
            orderId: order.id,
            storeId: _controller.storeId,
            service: _controller.service,
          ),
        ),
      ),
    );
    if (mounted) unawaited(_controller.refresh());
  }

  Future<void> _handOver(CashierOrder order) async {
    final code = await showDialog<String>(
      context: context,
      builder: (_) => HandoverCodeDialog(order: order),
    );
    if (code == null || !mounted) return;
    final problem = await _controller.handOver(order, code);
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        backgroundColor: problem == null ? const Color(0xFF047857) : null,
        content: Text(
          problem ?? 'اتسلّم الطلب #${order.orderNumber} للمندوب.',
          style: _text(13, color: Colors.white),
        ),
      ),
    );
  }

  Future<void> _openDashboard() async {
    try {
      await launchUrl(
        MerchantAccountScreen.dashboardUrl,
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {}
  }

  Future<void> _openWork() async {
    final service = _controller.service;
    final storeId = widget.profile.storeId;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CashierWorkScreen(
          storeName: widget.profile.storeName,
          load: (from, to) => service.workReport(storeId, from: from, to: to),
        ),
      ),
    );
  }

  Future<void> _openAccount() async {
    final auth = context.read<AuthProvider>();
    final user = auth.currentUser;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CashierAccountScreen(
          userId: auth.authenticatedUserId ?? user?.id ?? '',
          name: user?.name ?? '',
          email: user?.email ?? '',
          phone: user?.phone ?? '',
          avatarUrl: user?.avatarUrl,
          storeName: widget.profile.storeName,
          onSignOut: _signOut,
          onOpenDashboard: _openDashboard,
          onSaveProfile: auth.saveOwnDetails,
          alerts: widget.alerts,
        ),
      ),
    );
  }

  Future<void> _signOut() async {
    _controller.stop();
    await context.read<AuthProvider>().signOut();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (widget.controller == null) _controller.dispose();
    _player?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: _tabs.length,
      child: Scaffold(
        backgroundColor: const Color(0xFFF6F7F9),
        appBar: AppBar(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.white,
          titleSpacing: 16,
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                widget.profile.storeName,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: _text(17, weight: FontWeight.w800),
              ),
              Text('الكاشير', style: _text(12, color: _muted)),
            ],
          ),
          actions: [
            IconButton(
              tooltip: 'تحديث',
              onPressed: _controller.refresh,
              icon: const Icon(Icons.refresh_rounded),
            ),
            IconButton(
              key: const ValueKey('cashier-work'),
              tooltip: 'شغلي',
              onPressed: _openWork,
              icon: const Icon(Icons.assignment_turned_in_rounded),
            ),
            IconButton(
              key: const ValueKey('cashier-account'),
              tooltip: 'حسابي',
              onPressed: _openAccount,
              icon: const Icon(Icons.account_circle_rounded),
            ),
          ],
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(48),
            child: ListenableBuilder(
              listenable: _controller,
              builder: (context, _) => TabBar(
                isScrollable: true,
                tabAlignment: TabAlignment.start,
                labelColor: _orange,
                unselectedLabelColor: _muted,
                indicatorColor: _orange,
                labelStyle: _text(14, weight: FontWeight.w800),
                unselectedLabelStyle: _text(14, weight: FontWeight.w700),
                tabs: [
                  for (final (stage, label) in _tabs)
                    Tab(
                      text: _controller.loaded
                          ? '$label (${_controller.ordersIn(stage).length})'
                          : label,
                    ),
                ],
              ),
            ),
          ),
        ),
        body: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) {
            if (!_controller.loaded) {
              if (_controller.error != null) {
                return _Message(
                  icon: Icons.wifi_off_rounded,
                  text: _controller.error!,
                  action: ('إعادة المحاولة', _controller.refresh),
                );
              }
              return const Center(child: CircularProgressIndicator());
            }
            return TabBarView(
              children: [
                for (final (stage, _) in _tabs)
                  _OrderList(
                    orders: _controller.ordersIn(stage),
                    stage: stage,
                    busy: _controller.isBusy,
                    onAdvance: _advance,
                    onHandOver: _handOver,
                    onPickCourier: _pickCourier,
                    onLocateCourier: (order) =>
                        _controller.service.courierPosition(order.id),
                    onRefresh: _controller.refresh,
                    error: _controller.error,
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _OrderList extends StatelessWidget {
  const _OrderList({
    required this.orders,
    required this.stage,
    required this.busy,
    required this.onAdvance,
    required this.onHandOver,
    required this.onPickCourier,
    required this.onRefresh,
    this.onLocateCourier,
    this.error,
  });

  final List<CashierOrder> orders;
  final CashierStage stage;
  final bool Function(String orderId) busy;
  final Future<void> Function(CashierOrder, CashierStage) onAdvance;
  final Future<void> Function(CashierOrder) onHandOver;
  final Future<void> Function(CashierOrder) onPickCourier;
  final Future<CourierOnTheWay?> Function(CashierOrder)? onLocateCourier;
  final Future<void> Function() onRefresh;
  final String? error;

  static const _empty = {
    CashierStage.received:
        'مفيش طلبات جديدة دلوقتي. أول ما يوصل طلب هتسمع تنبيه.',
    CashierStage.preparing: 'مفيش طلبات قيد التحضير.',
    CashierStage.ready: 'مفيش طلبات مستنية مندوب.',
    CashierStage.withCourier: 'مفيش طلبات مع المناديب دلوقتي.',
  };

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 32),
        children: [
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Text(
                'آخر تحديث فشل: $error',
                style: _text(12, color: const Color(0xFFBE123C)),
              ),
            ),
          if (orders.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 80),
              child: _Message(
                icon: Icons.receipt_long_rounded,
                text: _empty[stage]!,
              ),
            ),
          for (final order in orders)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: CashierOrderCard(
                order: order,
                busy: busy(order.id),
                onAdvance: (next) => onAdvance(order, next),
                onHandOver: () => onHandOver(order),
                onPickCourier: () => onPickCourier(order),
                locateCourier: onLocateCourier == null
                    ? null
                    : () => onLocateCourier!(order),
              ),
            ),
        ],
      ),
    );
  }
}

/// One order as the cashier handles it: what to prepare, and the next step.
class CashierOrderCard extends StatelessWidget {
  const CashierOrderCard({
    super.key,
    required this.order,
    required this.onAdvance,
    this.onHandOver,
    this.onPickCourier,
    this.locateCourier,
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

  /// Tests fix the clock.
  final DateTime? now;

  String _age() {
    final minutes = (now ?? DateTime.now())
        .difference(order.createdAt)
        .inMinutes;
    if (minutes < 1) return 'دلوقتي';
    if (minutes < 60) return 'من $minutes دقيقة';
    return 'من ${minutes ~/ 60} ساعة';
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: order.stage == CashierStage.received ? _orange : _line,
          width: order.stage == CashierStage.received ? 1.5 : 1,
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
                  style: _text(20, weight: FontWeight.w900),
                ),
              ),
              const SizedBox(width: 8),
              Text(_age(), style: _text(12, color: _muted)),
            ],
          ),
          Text(
            '${order.items.length} صنف · ${order.pieces} قطعة',
            style: _text(12, color: _muted),
          ),
          const Divider(height: 18, color: _line),
          for (final item in order.items)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    constraints: const BoxConstraints(minWidth: 38),
                    height: 34,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      border: Border.all(color: _ink, width: 2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${item.quantity}×',
                      textDirection: TextDirection.ltr,
                      style: _text(16, weight: FontWeight.w900),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          item.name,
                          style: _text(15, weight: FontWeight.w800),
                        ),
                        for (final option in item.options)
                          Text(
                            '- $option',
                            style: _text(13, color: const Color(0xFF374151)),
                          ),
                        if (item.notes.isNotEmpty)
                          Text(
                            'ملاحظة: ${item.notes}',
                            style: _text(
                              13,
                              color: const Color(0xFFB45309),
                              weight: FontWeight.w800,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          if (order.notes.isNotEmpty)
            Container(
              margin: const EdgeInsets.only(top: 4, bottom: 4),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFFCD34D)),
              ),
              child: Text(
                'ملاحظات الطلب: ${order.notes}',
                style: _text(13, weight: FontWeight.w800),
              ),
            ),
          if (order.issueOpen)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'فيه مشكلة مفتوحة على الطلب ده. راجعها من لوحة المتجر.',
                style: _text(12, color: const Color(0xFFBE123C)),
              ),
            ),
          const SizedBox(height: 10),
          _footer(),
        ],
      ),
    );
  }

  Widget _footer() {
    switch (order.stage) {
      case CashierStage.received:
        if (!order.paymentReady) {
          return _Note('مستني تأكيد الدفع الإلكتروني قبل التحضير.');
        }
        return _ActionButton(
          label: 'قبول وبدء التحضير',
          busy: busy,
          onPressed: () => onAdvance(CashierStage.preparing),
        );
      case CashierStage.preparing:
        return _ActionButton(
          label: 'الطلب جاهز للتسليم',
          busy: busy,
          color: const Color(0xFF047857),
          onPressed: () => onAdvance(CashierStage.ready),
        );
      case CashierStage.ready:
        if (order.courierName.isEmpty) {
          if (onPickCourier == null || !order.paymentReady) {
            return _Note('جاهز، ومستني مندوب يقبل الطلب.');
          }
          return _ActionButton(
            label: 'اختيار مندوب',
            busy: busy,
            color: _orange,
            onPressed: onPickCourier!,
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _CourierLine(order: order, text: 'المندوب جاي يستلم'),
            if (locateCourier != null) ...[
              const SizedBox(height: 8),
              CashierCourierTracker(
                key: ValueKey('cashier-tracker-${order.id}'),
                locate: locateCourier!,
              ),
            ],
            if (onHandOver != null) ...[
              const SizedBox(height: 8),
              _ActionButton(
                label: 'تسليم للمندوب بالكود',
                busy: busy,
                color: _ink,
                onPressed: onHandOver!,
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

class _ActionButton extends StatelessWidget {
  const _ActionButton({
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.color = _orange,
  });

  final String label;
  final VoidCallback onPressed;
  final bool busy;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 54,
      child: FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: color,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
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
                style: _text(16, color: Colors.white, weight: FontWeight.w800),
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
      color: const Color(0xFFF3F4F6),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Text(text, style: _text(13, color: _muted)),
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
        CourierPhoto(url: order.courierAvatarUrl, size: 40),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            order.courierName.isEmpty ? text : '$text: ${order.courierName}',
            style: _text(14, weight: FontWeight.w800),
          ),
        ),
        if (order.courierPhone.isNotEmpty)
          IconButton.filledTonal(
            tooltip: 'اتصال بالمندوب',
            onPressed: () =>
                launchUrl(Uri(scheme: 'tel', path: order.courierPhone)),
            icon: const Icon(Icons.call_rounded),
          ),
      ],
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.text, this.action});
  final IconData icon;
  final String text;
  final (String, Future<void> Function())? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 44, color: const Color(0xFF9CA3AF)),
          const SizedBox(height: 10),
          Text(
            text,
            textAlign: TextAlign.center,
            style: _text(14, color: _muted),
          ),
          if (action != null) ...[
            const SizedBox(height: 14),
            OutlinedButton(
              onPressed: action!.$2,
              child: Text(action!.$1, style: _text(14)),
            ),
          ],
        ],
      ),
    );
  }
}

/// Asks the cashier for the 4-digit code shown in the courier's app.
class HandoverCodeDialog extends StatefulWidget {
  const HandoverCodeDialog({super.key, required this.order});
  final CashierOrder order;

  @override
  State<HandoverCodeDialog> createState() => _HandoverCodeDialogState();
}

class _HandoverCodeDialogState extends State<HandoverCodeDialog> {
  final _code = TextEditingController();

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ready = RegExp(r'^[0-9]{4}$').hasMatch(_code.text);
    return AlertDialog(
      title: Text('كود التسليم', style: _text(18, weight: FontWeight.w800)),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'اطلب من ${widget.order.courierName.isEmpty ? 'المندوب' : widget.order.courierName} الكود اللي ظاهر في تطبيقه للطلب #${widget.order.orderNumber}.',
            style: _text(13, color: _muted),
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
            style: _text(30, weight: FontWeight.w900),
            decoration: const InputDecoration(
              counterText: '',
              hintText: '----',
            ),
            onChanged: (_) => setState(() {}),
            onSubmitted: (_) {
              if (ready) Navigator.of(context).pop(_code.text);
            },
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text('إلغاء', style: _text(14)),
        ),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: _orange),
          onPressed: ready ? () => Navigator.of(context).pop(_code.text) : null,
          child: Text('تأكيد التسليم', style: _text(14, color: Colors.white)),
        ),
      ],
    );
  }
}
