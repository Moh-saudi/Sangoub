import 'dart:math' as math;
import 'dart:typed_data';

import 'package:image/image.dart' as img;

const maxTransferReceiptBytes = 1024 * 1024;

Uint8List compressTransferReceipt(Uint8List source) {
  img.Image? decoded;
  try {
    if (source.length >= 16) decoded = img.decodeImage(source);
  } catch (_) {
    throw const FormatException('اختر صورة إيصال صالحة.');
  }
  if (decoded == null) throw const FormatException('اختر صورة إيصال صالحة.');
  final oriented = img.bakeOrientation(decoded);

  for (final maxSide in [2000, 1600, 1200]) {
    final longestSide = math.max(oriented.width, oriented.height);
    final resized = longestSide <= maxSide
        ? oriented
        : img.copyResize(
            oriented,
            width: oriented.width >= oriented.height ? maxSide : null,
            height: oriented.height > oriented.width ? maxSide : null,
            interpolation: img.Interpolation.average,
          );
    final jpeg = img.Image(width: resized.width, height: resized.height);
    img.fill(jpeg, color: img.ColorRgb8(255, 255, 255));
    img.compositeImage(jpeg, resized);
    for (final quality in [88, 76]) {
      final bytes = img.encodeJpg(jpeg, quality: quality);
      if (bytes.length <= maxTransferReceiptBytes) return bytes;
    }
  }

  throw const FormatException('تعذر ضغط الصورة. اختر لقطة أوضح وأصغر.');
}
