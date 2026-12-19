import 'dart:async';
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
    final turn = await readVoiceTurn(audio, mimeType: mimeType);
    return turn.text;
  }

  /// Reads one voice turn from the grouped order. When [awaitingConfirmation]
  /// is true, short replies such as "تمام" return intent `confirm` so the app
  /// can issue the invoice directly without requiring another tap.
  Future<({String text, String intent})> readVoiceTurn(
    Uint8List audio, {
    String mimeType = 'audio/mp4',
    bool awaitingConfirmation = false,
  }) async {
    final encoded = base64Encode(audio);
    if (encoded.length > maxAudioBase64) {
      throw const ApiRequestException(
        'التسجيل طويل. سجّل قائمة أقصر أو اكتبها.',
      );
    }
    final data = await _post(
      'list-voice',
      {
        'audioBase64': encoded,
        'mimeType': mimeType,
        if (awaitingConfirmation) 'awaitingConfirmation': true,
      },
      fallback: 'تعذر تحويل صوتك لطلب الآن. حاول مرة تانية أو اكتب طلبك.',
    );
    final rawIntent = (data['intent'] ?? 'items').toString();
    final intent = rawIntent == 'confirm' || rawIntent == 'cancel'
        ? rawIntent
        : 'items';
    return (text: (data['text'] ?? '').toString(), intent: intent);
  }

  /// Spoken reply after a voice list: the server builds the sentence from
  /// these counts and returns it with WAV audio, or no audio when speech is
  /// unavailable.
  Future<({String text, Uint8List? wav})> speak({
    required String store,
    required int items,
    required int missing,
    required double total,
  }) async {
    final data = await _post('speak', {
      'store': store,
      'items': items,
      'missing': missing,
      'total': (total * 100).roundToDouble() / 100,
    }, fallback: 'تعذر تشغيل الرد الصوتي.');
    final text = (data['text'] ?? '').toString();
    final audio = data['audioBase64'];
    if (audio is! String || audio.isEmpty) return (text: text, wav: null);
    final mimeType = (data['mimeType'] ?? '').toString();
    final Uint8List bytes;
    try {
      bytes = base64Decode(audio);
    } on FormatException {
      return (text: text, wav: null);
    }
    if (mimeType.contains('wav')) return (text: text, wav: bytes);
    final rate = int.tryParse(
      RegExp(r'rate=(\d+)').firstMatch(mimeType)?.group(1) ?? '',
    );
    return (text: text, wav: pcmToWav(bytes, sampleRate: rate ?? 24000));
  }

  /// Wraps 16-bit mono little-endian PCM in a WAV header so any player can
  /// play it.
  static Uint8List pcmToWav(Uint8List pcm, {int sampleRate = 24000}) {
    final header = ByteData(44);
    void ascii(int offset, String text) {
      for (var i = 0; i < text.length; i++) {
        header.setUint8(offset + i, text.codeUnitAt(i));
      }
    }

    ascii(0, 'RIFF');
    header.setUint32(4, 36 + pcm.length, Endian.little);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    header.setUint32(16, 16, Endian.little);
    header.setUint16(20, 1, Endian.little);
    header.setUint16(22, 1, Endian.little);
    header.setUint32(24, sampleRate, Endian.little);
    header.setUint32(28, sampleRate * 2, Endian.little);
    header.setUint16(32, 2, Endian.little);
    header.setUint16(34, 16, Endian.little);
    ascii(36, 'data');
    header.setUint32(40, pcm.length, Endian.little);
    return Uint8List.fromList([...header.buffer.asUint8List(), ...pcm]);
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
          .timeout(const Duration(seconds: 45));
    } on TimeoutException {
      throw const ApiRequestException(
        'المساعد اتأخر في الرد. حاول مرة تانية أو اكتب طلبك.',
      );
    } on Exception {
      throw const ApiRequestException(
        'تعذر الوصول للمساعد. تحقق من الإنترنت وحاول مرة تانية.',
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
