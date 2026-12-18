import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

import 'api_service.dart';

class EmailPreferences {
  const EmailPreferences({
    required this.email,
    required this.invoices,
    required this.offers,
  });

  final String email;
  final bool invoices;
  final bool offers;
}

class EmailPreferencesException implements Exception {
  const EmailPreferencesException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Reads and saves which emails the signed-in customer receives: the invoice
/// of each delivered order, and Sangoub offers.
class EmailPreferencesService {
  EmailPreferencesService({this.transport, this.baseUrl, this.tokenProvider});

  final http.Client? transport;
  final String? baseUrl;
  final String? Function()? tokenProvider;

  static const _fallbackError = 'تعذر الاتصال الآن. حاول بعد قليل.';

  Future<EmailPreferences> load() => _call({'action': 'preferences'});

  Future<EmailPreferences> save({bool? invoices, bool? offers}) => _call({
    'action': 'set-preferences',
    'invoices': ?invoices,
    'offers': ?offers,
  });

  Future<EmailPreferences> _call(Map<String, Object> body) async {
    String? token;
    try {
      token =
          (tokenProvider ??
          () => Supabase.instance.client.auth.currentSession?.accessToken)();
    } catch (_) {
      token = null;
    }
    if (token == null) {
      throw const EmailPreferencesException('سجّل الدخول أولاً.');
    }
    final base = baseUrl ?? ApiService.baseUrl;
    final http.Response response;
    try {
      response = await (transport?.post ?? http.post)(
        Uri.parse('$base/api/customer-emails'),
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $token',
          'Origin': Uri.parse(base).origin,
        },
        body: jsonEncode(body),
      ).timeout(const Duration(seconds: 15));
    } catch (_) {
      throw const EmailPreferencesException(_fallbackError);
    }
    Object? data;
    try {
      data = jsonDecode(utf8.decode(response.bodyBytes));
    } catch (_) {
      data = null;
    }
    if (response.statusCode != 200 || data is! Map) {
      final error = data is Map ? data['error'] : null;
      throw EmailPreferencesException(
        error is String && error.isNotEmpty ? error : _fallbackError,
      );
    }
    return EmailPreferences(
      email: data['email'] is String ? data['email'] as String : '',
      invoices: data['invoices'] != false,
      offers: data['offers'] != false,
    );
  }
}
