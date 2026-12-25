import 'dart:async';
import 'dart:collection';
import 'package:flutter/foundation.dart';
import '../../models/notification_tap.dart';

/// Holds cold-start taps until the customer shell has replaced the splash.
class NotificationTapQueue {
  final Queue<NotificationTap> _pending = Queue();
  final LinkedHashSet<String> _handled = LinkedHashSet();
  Object? _owner;
  Future<void> Function(NotificationTap)? _handler;
  NotificationTap? _active;
  bool _draining = false;
  bool _foreground = true;
  int _epoch = 0;

  void attach(Object owner, Future<void> Function(NotificationTap) handler) {
    _owner = owner;
    _handler = handler;
    unawaited(_drain());
  }

  void detach(Object owner) {
    if (identical(owner, _owner)) {
      _owner = null;
      _handler = null;
    }
  }

  void setForeground(bool value) {
    _foreground = value;
    if (value) unawaited(_drain());
  }

  void add(NotificationTap tap) {
    if (!tap.isSupported ||
        _handled.contains(tap.key) ||
        _active?.key == tap.key ||
        _pending.any((item) => item.key == tap.key)) {
      return;
    }
    if (_pending.length >= 8) _pending.removeFirst();
    _pending.add(tap);
    unawaited(_drain());
  }

  void clear() {
    _epoch++;
    _pending.clear();
    _handled.clear();
  }

  Future<void> _drain() async {
    if (_draining) return;
    _draining = true;
    try {
      while (_handler != null && _foreground && _pending.isNotEmpty) {
        final tap = _pending.removeFirst();
        final epoch = _epoch;
        _active = tap;
        try {
          await _handler!(tap);
          debugPrint('Notification tap opened: ${tap.screen}');
          if (epoch == _epoch && tap.messageId != null) {
            _handled.add(tap.key);
            if (_handled.length > 64) _handled.remove(_handled.first);
          }
        } catch (error) {
          debugPrint('Notification tap not opened: $error');
          // A failed navigation may be retried by tapping the notification again.
        } finally {
          _active = null;
        }
      }
    } finally {
      _draining = false;
    }
  }
}
