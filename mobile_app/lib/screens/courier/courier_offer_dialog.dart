import 'dart:async';

import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';

import '../../core/services/courier_service.dart';
import '../../design/design.dart';
import 'courier_place.dart';
import 'courier_ui.dart';

/// A nearby store asks: what the trip pays, how long is left to answer, and
/// the two answers beside each other.
class CourierOfferDialog extends StatefulWidget {
  const CourierOfferDialog({super.key, required this.request, this.here});
  final CourierDispatchRequest request;

  /// Where the courier is; null looks for the phone's last place.
  final LatLng? here;

  @override
  State<CourierOfferDialog> createState() => _CourierOfferDialogState();
}

class _CourierOfferDialogState extends State<CourierOfferDialog> {
  late Timer _tick;
  late LatLng? _here = widget.here;
  late final int _whole = _secondsLeft < 1 ? 1 : _secondsLeft;

  @override
  void initState() {
    super.initState();
    if (_here == null) {
      courierLastKnownPlace().then((place) {
        if (mounted && place != null) setState(() => _here = place);
      });
    }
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

  /// To the store in a straight line, once both places are known.
  double? get _meters {
    final here = _here;
    final latitude = widget.request.storeLatitude;
    final longitude = widget.request.storeLongitude;
    if (here == null || latitude == null || longitude == null) return null;
    return straightMeters(here, LatLng(latitude, longitude));
  }

  @override
  void dispose() {
    _tick.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final left = _secondsLeft < 0 ? 0 : _secondsLeft;
    final request = widget.request;
    final meters = _meters;
    final radius = request.radiusMeters;
    final far = meters != null && radius != null && meters > radius;
    return Dialog(
      alignment: Alignment.bottomCenter,
      backgroundColor: Palette.surface,
      surfaceTintColor: Palette.surface,
      insetPadding: const EdgeInsets.all(Gap.m),
      clipBehavior: Clip.antiAlias,
      shape: const RoundedRectangleBorder(borderRadius: Corner.extra),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 440),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // The time left runs out along the top edge.
            TweenAnimationBuilder<double>(
              tween: Tween(end: (left / _whole).clamp(0, 1)),
              duration: context.motion(1000),
              builder: (_, value, _) => LinearProgressIndicator(
                value: value,
                minHeight: 5,
                color: left <= 10 ? Palette.danger : Palette.success,
                backgroundColor: Palette.line,
              ),
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(Gap.l, Gap.m, Gap.l, Gap.m),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Wrap(
                            spacing: Gap.s,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                'طلب توصيل جديد',
                                style: context.type.body(strong: true),
                              ),
                              if (far)
                                const CourierBadge(
                                  'خارج النطاق',
                                  key: ValueKey('courier-request-far'),
                                  tone: Tone.warn,
                                )
                              else if (meters != null)
                                const CourierBadge('قريب منك', tone: Tone.good),
                            ],
                          ),
                        ),
                        Semantics(
                          label: 'متبقٍّ $left ثانية',
                          excludeSemantics: true,
                          child: Text(
                            '${left ~/ 60}:${'${left % 60}'.padLeft(2, '0')}',
                            style: context.type.title(
                              color: left <= 10 ? Palette.danger : Palette.ink,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: Gap.s),
                    if (request.pay != null) _OfferPay(pay: request.pay!),
                    if (far)
                      Text(
                        'يبعد المتجر عنك أكثر من ${courierKm(radius / 1000)}.',
                        style: context.type.note(color: Palette.warning),
                      ),
                    const SizedBox(height: Gap.m),
                    _OfferWay(
                      request: request,
                      toStore: meters,
                      toCustomer: request.tripMeters,
                    ),
                  ],
                ),
              ),
            ),
            const Divider(height: 1, color: Palette.line),
            Padding(
              padding: const EdgeInsets.all(Gap.l),
              child: AppButtonRow(
                firstShare: 1.6,
                first: AppButton(
                  'قبول الطلب',
                  key: const ValueKey('courier-request-accept'),
                  main: true,
                  color: Palette.success,
                  onPressed: () => Navigator.of(context).pop(true),
                ),
                second: AppButton.outlined(
                  'رفض',
                  key: const ValueKey('courier-request-decline'),
                  main: true,
                  onPressed: () => Navigator.of(context).pop(false),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The two stops under each other, each with how far and how long it is.
class _OfferWay extends StatelessWidget {
  const _OfferWay({
    required this.request,
    required this.toStore,
    required this.toCustomer,
  });
  final CourierDispatchRequest request;
  final double? toStore;
  final double? toCustomer;

  @override
  Widget build(BuildContext context) {
    final number = request.orderNumber;
    return Column(
      key: const ValueKey('courier-request-way'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _stop(
          context,
          StoreLogo(url: request.storeLogo),
          request.storeName,
          number.isEmpty
              ? 'نقطة الاستلام'
              : 'الاستلام، طلب ${courierOrderNumber(number)}',
          toStore,
        ),
        for (var i = 0; i < 3; i++)
          Container(
            width: 3,
            height: 3,
            margin: const EdgeInsetsDirectional.only(start: 20.5, top: 3),
            decoration: const BoxDecoration(
              color: Palette.muted,
              shape: BoxShape.circle,
            ),
          ),
        const SizedBox(height: 3),
        _stop(
          context,
          Container(
            width: 44,
            height: 44,
            decoration: const BoxDecoration(
              color: Palette.successSoft,
              borderRadius: Corner.medium,
            ),
            child: const Icon(AppIcons.mapPin, color: Palette.success),
          ),
          'عنوان العميل',
          'يظهر العنوان بعد القبول',
          toCustomer,
        ),
      ],
    );
  }

  Widget _stop(
    BuildContext context,
    Widget picture,
    String name,
    String text,
    double? meters,
  ) => Row(
    children: [
      picture,
      const SizedBox(width: Gap.m),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: context.type.body(strong: true),
            ),
            Text(text, style: context.type.note()),
          ],
        ),
      ),
      if (meters != null) ...[
        const SizedBox(width: Gap.s),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(
              courierKm(roadKm(meters)),
              style: context.type.body(strong: true),
            ),
            Text(courierMinutes(roadKm(meters)), style: context.type.note()),
          ],
        ),
      ],
    ],
  );
}

/// What the courier keeps from this trip. Sangoub's share is not mentioned here:
/// it belongs to his account with Sangoub.
class _OfferPay extends StatelessWidget {
  const _OfferPay({required this.pay});
  final CourierTripPay pay;

  @override
  Widget build(BuildContext context) {
    return Column(
      key: const ValueKey('courier-request-pay'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: Gap.s,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(courierShortMoney(pay.net), style: context.type.hero()),
            Text('ربحك من التوصيلة', style: context.type.note()),
          ],
        ),
        if (pay.tip > 0)
          Text(
            'تشمل إكرامية ${courierShortMoney(pay.tip)}',
            style: context.type.note(color: Palette.success, strong: true),
          ),
      ],
    );
  }
}
