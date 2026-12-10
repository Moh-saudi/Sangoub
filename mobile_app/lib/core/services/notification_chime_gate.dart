/// Cancels delayed playback at every asynchronous boundary and serializes it.
class NotificationChimeGate {
  NotificationChimeGate({
    required this.currentOwner,
    required this.permitted,
    required this.configure,
    required this.stop,
    required this.play,
  });
  final String? Function() currentOwner;
  final Future<bool> Function() permitted;
  final Future<void> Function() configure;
  final Future<void> Function() stop;
  final Future<void> Function() play;
  int _version = 0;
  bool _foreground = true;
  Future<void> _tail = Future.value();

  Future<void> request({String? ownerId}) {
    final version = ++_version;
    final expectedOwner = ownerId ?? currentOwner();
    bool valid() =>
        _foreground && version == _version && currentOwner() == expectedOwner;
    final result = _tail.then((_) async {
      if (!valid() || !await permitted() || !valid()) return;
      await configure();
      if (!valid()) return;
      await stop();
      if (!valid()) return;
      await play();
      if (!valid()) await stop();
    });
    _tail = result.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return result;
  }

  Future<void> cancel() {
    _version++;
    return stop();
  }

  Future<void> setForeground(bool foreground) {
    _foreground = foreground;
    return foreground ? Future.value() : cancel();
  }
}
