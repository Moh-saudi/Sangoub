import 'dart:async';

import 'package:http/http.dart' show ClientException;
import 'package:supabase_flutter/supabase_flutter.dart'
    show AuthException, AuthRetryableFetchException, PostgrestException;

/// Centralized user-facing Arabic error messages for the Sangoub mobile app.
///
/// Guarantees raw network, socket, URL, HTTP, and SDK error strings never
/// appear directly in the UI on Android, iOS, or Web.
class AppErrorMessages {
  const AppErrorMessages._();

  static const String timeout =
      'انتهت مهلة الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مرة أخرى.';
  static const String noConnection =
      'تعذر الاتصال بالإنترنت حالياً. تحقق من الشبكة وحاول مرة أخرى.';
  static const String serverBusy =
      'الخادم مشغول مؤقتاً. حاول مرة أخرى بعد لحظات.';
  static const String unexpected = 'حدث خطأ غير متوقع. حاول مرة أخرى.';
  static const String authFallback = 'فشلت عملية المصادقة. حاول مرة أخرى.';
  static const String expiredProviderAttempt =
      'انتهت محاولة الدخول السابقة. اضغط زر Google مرة واحدة وأكمل الدخول في الصفحة التي تفتح.';
  static const String providerOpenFailed =
      'لم نتمكن من فتح صفحة الدخول الآن. حاول مرة أخرى أو سجّل الدخول بالبريد الإلكتروني.';
  static const String rateLimited =
      'محاولات كثيرة متتالية. انتظر قليلاً ثم حاول مرة أخرى.';

  static final RegExp _arabicLetter = RegExp(r'[\u0600-\u06FF]');

  static const List<String> _technicalTokens = [
    'http://',
    'https://',
    'supabase.co',
    'exception',
    'socket',
    'errno',
    'port =',
    'address =',
    'uri=',
    'stacktrace',
    'postgrest',
    'clientexception',
    'formatexception',
    'typeerror',
    'stateerror',
    'rangeerror',
    'null check',
    'dart:',
  ];

  static const List<String> _networkTokens = [
    'socketexception',
    'handshakeexception',
    'clientexception',
    'failed host lookup',
    'network is unreachable',
    'connection refused',
    'connection reset',
    'connection closed',
    'software caused connection abort',
    'broken pipe',
    'failed to fetch',
    'xmlhttprequest',
    'no address associated with hostname',
    'os error:',
  ];

  static bool _isTimeout(Object error, String lower) =>
      error is TimeoutException ||
      lower.contains('timed out') ||
      lower.contains('timeout') ||
      lower.contains('errno = 110') ||
      lower.contains('errno = 60');

  static bool _isNetworkError(Object error, String lower) =>
      error is ClientException ||
      error is AuthRetryableFetchException ||
      _networkTokens.any(lower.contains);

  static bool _isServerBusy(String lower) =>
      lower.contains('statuscode: 5') ||
      lower.contains('500') ||
      lower.contains('502') ||
      lower.contains('503') ||
      lower.contains('504') ||
      lower.contains('service unavailable') ||
      lower.contains('internal server error');

  /// Returns true only when [raw] is a concise Arabic message free of
  /// technical jargon, URLs, hostnames, or SDK exception details.
  static bool isSafeArabicUserMessage(String raw) {
    final clean = raw.trim();
    if (clean.isEmpty || clean.length > 220) return false;
    if (!_arabicLetter.hasMatch(clean)) return false;
    final lower = clean.toLowerCase();
    return !_technicalTokens.any(lower.contains);
  }

  /// Maps authentication and Supabase Auth errors into safe Arabic copy.
  static String auth(Object error, {String fallback = authFallback}) {
    final raw = error is AuthException
        ? '${error.message} ${error.toString()}'
        : error.toString();
    final lower = raw.toLowerCase();

    if (_isTimeout(error, lower)) return timeout;
    if (_isNetworkError(error, lower)) return noConnection;

    if (lower.contains('invalid login credentials') ||
        lower.contains('invalid_credentials')) {
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    }
    if (lower.contains('user already registered') ||
        lower.contains('email_exists') ||
        lower.contains('already been registered')) {
      return 'هذا البريد الإلكتروني مسجل بالفعل.';
    }
    if (lower.contains('password should be at least') ||
        lower.contains('weak_password')) {
      return 'كلمة المرور ضعيفة. أدخل 6 خانات على الأقل.';
    }
    if (lower.contains('same_password') ||
        lower.contains('new password should be different')) {
      return 'اختر كلمة مرور جديدة مختلفة عن الحالية.';
    }
    if (lower.contains('email not confirmed')) {
      return 'أكد بريدك الإلكتروني من الرسالة التي أرسلناها ثم حاول الدخول.';
    }
    if (lower.contains('over_email_send_rate_limit') ||
        lower.contains('over_request_rate_limit') ||
        lower.contains('rate limit') ||
        lower.contains('too many requests') ||
        lower.contains('429')) {
      return rateLimited;
    }
    if (lower.contains('user_banned') || lower.contains('user is banned')) {
      return 'هذا الحساب موقوف حالياً. تواصل مع دعم سنجوب للمساعدة.';
    }
    if (lower.contains('otp_expired') ||
        lower.contains('token has expired') ||
        lower.contains('invalid_grant')) {
      return 'انتهت صلاحية الرابط أو الرمز. اطلب محاولة جديدة.';
    }
    if (lower.contains('code challenge') ||
        lower.contains('code verifier') ||
        lower.contains('bad_code_verifier') ||
        lower.contains('flow_state') ||
        lower.contains('flow state')) {
      return expiredProviderAttempt;
    }
    if (lower.contains('redirect') ||
        lower.contains('provider is not enabled')) {
      return providerOpenFailed;
    }
    if (lower.contains('session_not_found') ||
        lower.contains('refresh_token_not_found') ||
        lower.contains('jwt expired')) {
      return 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.';
    }

    if (error is AuthException && isSafeArabicUserMessage(error.message)) {
      return error.message.trim();
    }
    if (_isServerBusy(lower)) return serverBusy;
    return fallback;
  }

  /// Maps general app, API, cart, orders, and courier errors into safe Arabic.
  static String friendly(Object error, {String fallback = unexpected}) {
    final lower = error.toString().toLowerCase();

    if (_isTimeout(error, lower)) return timeout;
    if (_isNetworkError(error, lower)) return noConnection;
    if (lower.contains('429') ||
        lower.contains('too many requests') ||
        lower.contains('rate limit')) {
      return rateLimited;
    }
    if (error is AuthException) return auth(error, fallback: fallback);

    final candidate = error is PostgrestException
        ? error.message
        : error.toString().replaceFirst(RegExp(r'^Exception:\s*'), '').trim();

    if (isSafeArabicUserMessage(candidate)) return candidate;
    if (error is PostgrestException || _isServerBusy(lower)) return serverBusy;
    return fallback;
  }
}
