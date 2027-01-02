import 'package:flutter/material.dart';

import '../../core/services/api_service.dart';
import '../../core/services/volt_service.dart';
import '../../design/design.dart';
import '../../models/volt_request.dart';
import '../../providers/courier_controller.dart';
import 'courier_ui.dart';

/// A Volt trip: from where to where, and the courier's next step.
class CourierVoltCard extends StatefulWidget {
  const CourierVoltCard({
    super.key,
    required this.trip,
    required this.controller,
  });

  final VoltRequest trip;
  final CourierController controller;

  @override
  State<CourierVoltCard> createState() => _CourierVoltCardState();
}

class _CourierVoltCardState extends State<CourierVoltCard> {
  final _amount = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  Future<void> _act(Future<void> Function(VoltService volt) action) async {
    final volt = widget.controller.volt;
    if (volt == null || _busy) return;
    setState(() => _busy = true);
    // The card may be gone when the answer comes.
    final page = Navigator.of(context).context;
    void problem(String text) {
      if (page.mounted) {
        showAppMessage(
          page,
          text,
          kind: MessageKind.problem,
          type: AppType.work,
        );
      }
    }

    try {
      await action(volt);
      await widget.controller.refreshVolt();
    } on ApiRequestException catch (error) {
      problem(error.message);
    } catch (_) {
      problem('لا يوجد اتصال. تحقق من الإنترنت ثم أعد المحاولة.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _point(String label, VoltPoint point) => Row(
    children: [
      const Icon(AppIcons.mapPin, size: 20, color: Palette.muted),
      const SizedBox(width: Gap.s),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: context.type.note()),
            Text(point.address, style: context.type.body(strong: true)),
          ],
        ),
      ),
      if (point.hasCoordinates)
        AppIconButton(
          icon: AppIcons.navigation,
          tooltip: 'عرض على الخريطة',
          onPressed: () => openCourierDirections(
            latitude: point.latitude,
            longitude: point.longitude,
          ),
        ),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final trip = widget.trip;
    final amount = double.tryParse(_amount.text.trim());
    return CourierSection(
      title: trip.stageLabel,
      trailing: trip.amount == null
          ? null
          : Text(
              courierMoney(trip.amount!),
              style: context.type.title(color: Palette.success),
            ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _point('الاستلام', trip.pickup),
          const SizedBox(height: Gap.s),
          _point('التسليم', trip.destination),
          if (trip.description.isNotEmpty) ...[
            const SizedBox(height: Gap.s),
            AppNote(trip.description),
          ],
          const SizedBox(height: Gap.m),
          ..._step(trip, amount),
        ],
      ),
    );
  }

  List<Widget> _step(VoltRequest trip, double? amount) => switch (trip.state) {
    'requested' => [
      TextField(
        controller: _amount,
        enabled: !_busy,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        style: context.type.body(),
        onChanged: (_) => setState(() {}),
        decoration: appField(
          context,
          label: 'سعرك بالجنيه',
          icon: AppIcons.banknote,
        ),
      ),
      const SizedBox(height: Gap.s),
      AppButtonRow(
        firstShare: 1.5,
        first: AppButton(
          'إرسال السعر',
          busy: _busy,
          onPressed: amount == null || amount <= 0 || amount > 10000
              ? null
              : () => _act((volt) => volt.quote(trip.id, amount)),
        ),
        second: AppButton.outlined(
          'اعتذار',
          onPressed: _busy ? null : () => _act((volt) => volt.decline(trip.id)),
        ),
      ),
    ],
    'ready' => [
      AppButton(
        'تم الاستلام',
        busy: _busy,
        onPressed: () => _act((volt) => volt.pickedUp(trip.id)),
      ),
    ],
    'with_courier' => [
      AppButton(
        'تم التسليم',
        color: Palette.success,
        busy: _busy,
        onPressed: () => _act((volt) => volt.delivered(trip.id)),
      ),
    ],
    _ => [Text('بانتظار رد العميل.', style: context.type.note())],
  };
}
