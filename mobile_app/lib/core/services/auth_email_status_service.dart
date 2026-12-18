import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api_service.dart';

enum EmailStatus { registered, unregistered, unknown }

/// The server refused the check because this device asked too many times.
class EmailStatusLimitException implements Exception {
  const EmailStatusLimitException(this.message);
  final String message;
}

/// Asks the server whether an email has a Sangoub account, before the app
/// sends a password reset link. The server limits how often one device may
/// ask. Any other failure answers [EmailStatus.unknown], and the caller then
/// sends the link as before.
class AuthEmailStatusService {
  AuthEmailStatusService({this.transport, this.baseUrl});

  final http.Client? transport;
  final String? baseUrl;

  static const limitMessage =
      'حاولت عدة مرات. انتظر 10 دقائق ثم حاول مرة أخرى.';

  Future<EmailStatus> check(String email) async {
    final base = baseUrl ?? ApiService.baseUrl;
    final http.Response response;
    try {
      response = await (transport?.post ?? http.post)(
        Uri.parse('$base/api/auth/email-status'),
        headers: {
          'Content-Type': 'application/json',
          'Origin': Uri.parse(base).origin,
        },
        body: jsonEncode({'email': email.trim()}),
      ).timeout(const Duration(seconds: 12));
    } catch (_) {
      return EmailStatus.unknown;
    }
    Object? body;
    try {
      body = jsonDecode(utf8.decode(response.bodyBytes));
    } catch (_) {
      body = null;
    }
    if (response.statusCode == 429) {
      final error = body is Map ? body['error'] : null;
      throw EmailStatusLimitException(
        error is String && error.isNotEmpty ? error : limitMessage,
      );
    }
    final registered = body is Map ? body['registered'] : null;
    if (response.statusCode != 200 || registered is! bool) {
      return EmailStatus.unknown;
    }
    return registered ? EmailStatus.registered : EmailStatus.unregistered;
  }
}
