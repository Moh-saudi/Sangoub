import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import 'api_service.dart';
import 'transfer_receipt_image.dart';

/// Reads a grouped-order list from a photo or a voice note through the
/// Sangoub API (`/api/gemini/read-list` and `/api/gemini/list-voice`), the
/// same public endpoints the web grouped order uses.
class VoltListReader {
  VoltListReader({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;

  /// Base64 limit the server accepts for an audio note.
  static const maxAudioBase64 = 1000000;

  Future<({String text, bool needsReview})> readPhoto(Uint8List image) async {
    final Uint8List jpeg;
    try {
      jpeg = compressTransferReceipt(image);
    } on FormatException {
      throw const ApiRequestException(
        'اختر صورة واضحة للقائمة بحجم 20 ميغابايت أو أقل.',
      );
    }
    final data = await _post('read-list', {
      'imageBase64': base64Encode(jpeg),
    }, fallback: 'تعذرت قراءة القائمة. حاول بصورة أوضح.');
    return (
      text: (data['text'] ?? '').toString(),
      needsReview: data['needsReview'] == true,
    );
  }

  Future<String> readVoice(
    Uint8List audio, {
    String mimeType = 'audio/mp4',
  }) async {
    final encoded = base64Encode(audio);
    if (encoded.length > maxAudioBase64) {
      throw const ApiRequestException(
        'التسجيل طويل. سجّل قائمة أقصر أو اكتبها.',
      );
    }
    final data = await _post('list-voice', {
      'audioBase64': encoded,
      'mimeType': mimeType,
    }, fallback: 'تعذر تحويل الصوت إلى طلب.');
    return (data['text'] ?? '').toString();
  }

  Future<Map<String, dynamic>> _post(
    String action,
    Map<String, dynamic> body, {
    required String fallback,
  }) async {
    final http.Response response;
    try {
      response = await _client
          .post(
            Uri.parse('${ApiService.baseUrl}/api/gemini/$action'),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 60));
    } on Exception {
      throw const ApiRequestException(
        'تعذر الاتصال بسنجوب. تحقق من الإنترنت وحاول مرة أخرى.',
      );
    }
    Map<String, dynamic> data = const {};
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic>) data = decoded;
    } on FormatException {
      // Fall through to the generic message below.
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final message = data['error'];
      throw ApiRequestException(
        message is String && message.trim().isNotEmpty ? message : fallback,
      );
    }
    return data;
  }
}
