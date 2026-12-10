import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/polling_stream.dart';

void main() {
  test(
    'reports a failed refresh then recovers on the next scheduled poll',
    () async {
      var calls = 0;
      final values = <int>[];
      final errors = <Object>[];
      final recovered = Completer<void>();
      final subscription =
          pollingStream(() async {
            if (++calls == 1) throw StateError('offline');
            return calls;
          }, interval: const Duration(milliseconds: 5)).listen((value) {
            values.add(value);
            if (!recovered.isCompleted) recovered.complete();
          }, onError: errors.add);
      await recovered.future.timeout(const Duration(seconds: 3));
      expect(errors, hasLength(1));
      expect(values, [2]);
      await subscription.cancel();
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(calls, 2);
    },
  );

  test(
    'requests do not overlap and late responses are discarded after closing',
    () async {
      final pending = Completer<int>();
      var calls = 0;
      final values = <int>[];
      final subscription = pollingStream(() {
        calls++;
        return pending.future;
      }, interval: const Duration(milliseconds: 5)).listen(values.add);
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(calls, 1);
      await subscription.cancel();
      pending.complete(42);
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(values, isEmpty);
      expect(calls, 1);
    },
  );
}
