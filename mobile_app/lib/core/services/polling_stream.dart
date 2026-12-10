import 'dart:async';

/// Polls serially, reports failures, and stops scheduling work on cancellation.
Stream<T> pollingStream<T>(
  Future<T> Function() load, {
  Duration interval = const Duration(seconds: 12),
  void Function() Function(void Function())? listenForChanges,
}) {
  late StreamController<T> controller;
  Timer? timer;
  void Function()? unsubscribe;
  var cancelled = false;
  var loading = false;
  var refreshQueued = false;

  Future<void> poll() async {
    if (cancelled) return;
    if (loading) {
      refreshQueued = true;
      return;
    }
    loading = true;
    timer?.cancel();
    try {
      final value = await load();
      if (!cancelled) controller.add(value);
    } catch (error, stack) {
      if (!cancelled) controller.addError(error, stack);
    } finally {
      loading = false;
      if (!cancelled) {
        timer = Timer(refreshQueued ? Duration.zero : interval, poll);
      }
      refreshQueued = false;
    }
  }

  controller = StreamController<T>(
    onListen: () {
      unsubscribe = listenForChanges?.call(() => unawaited(poll()));
      unawaited(poll());
    },
    onCancel: () {
      cancelled = true;
      timer?.cancel();
      unsubscribe?.call();
    },
  );
  return controller.stream;
}
