import 'dart:async';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// How a new order announces itself while the cashier screen is open:
/// a sound, a vibration, or both. Saved on the phone.
class CashierAlerts {
  const CashierAlerts();

  static const _soundKey = 'cashier_alert_sound_v1';
  static const _vibrateKey = 'cashier_alert_vibrate_v1';

  Future<({bool sound, bool vibrate})> load() async {
    final prefs = await SharedPreferences.getInstance();
    return (
      sound: prefs.getBool(_soundKey) ?? true,
      vibrate: prefs.getBool(_vibrateKey) ?? true,
    );
  }

  Future<void> setSound(bool on) async =>
      (await SharedPreferences.getInstance()).setBool(_soundKey, on);

  Future<void> setVibrate(bool on) async =>
      (await SharedPreferences.getInstance()).setBool(_vibrateKey, on);

  /// Three strong pulses, enough to feel with the phone on the counter.
  Future<void> vibrate() async {
    for (var pulse = 0; pulse < 3; pulse++) {
      await HapticFeedback.vibrate();
      await HapticFeedback.heavyImpact();
      if (pulse < 2) {
        await Future<void>.delayed(const Duration(milliseconds: 350));
      }
    }
  }
}
