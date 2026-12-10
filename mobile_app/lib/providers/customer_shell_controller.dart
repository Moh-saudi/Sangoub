import 'package:flutter/material.dart';

/// Connects full customer pages to the one live root shell.
class CustomerShellController {
  Object? _owner;
  ValueChanged<int>? _select;
  Future<void> Function()? _delivery;
  bool get isAttached => _owner != null;
  void attach(
    Object owner, {
    required ValueChanged<int> select,
    required Future<void> Function() delivery,
  }) {
    _owner = owner;
    _select = select;
    _delivery = delivery;
  }

  void detach(Object owner) {
    if (!identical(_owner, owner)) return;
    _owner = null;
    _select = null;
    _delivery = null;
  }

  void select(BuildContext context, int index) {
    final action = _select;
    if (action == null || index < 0 || index > 3) return;
    FocusManager.instance.primaryFocus?.unfocus();
    Navigator.of(context).popUntil((route) => route.isFirst);
    action(index);
  }

  Future<void> openDelivery() async => _delivery?.call();
}
