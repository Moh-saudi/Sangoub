/// Serializes FCM token changes so an old logout cannot delete a new login's token.
class NotificationDeviceBinding {
  String? _owner;
  int _epoch = 0;
  Future<void> _tail = Future.value();
  Future<String?>? _sync;

  bool isCurrent(String uid, int epoch) => _owner == uid && _epoch == epoch;

  Future<T> serialize<T>(Future<T> Function() action) {
    final result = _tail.then((_) => action());
    _tail = result.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return result;
  }

  Future<String?> sync(String uid, Future<String?> Function(int epoch) action) {
    if (_owner == uid && _sync != null) return _sync!;
    if (_owner != uid) {
      _owner = uid;
      _epoch++;
    }
    final epoch = _epoch;
    return _sync = serialize(() => action(epoch)).whenComplete(() {
      if (_epoch == epoch) _sync = null;
    });
  }

  void clear() {
    _epoch++;
    _owner = null;
    _sync = null;
  }
}
