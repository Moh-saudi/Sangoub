import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/fcm_debug_probe.dart';

void main() {
  final now = DateTime.utc(2026, 11, 20);
  test(
    'unarmed or different notifications can never become a guest debug banner',
    () {
      final probe = FcmDebugProbe();
      expect(
        probe.consume(title: 'private', now: now, accountBound: false),
        isFalse,
      );
      probe.arm('unit-nonce', now);
      expect(
        probe.consume(title: 'private', now: now, accountBound: false),
        isFalse,
      );
    },
  );
  test('even a matching title cannot expose account-bound message content', () {
    final probe = FcmDebugProbe();
    final title = probe.arm('unit-nonce', now);
    expect(probe.consume(title: title, now: now, accountBound: true), isFalse);
    expect(probe.consume(title: title, now: now, accountBound: false), isTrue);
  });
  test('the explicit preview is single-use, expires and can be cancelled', () {
    final probe = FcmDebugProbe();
    final title = probe.arm('unit-nonce', now);
    expect(probe.consume(title: title, now: now, accountBound: false), isTrue);
    expect(probe.consume(title: title, now: now, accountBound: false), isFalse);
    probe.arm('unit-nonce', now);
    expect(
      probe.consume(
        title: title,
        now: now.add(const Duration(minutes: 2)),
        accountBound: false,
      ),
      isFalse,
    );
    probe.arm('unit-nonce', now);
    probe.clear();
    expect(probe.consume(title: title, now: now, accountBound: false), isFalse);
  });
}
