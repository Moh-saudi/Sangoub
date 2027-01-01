import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Keeps a settings-like list readable on a tablet instead of stretching it.
EdgeInsets cashierListPadding(BuildContext context) {
  final spare = (MediaQuery.sizeOf(context).width - 640) / 2;
  final side = math.max(16.0, spare);
  return EdgeInsets.fromLTRB(side, 16, side, 32);
}
