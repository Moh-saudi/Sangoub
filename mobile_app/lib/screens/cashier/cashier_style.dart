import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// The cashier screens' colours, from DESIGN.md.
abstract final class CashierColors {
  static const ink = Color(0xFF0F172A);
  static const muted = Color(0xFF64748B);
  static const canvas = Color(0xFFF8FAFC);
  static const line = Color(0xFFE2E8F0);
  static const subtle = Color(0xFFF1F5F9);
  static const orange = Color(0xFFFF5900);

  /// Orange that stays readable as small text on white.
  static const orangeText = Color(0xFFB83F00);
  static const orangeSoft = Color(0xFFFFF0E7);
  static const green = Color(0xFF047857);
  static const greenSoft = Color(0xFFECFDF5);
  static const amber = Color(0xFFB45309);
  static const amberSoft = Color(0xFFFFFBEB);
  static const red = Color(0xFFBE123C);
  static const redSoft = Color(0xFFFFF1F2);
}

TextStyle cashierText(
  double size, {
  Color color = CashierColors.ink,
  FontWeight weight = FontWeight.w700,
  TextDecoration? decoration,
}) => GoogleFonts.cairo(
  fontSize: size,
  color: color,
  fontWeight: weight,
  height: 1.45,
  decoration: decoration,
);

/// Keeps a settings-like list readable on a tablet instead of stretching it.
EdgeInsets cashierListPadding(BuildContext context) {
  final spare = (MediaQuery.sizeOf(context).width - 640) / 2;
  final side = math.max(16.0, spare);
  return EdgeInsets.fromLTRB(side, 16, side, 32);
}

/// "3 أصناف", "صنفين", "11 صنف": Arabic counts change their word.
String arabicCount(
  int count, {
  required String one,
  required String two,
  required String few,
  required String many,
}) => switch (count) {
  1 => one,
  2 => two,
  >= 3 && <= 10 => '$count $few',
  _ => '$count $many',
};
