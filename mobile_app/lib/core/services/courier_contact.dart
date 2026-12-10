import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

const _phoneChannel = MethodChannel('com.sangoub.customer/courier_contact');

String? courierInternationalNumber(String? value) {
  final number = (value ?? '')
      .replaceAllMapped(RegExp(r'[٠-٩۰-۹]'), (digit) {
        final code = digit[0]!.codeUnitAt(0);
        return (code - (code >= 0x06F0 ? 0x06F0 : 0x0660)).toString();
      })
      .replaceAll(RegExp(r'[\s().\-\u200e\u200f\u061c]'), '');
  if (RegExp(r'^01[0125][0-9]{8}$').hasMatch(number)) return '+2$number';
  if (RegExp(r'^201[0125][0-9]{8}$').hasMatch(number)) return '+$number';
  final international = number.startsWith('00')
      ? '+${number.substring(2)}'
      : number;
  return RegExp(r'^\+[1-9][0-9]{7,14}$').hasMatch(international)
      ? international
      : null;
}

Uri courierWhatsAppLink(String number, String orderNumber) {
  final message =
      'مرحبًا كابتن، أتابع طلبي من سنجوب رقم $orderNumber. متى تتوقع الوصول؟ شكرًا.';
  return Uri(
    scheme: 'https',
    host: 'wa.me',
    path: '/${number.substring(1)}',
    query: 'text=${Uri.encodeComponent(message)}',
  );
}

Future<bool> openCourierDialer(String number) async {
  try {
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return await _phoneChannel.invokeMethod<bool>('dial', number) ?? false;
    }
    return await launchUrl(
      Uri(scheme: 'tel', path: number),
      mode: LaunchMode.externalApplication,
    );
  } on Exception {
    return false;
  }
}

Future<bool> openCourierWhatsApp(String number, String orderNumber) async {
  final link = courierWhatsAppLink(number, orderNumber);
  try {
    if (await launchUrl(link, mode: LaunchMode.externalNonBrowserApplication)) {
      return true;
    }
  } on Exception {
    // Open the official click-to-chat page if the app cannot handle the link.
  }
  try {
    return await launchUrl(link, mode: LaunchMode.externalApplication);
  } on Exception {
    return false;
  }
}
