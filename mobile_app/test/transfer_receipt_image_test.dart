import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sangoub_customer_app/core/services/transfer_receipt_image.dart';

void main() {
  test(
    'compresses a large transparent receipt to JPEG with a white background',
    () {
      final source = img.Image(width: 1000, height: 2500, numChannels: 4);
      img.fillRect(
        source,
        x1: 50,
        y1: 50,
        x2: 900,
        y2: 120,
        color: img.ColorRgba8(0, 0, 0, 255),
      );
      final bytes = compressTransferReceipt(img.encodePng(source));
      expect(bytes.length, lessThanOrEqualTo(maxTransferReceiptBytes));
      final receipt = img.decodeJpg(bytes)!;
      expect(receipt.width, 800);
      expect(receipt.height, 2000);
      expect(receipt.getPixel(50, 60).r, lessThan(16));
      expect(receipt.getPixel(10, 500).r, greaterThan(240));
    },
  );

  test('rejects an input that cannot be decoded as an image', () {
    expect(
      () => compressTransferReceipt(Uint8List.fromList([1, 2, 3])),
      throwsFormatException,
    );
  });
}
