import 'dart:async';

import 'package:geolocator/geolocator.dart';

/// One location fix with its reported accuracy radius in metres.
class LocationFix {
  const LocationFix(this.latitude, this.longitude, this.accuracy);

  final double latitude;
  final double longitude;
  final double accuracy;

  /// Same thresholds as the web `browserGeolocation.ts`.
  bool get isApproximate => accuracy > 250;
  bool get isVeryApproximate => accuracy > 1000;

  String get accuracyLabel {
    if (!accuracy.isFinite || accuracy <= 0) return '±? م';
    if (accuracy >= 1000) return '±${(accuracy / 1000).toStringAsFixed(1)} كم';
    return '±${accuracy.round() < 1 ? 1 : accuracy.round()} م';
  }
}

class LocationUnavailable implements Exception {
  const LocationUnavailable(this.message);
  final String message;

  @override
  String toString() => message;
}

/// Keeps the most accurate fix from [samples]. Stops early once a fix is
/// within [desiredAccuracy], otherwise waits [refineWindow] after the first
/// fix, and gives up after [timeout]. A cached last-known position is never
/// used, because it is often minutes old and kilometres away.
Future<LocationFix> refineLocation(
  Stream<LocationFix> samples, {
  double desiredAccuracy = 45,
  Duration refineWindow = const Duration(milliseconds: 2800),
  Duration timeout = const Duration(seconds: 12),
}) {
  final result = Completer<LocationFix>();
  LocationFix? best;
  Timer? refineTimer;
  late final Timer overallTimer;
  late final StreamSubscription<LocationFix> subscription;

  void finish() {
    if (result.isCompleted) return;
    refineTimer?.cancel();
    overallTimer.cancel();
    unawaited(subscription.cancel());
    final fix = best;
    if (fix == null) {
      result.completeError(
        const LocationUnavailable(
          'انتهت مهلة تحديد الموقع. فعّل GPS أو حدد موقعك على الخريطة.',
        ),
      );
    } else {
      result.complete(fix);
    }
  }

  overallTimer = Timer(timeout, finish);
  subscription = samples.listen(
    (fix) {
      if (!fix.latitude.isFinite || !fix.longitude.isFinite) return;
      final current = best;
      if (current == null || fix.accuracy < current.accuracy) best = fix;
      if (best!.accuracy <= desiredAccuracy) {
        finish();
        return;
      }
      refineTimer ??= Timer(refineWindow, finish);
    },
    onError: (Object _) {
      if (best != null) finish();
    },
    onDone: finish,
  );
  return result.future;
}

/// Asks for location permission when needed, then returns a refined fix from
/// the device GPS.
Future<LocationFix> currentAccurateLocation() async {
  if (!await Geolocator.isLocationServiceEnabled()) {
    throw const LocationUnavailable(
      'خدمة الموقع متوقفة. فعّل GPS أو حدد موقعك على الخريطة.',
    );
  }
  var permission = await Geolocator.checkPermission();
  if (permission == LocationPermission.denied) {
    permission = await Geolocator.requestPermission();
  }
  if (permission == LocationPermission.denied ||
      permission == LocationPermission.deniedForever) {
    throw const LocationUnavailable(
      'لم يُسمح لسنجوب بالوصول إلى موقعك. اسمح بالموقع من الإعدادات أو حدد النقطة على الخريطة.',
    );
  }
  final stream = Geolocator.getPositionStream(
    locationSettings: const LocationSettings(accuracy: LocationAccuracy.best),
  ).map((p) => LocationFix(p.latitude, p.longitude, p.accuracy));
  return refineLocation(stream);
}

/// Where the phone is now, only when the customer already allowed location
/// and GPS is on; never asks. Null when unknown within a few seconds.
Future<LocationFix?> currentLocationIfAllowed() async {
  try {
    if (!await Geolocator.isLocationServiceEnabled()) return null;
    final permission = await Geolocator.checkPermission();
    if (permission != LocationPermission.always &&
        permission != LocationPermission.whileInUse) {
      return null;
    }
    final position = await Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.medium,
        timeLimit: Duration(seconds: 5),
      ),
    ).catchError((_) async => (await Geolocator.getLastKnownPosition())!);
    return LocationFix(
      position.latitude,
      position.longitude,
      position.accuracy,
    );
  } catch (_) {
    return null;
  }
}
