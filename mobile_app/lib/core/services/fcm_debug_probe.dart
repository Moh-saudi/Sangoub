/// One-shot match for an explicitly armed debug test; never accepts account data.
class FcmDebugProbe {
  String? _title;
  DateTime? _expires;
  String arm(String nonce, DateTime now) {
    _title = 'اختبار FCM — $nonce';
    _expires = now.add(const Duration(minutes: 2));
    return _title!;
  }

  bool consume({
    required String? title,
    required DateTime now,
    required bool accountBound,
  }) {
    final expires = _expires;
    if (expires == null) return false;
    if (!now.isBefore(expires)) {
      clear();
      return false;
    }
    if (accountBound || title == null || title != _title) return false;
    clear();
    return true;
  }

  void clear() {
    _title = null;
    _expires = null;
  }
}
