import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/accurate_location.dart';

void main() {
  test('stops as soon as a fix reaches the desired accuracy', () async {
    final samples = StreamController<LocationFix>();
    final result = refineLocation(samples.stream);
    samples.add(const LocationFix(30, 31, 900));
    samples.add(const LocationFix(30.01, 31.01, 20));
    final fix = await result;
    expect(fix.accuracy, 20);
    expect(fix.isApproximate, isFalse);
    expect(fix.accuracyLabel, '±20 م');
    await samples.close();
  });

  test('keeps the best fix seen during the refine window', () async {
    final samples = StreamController<LocationFix>();
    final result = refineLocation(
      samples.stream,
      refineWindow: const Duration(milliseconds: 30),
    );
    samples.add(const LocationFix(30, 31, 1400));
    samples.add(const LocationFix(30.02, 31.02, 300));
    samples.add(const LocationFix(30.03, 31.03, 600));
    final fix = await result;
    expect(fix.accuracy, 300);
    expect(fix.isApproximate, isTrue);
    expect(fix.isVeryApproximate, isFalse);
    await samples.close();
  });

  test('fails with a clear message when no fix arrives', () async {
    final samples = StreamController<LocationFix>();
    await expectLater(
      refineLocation(samples.stream, timeout: const Duration(milliseconds: 20)),
      throwsA(isA<LocationUnavailable>()),
    );
    await samples.close();
  });

  test('formats kilometre accuracy', () {
    expect(const LocationFix(0, 0, 2500).accuracyLabel, '±2.5 كم');
  });
}
