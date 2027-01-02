import 'package:flutter/widgets.dart';

/// The icons of the app: the same Lucide drawings as the customer's pages and
/// the website, as a font that holds only the ones used. To add one, take its
/// code from `font/info.json` of lucide-static 0.546.0 and add the drawing to
/// `assets/icons/SangoubLucide.ttf` with pyftsubset. Licence:
/// `assets/licenses/LUCIDE.txt`.
abstract final class AppIcons {
  static const _font = 'SangoubLucide';

  static const arrowLeft = IconData(
    0xe048,
    fontFamily: _font,
    matchTextDirection: true,
  );
  static const backpack = IconData(0xe2c8, fontFamily: _font);
  static const badgeCheck = IconData(0xe241, fontFamily: _font);
  static const banknote = IconData(0xe052, fontFamily: _font);
  static const bell = IconData(0xe059, fontFamily: _font);
  static const bellOff = IconData(0xe05a, fontFamily: _font);
  static const bellRing = IconData(0xe224, fontFamily: _font);
  static const bike = IconData(0xe1d2, fontFamily: _font);
  static const camera = IconData(0xe064, fontFamily: _font);
  static const car = IconData(0xe1d5, fontFamily: _font);
  static const check = IconData(0xe06c, fontFamily: _font);
  static const checkCheck = IconData(0xe392, fontFamily: _font);
  static const chevronDown = IconData(0xe06d, fontFamily: _font);
  static const chevronRight = IconData(
    0xe06f,
    fontFamily: _font,
    matchTextDirection: true,
  );
  static const chevronUp = IconData(0xe070, fontFamily: _font);
  static const circleAlert = IconData(0xe077, fontFamily: _font);
  static const circleCheck = IconData(0xe226, fontFamily: _font);
  static const circleCheckBig = IconData(0xe07c, fontFamily: _font);
  static const circleHelp = IconData(0xe082, fontFamily: _font);
  static const clipboardCheck = IconData(0xe219, fontFamily: _font);
  static const clock = IconData(0xe087, fontFamily: _font);
  static const handHeart = IconData(0xe5bd, fontFamily: _font);
  static const hash = IconData(0xe0ef, fontFamily: _font);
  static const headset = IconData(0xe5c1, fontFamily: _font);
  static const history = IconData(0xe1f5, fontFamily: _font);
  static const hourglass = IconData(0xe296, fontFamily: _font);
  static const house = IconData(0xe0f5, fontFamily: _font);
  static const image = IconData(0xe0f6, fontFamily: _font);
  static const info = IconData(0xe0f9, fontFamily: _font);
  static const keyRound = IconData(0xe4a7, fontFamily: _font);
  static const layoutDashboard = IconData(0xe1c1, fontFamily: _font);
  static const locateFixed = IconData(0xe1db, fontFamily: _font);
  static const logOut = IconData(
    0xe10e,
    fontFamily: _font,
    matchTextDirection: true,
  );
  static const mapPin = IconData(0xe111, fontFamily: _font);
  static const messageCircle = IconData(0xe116, fontFamily: _font);
  static const megaphone = IconData(0xe235, fontFamily: _font);
  static const motorbike = IconData(0xe69c, fontFamily: _font);
  static const navigation = IconData(0xe123, fontFamily: _font);
  static const notebookPen = IconData(0xe59a, fontFamily: _font);
  static const package = IconData(0xe129, fontFamily: _font);
  static const pencil = IconData(0xe1f9, fontFamily: _font);
  static const pause = IconData(0xe12e, fontFamily: _font);
  static const phone = IconData(0xe133, fontFamily: _font);
  static const power = IconData(0xe140, fontFamily: _font);
  static const printer = IconData(0xe141, fontFamily: _font);
  static const receiptText = IconData(0xe5b0, fontFamily: _font);
  static const refreshCw = IconData(0xe145, fontFamily: _font);
  static const refreshCwOff = IconData(0xe49c, fontFamily: _font);
  static const settings = IconData(0xe154, fontFamily: _font);
  static const shoppingBag = IconData(0xe15b, fontFamily: _font);
  static const store = IconData(0xe3e8, fontFamily: _font);
  static const tag = IconData(0xe17f, fontFamily: _font);
  static const user = IconData(0xe19f, fontFamily: _font);
  static const vibrate = IconData(0xe223, fontFamily: _font);
  static const volume2 = IconData(0xe1ab, fontFamily: _font);
  static const volumeX = IconData(0xe1ac, fontFamily: _font);
  static const wallet = IconData(0xe204, fontFamily: _font);
  static const wifiOff = IconData(0xe1af, fontFamily: _font);
  static const x = IconData(0xe1b2, fontFamily: _font);
}
