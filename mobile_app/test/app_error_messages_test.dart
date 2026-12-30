import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' show ClientException;
import 'package:sangoub_customer_app/core/errors/app_error_messages.dart';
import 'package:supabase_flutter/supabase_flutter.dart'
    show AuthException, AuthRetryableFetchException, PostgrestException;

void main() {
  test('sanitizes exact Supabase timeout error from login screenshot', () {
    const raw =
        'ClientException with SocketException: Connection timed out '
        '(OS Error: Connection timed out, errno = 110), '
        'address = tvnsqatkaqyubeznhnmu.supabase.co, port = 44360, '
        'uri=https://tvnsqatkaqyubeznhnmu.supabase.co/auth/v1/token?grant_type=password';
    final error = AuthRetryableFetchException(message: raw);
    final result = AppErrorMessages.auth(error);

    expect(result, AppErrorMessages.timeout);
    expect(result.contains('supabase'), isFalse);
    expect(result.contains('SocketException'), isFalse);
    expect(result.contains('ClientException'), isFalse);
  });

  test('maps network and timeout errors to friendly Arabic', () {
    expect(
      AppErrorMessages.auth(TimeoutException('timed out')),
      AppErrorMessages.timeout,
    );
    expect(
      AppErrorMessages.auth(ClientException('Connection reset by peer')),
      AppErrorMessages.noConnection,
    );
    expect(
      AppErrorMessages.friendly(
        Exception('SocketException: Failed host lookup: supabase.co'),
      ),
      AppErrorMessages.noConnection,
    );
  });

  test('maps known auth codes and blocks unknown English SDK messages', () {
    expect(
      AppErrorMessages.auth(const AuthException('Invalid login credentials')),
      'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    );
    expect(
      AppErrorMessages.auth(const AuthException('User already registered')),
      'هذا البريد الإلكتروني مسجل بالفعل.',
    );
    expect(
      AppErrorMessages.auth(const AuthException('Email not confirmed')),
      'أكد بريدك الإلكتروني من الرسالة التي أرسلناها ثم حاول الدخول.',
    );
    expect(
      AppErrorMessages.auth(const AuthException('over_request_rate_limit')),
      AppErrorMessages.rateLimited,
    );
    expect(
      AppErrorMessages.auth(
        const AuthException('Some unexpected English SDK error'),
      ),
      AppErrorMessages.authFallback,
    );
  });

  test('preserves safe Arabic auth messages verbatim', () {
    const message = 'تغيّر الحساب. أعد المحاولة.';
    expect(AppErrorMessages.auth(const AuthException(message)), message);
    expect(AppErrorMessages.isSafeArabicUserMessage(message), isTrue);
  });

  test('friendly blocks raw URL and Postgrest technical details', () {
    expect(
      AppErrorMessages.friendly(
        Exception('ClientException: https://tvnsqatkaqyubeznhnmu.supabase.co'),
      ),
      AppErrorMessages.noConnection,
    );
    expect(
      AppErrorMessages.friendly(
        const PostgrestException(message: 'relation "orders" does not exist'),
      ),
      AppErrorMessages.serverBusy,
    );
    expect(
      AppErrorMessages.friendly(Exception('تم رفض كود الخصم لهذا الطلب.')),
      'تم رفض كود الخصم لهذا الطلب.',
    );
  });
}
