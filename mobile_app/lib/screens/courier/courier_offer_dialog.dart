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
                      StoreLogo(url: request.storeLogo, size: 56),
                      const SizedBox(width: Gap.m),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              far
                                  ? 'طلب بعيد عنك'
                                  : meters == null
                                  ? 'طلب توصيل جديد'
                                  : 'طلب قريب منك',
                              style: context.type.note(color: Palette.line),
                            ),
                            Text(
                              request.storeName,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: context.type.page(color: Palette.surface),
                            ),
                            if (request.orderNumber.isNotEmpty)
                              FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Text(
                                  'طلب ${courierOrderNumber(request.orderNumber)}',
                                  style: context.type.note(color: Palette.line),
                                ),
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
                    if (far) ...[
                      AppNote.warning(
                        'خارج النطاق: المحل أبعد من '
                        '${courierKm(radius / 1000)} عنك.',
                        key: const ValueKey('courier-request-far'),
                      ),
                      const SizedBox(height: Gap.m),
                    ],
                    if (meters != null || request.tripMeters != null) ...[
                      _OfferWay(
                        toStore: meters,
                        toCustomer: request.tripMeters,
                      ),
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

/// How far and how long: to the store, then from it to the customer.
class _OfferWay extends StatelessWidget {
  const _OfferWay({required this.toStore, required this.toCustomer});
  final double? toStore;
  final double? toCustomer;

  @override
  Widget build(BuildContext context) => Container(
    key: const ValueKey('courier-request-way'),
    padding: const EdgeInsets.all(Gap.m),
    decoration: const BoxDecoration(
      color: Palette.subtle,
      borderRadius: Corner.medium,
    ),
    child: Column(
      children: [
        for (final (index, (icon, label, meters)) in [
          (AppIcons.store, 'منك للمحل', toStore),
          (AppIcons.mapPin, 'من المحل للعميل', toCustomer),
        ].indexed)
          if (meters != null) ...[
            if (index > 0 && toStore != null) const SizedBox(height: Gap.s),
            // The numbers go under the label where both do not fit.
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: Gap.s,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(icon, size: 20, color: Palette.muted),
                      const SizedBox(width: Gap.s),
                      Flexible(child: Text(label, style: context.type.note())),
                    ],
                  ),
                  Text(
                    '${courierKm(roadKm(meters))}، '
                    '${courierMinutes(roadKm(meters))}',
                    style: context.type.body(strong: true),
                  ),
                ],
              ),
            ),
          ],
      ],
    ),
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
      children: [
        Text('هتكسب', style: context.type.body(color: Palette.muted)),
        Text(
          courierShortMoney(pay.net),
          style: context.type.number(color: Palette.success),
        ),
        if (pay.tip > 0)
          Text(
            'منهم ${courierShortMoney(pay.tip)} إكرامية من العميل',
            textAlign: TextAlign.center,
            style: context.type.note(),
          ),
      ],
    );
  }
}
