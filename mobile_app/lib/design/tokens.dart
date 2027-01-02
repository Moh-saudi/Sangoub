import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Every colour the app uses, by what it means.
abstract final class Palette {
  static const primary = Color(0xFFFF5900);

  /// The brand orange, dark enough to read as small text on white.
  static const primaryText = Color(0xFFB83F00);

  /// Behind white words and the scooter at the top of the courier's home.
  static const primaryDeep = ink;
  static const primarySoft = Color(0xFFFFF0E7);

  static const ink = Color(0xFF0F172A);
  static const body = Color(0xFF475569);
  static const muted = Color(0xFF64748B);

  static const surface = Color(0xFFFFFFFF);
  static const canvas = Color(0xFFF8FAFC);
  static const subtle = Color(0xFFF1F5F9);
  static const line = Color(0xFFE2E8F0);

  static const success = Color(0xFF047857);
  static const successSoft = Color(0xFFECFDF5);
  static const warning = Color(0xFFB45309);
  static const warningSoft = Color(0xFFFFFBEB);
  static const danger = Color(0xFFBE123C);
  static const dangerSoft = Color(0xFFFFF1F2);
  static const info = Color(0xFF1D4ED8);

  /// Behind a dialog, a sheet or the curtain.
  static const shade = Color(0x8A0F172A);

  /// Around the thing a guide explains.
  static const tourShade = Color(0xB80F172A);
}

/// The distances between things.
abstract final class Gap {
  static const xs = 4.0;
  static const s = 8.0;
  static const m = 12.0;
  static const l = 16.0;
  static const xl = 24.0;
}

/// The four corner sizes.
abstract final class Corner {
  static const s = Radius.circular(8);
  static const m = Radius.circular(12);
  static const l = Radius.circular(16);
  static const xl = Radius.circular(20);

  static const small = BorderRadius.all(s);
  static const medium = BorderRadius.all(m);
  static const large = BorderRadius.all(l);
  static const extra = BorderRadius.all(xl);
  static const round = BorderRadius.all(Radius.circular(99));
}

/// How tall a thing that is pressed stands.
abstract final class Tall {
  /// The step a screen is there for.
  static const main = 52.0;

  /// Every other button, and the least any target measures.
  static const normal = 48.0;
}

/// The six roles of text, in real sizes: what is written here is what shows.
class AppType {
  const AppType._({
    required this._note,
    required this._body,
    required this._button,
    required this._title,
    required this._page,
    required this._number,
  });

  /// For the customer, who reads the phone in the hand.
  static const shop = AppType._(
    note: 11,
    body: 12,
    button: 13,
    title: 14,
    page: 17,
    number: 20,
  );

  /// For the cashier and the courier, who read at arm's length while moving.
  static const work = AppType._(
    note: 13,
    body: 15,
    button: 16,
    title: 18,
    page: 20,
    number: 24,
  );

  final double _note;
  final double _body;
  final double _button;
  final double _title;
  final double _page;
  final double _number;

  static TextStyle _style(
    double size,
    Color color,
    FontWeight weight, {
    TextDecoration? decoration,
    double height = 1.45,
  }) => GoogleFonts.cairo(
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: height,
    decoration: decoration,
  );

  /// A time, a hint, a second line.
  TextStyle note({Color color = Palette.muted, bool strong = false}) =>
      _style(_note, color, strong ? FontWeight.w800 : FontWeight.w600);

  TextStyle body({
    Color color = Palette.ink,
    bool strong = false,
    TextDecoration? decoration,
  }) => _style(
    _body,
    color,
    strong ? FontWeight.w800 : FontWeight.w600,
    decoration: decoration,
  );

  TextStyle button({Color color = Palette.ink}) =>
      _style(_button, color, FontWeight.w800, height: 1.3);

  /// The name of a card, a section or a popup.
  TextStyle title({Color color = Palette.ink, TextDecoration? decoration}) =>
      _style(_title, color, FontWeight.w800, decoration: decoration);

  /// The name of the screen.
  TextStyle page({Color color = Palette.ink}) =>
      _style(_page, color, FontWeight.w800);

  /// The money of the day at the top of the home.
  TextStyle hero({Color color = Palette.ink}) =>
      _style(_number * 1.5, color, FontWeight.w900, height: 1.25);

  /// The one number a screen is about: an order, a total, a code.
  TextStyle number({Color color = Palette.ink}) =>
      _style(_number, color, FontWeight.w900);
}
