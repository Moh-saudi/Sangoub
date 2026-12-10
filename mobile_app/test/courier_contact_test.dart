import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/courier_contact.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'normalizes Egyptian mobile numbers without changing international ones',
    () {
      for (final number in [
        '01000000000',
        '201000000000',
        '+20 (100) 000-0000',
        '00201000000000',
        '٠١٠٠٠٠٠٠٠٠٠',
        '۰۱۰۰۰۰۰۰۰۰۰',
      ]) {
        expect(courierInternationalNumber(number), '+201000000000');
      }
      expect(courierInternationalNumber('+1 202-555-0100'), '+12025550100');
      for (final number in [
        null,
        '123',
        '01000000000 ext 1',
        '01000000000#1',
      ]) {
        expect(courierInternationalNumber(number), isNull);
      }
    },
  );

  test('WhatsApp opens the courier chat with only the order reference', () {
    final uri = courierWhatsAppLink('+201000000000', 'SG-1234');
    expect(uri.origin, 'https://wa.me');
    expect(uri.path, '/201000000000');
    expect(uri.queryParameters, {
      'text':
          'مرحبًا كابتن، أتابع طلبي من سنجوب رقم SG-1234. متى تتوقع الوصول؟ شكرًا.',
    });
  });

  test(
    'Android requests the dialer and reports when it is unavailable',
    () async {
      const channel = MethodChannel('com.sangoub.customer/courier_contact');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      addTearDown(() {
        debugDefaultTargetPlatformOverride = null;
        messenger.setMockMethodCallHandler(channel, null);
      });
      var available = true;
      messenger.setMockMethodCallHandler(channel, (call) async {
        expect(call.method, 'dial');
        expect(call.arguments, '+201000000000');
        return available;
      });
      expect(await openCourierDialer('+201000000000'), isTrue);
      available = false;
      expect(await openCourierDialer('+201000000000'), isFalse);
    },
  );
}
