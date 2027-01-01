import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/services/courier_service.dart';
import '../../design/design.dart';
import 'courier_ui.dart';

/// A nearby store asks: what the trip pays, how long is left to answer, and
/// the two answers beside each other.
class CourierOfferDialog extends StatefulWidget {
  const CourierOfferDialog({super.key, required this.request});
  final CourierDispatchRequest request;

  @override
  State<CourierOfferDialog> createState() => _CourierOfferDialogState();
}

class _CourierOfferDialogState extends State<CourierOfferDialog> {
  late Timer _tick;
  late final int _whole = _secondsLeft < 1 ? 1 : _secondsLeft;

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
    final left = _secondsLeft < 0 ? 0 : _secondsLeft;
    final request = widget.request;
    return Dialog(
      backgroundColor: Palette.surface,
      surfaceTintColor: Palette.surface,
      insetPadding: const EdgeInsets.all(Gap.l),
      clipBehavior: Clip.antiAlias,
      shape: const RoundedRectangleBorder(borderRadius: Corner.extra),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ColoredBox(
                color: Palette.ink,
                child: Padding(
                  padding: const EdgeInsets.all(Gap.l),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'طلب قريب منك',
                              style: context.type.note(color: Palette.line),
                            ),
                            Text(
                              request.storeName,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: context.type.page(color: Palette.surface),
                            ),
                            if (request.orderNumber.isNotEmpty)
                              Text(
                                'طلب ${courierOrderNumber(request.orderNumber)}',
                                style: context.type.note(color: Palette.line),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(width: Gap.m),
                      Semantics(
                        label: 'باقي $left ثانية',
                        excludeSemantics: true,
                        child: SizedBox.square(
                          dimension: 64,
                          child: Stack(
                            alignment: Alignment.center,
                            children: [
                              SizedBox.expand(
                                child: CircularProgressIndicator(
                                  value: (left / _whole).clamp(0, 1),
                                  strokeWidth: 5,
                                  color: Palette.primary,
                                  backgroundColor: Palette.body,
                                ),
                              ),
                              Text(
                                '$left',
                                textScaler: TextScaler.noScaling,
                                style: context.type.page(
                                  color: Palette.surface,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(Gap.l),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (request.pay != null) ...[
                      _OfferPay(pay: request.pay!),
                      const SizedBox(height: Gap.m),
                    ],
                    Text(
                      'لو ما رديتش، الطلب هيروح لمندوب تاني.',
                      textAlign: TextAlign.center,
                      style: context.type.note(),
                    ),
                    const SizedBox(height: Gap.l),
                    AppButtonRow(
                      firstShare: 1.6,
                      first: AppButton(
                        'اقبل الطلب',
                        key: const ValueKey('courier-request-accept'),
                        main: true,
                        color: Palette.success,
                        onPressed: () => Navigator.of(context).pop(true),
                      ),
                      second: AppButton.outlined(
                        'ارفض',
                        key: const ValueKey('courier-request-decline'),
                        main: true,
                        onPressed: () => Navigator.of(context).pop(false),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// What the courier keeps from this trip, and how it adds up.
class _OfferPay extends StatelessWidget {
  const _OfferPay({required this.pay});
  final CourierTripPay pay;

  @override
  Widget build(BuildContext context) {
    final parts = [
      'توصيل ${courierAmount(pay.fee)}',
      if (pay.commission > 0) 'ناقص عمولة ${courierAmount(pay.commission)}',
      if (pay.tip > 0) 'زائد إكرامية ${courierAmount(pay.tip)}',
    ];
    return Column(
      key: const ValueKey('courier-request-pay'),
      children: [
        Text('صافي ربحك', style: context.type.body(color: Palette.muted)),
        Text(
          courierShortMoney(pay.net),
          style: context.type.number(color: Palette.success),
        ),
        if (parts.length > 1)
          Text(
            parts.join('، '),
            textAlign: TextAlign.center,
            style: context.type.note(),
          ),
      ],
    );
  }
}
