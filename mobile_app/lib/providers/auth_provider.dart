import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/services/api_service.dart';
import '../core/services/notification_service.dart';
import '../core/services/supabase_service.dart';
import '../models/user_model.dart';

class AuthProvider with ChangeNotifier {
  AuthProvider() {
    _sessionOwner = _supabase.currentUser?.id;
    _authSubscription = _supabase.client.auth.onAuthStateChange.listen(
      (state) {
        final nextOwner = state.session?.user.id;
        final accountChanged =
            _sessionOwner != null && _sessionOwner != nextOwner;
        _sessionOwner = nextOwner;
        if (_recoveryOwner != null && _recoveryOwner != nextOwner) {
          _recoveryOwner = null;
        }
        if (state.event == AuthChangeEvent.passwordRecovery &&
            nextOwner != null) {
          _recoveryOwner = nextOwner;
          _profileRequest++;
          _currentUser = null;
          _errorMessage = null;
          _isLoading = false;
          notifyListeners();
          return;
        }
        if (accountChanged) {
          unawaited(
            NotificationService.instance.clearAccountNotifications().catchError(
              (Object _) {},
            ),
          );
        }
        if (state.session == null) {
          _currentUser = null;
          _isLoading = false;
          notifyListeners();
        } else {
          if (_currentUser?.id != state.session!.user.id) {
            _currentUser = null;
          }
          unawaited(reloadUserSession());
        }
      },
      onError: (Object error, StackTrace stackTrace) {
        if (_supabase.currentUser != null && !isRecoveringPassword) return;
        _errorMessage = _friendlyAuthError(
          error,
          fallbackMessage: 'تعذر إكمال المصادقة. ابدأ محاولة جديدة من التطبيق.',
        );
        if (error is AuthPKCEGrantCodeExchangeError) {
          _errorMessage = expiredProviderAttempt;
        }
        _isLoading = false;
        notifyListeners();
      },
    );
    if (_supabase.client.auth.currentSession != null) {
      unawaited(reloadUserSession());
    }
  }

  /// Where Supabase sends the person back after an email link or a Google or
  /// Apple sign-in: the app's own link on a phone, the site in a browser.
  static String get authRedirectUrl =>
      kIsWeb ? Uri.base.origin : 'com.el7lm.sangoub://auth/callback';

  final SupabaseService _supabase = SupabaseService();
  StreamSubscription<AuthState>? _authSubscription;
  String? _sessionOwner;
  String? _recoveryOwner;
  int _profileRequest = 0;
  UserModel? _currentUser;
  bool _isLoading = false;
  String? _errorMessage;

  UserModel? get currentUser => _currentUser;
  bool get isLoading => _isLoading;
  String? get errorMessage => _errorMessage;
  bool get isRecoveringPassword => _recoveryOwner != null;
  bool get isAuthenticated =>
      !isRecoveringPassword && _supabase.client.auth.currentSession != null;
  String? get authenticatedUserId =>
      isRecoveringPassword ? null : _supabase.currentUser?.id;

  /// The app opens the courier screens only for a courier account the
  /// administration created and approved, signed in with its email and
  /// password. Any other account, including a Google or Apple sign-in to a
  /// courier's address, is a customer. The server applies the same rule.
  bool get isCourierMode {
    final user = _currentUser;
    if (!isAuthenticated || user == null) return false;
    if (user.role != UserRole.courier || user.courierStatus != 'active') {
      return false;
    }
    return sessionAuthMethod(
          _supabase.client.auth.currentSession?.accessToken,
        ) ==
        'password';
  }

  /// The first sign-in method in the session token ('password', 'oauth',
  /// 'otp'...), or null when the token cannot be read.
  @visibleForTesting
  static String? sessionAuthMethod(String? accessToken) {
    final parts = accessToken?.split('.') ?? const <String>[];
    if (parts.length < 2) return null;
    try {
      final claims = jsonDecode(
        utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))),
      );
      final methods = claims is Map ? claims['amr'] : null;
      if (methods is! List) return null;
      for (final entry in methods) {
        if (entry is Map && entry['method'] is String) {
          return entry['method'] as String;
        }
      }
    } catch (_) {
      // An unreadable token never opens the courier screens.
    }
    return null;
  }

  /// A store account signed in to the customer app. The store dashboard is on
  /// the website, so the app shows a screen that points there.
  bool get isMerchantAccount =>
      isAuthenticated &&
      !isCourierMode &&
      _currentUser?.role == UserRole.restaurant;

  UserRole get currentRole =>
      isCourierMode ? UserRole.courier : UserRole.employee;
  bool get isCustomer =>
      isAuthenticated && !isCourierMode && !isMerchantAccount;

  Future<void> reloadUserSession() async {
    if (isRecoveringPassword) return;
    final request = ++_profileRequest;
    final authUser = _supabase.currentUser;
    if (authUser == null) {
      _currentUser = null;
      notifyListeners();
      return;
    }

    if (_currentUser?.id != authUser.id) _currentUser = null;

    try {
      _isLoading = true;
      notifyListeners();
      final profile = await _supabase.getUserProfile(authUser.id);
      if (request != _profileRequest ||
          _supabase.currentUser?.id != authUser.id) {
        return;
      }
      _currentUser = profile;
      if (_currentUser == null) {
        throw const AuthException(
          'لم يتم تجهيز ملف العميل في قاعدة البيانات بعد. أعد المحاولة بعد تحديث إعداد الحساب.',
        );
      }
      _errorMessage = null;
      unawaited(NotificationService.instance.syncTokenWithUser(authUser.id));
      if (profile?.role == UserRole.employee) {
        unawaited(_requestWelcomeEmail(authUser.id));
      }
    } catch (error) {
      if (request != _profileRequest ||
          _supabase.currentUser?.id != authUser.id) {
        return;
      }
      _currentUser = null;
      _errorMessage = _friendlyAuthError(error);
    } finally {
      if (request == _profileRequest) {
        _isLoading = false;
        notifyListeners();
      }
    }
  }

  static final Set<String> _welcomeRequestedFor = <String>{};

  /// Asks the server for the welcome email. The server sends it only once per
  /// account, so this asks at most once per account each time the app runs.
  Future<void> _requestWelcomeEmail(String userId) async {
    if (!_welcomeRequestedFor.add(userId)) return;
    final token = _supabase.client.auth.currentSession?.accessToken;
    if (token == null) return;
    final base = ApiService.baseUrl;
    try {
      await http
          .post(
            Uri.parse('$base/api/customer-emails'),
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $token',
              'Origin': Uri.parse(base).origin,
            },
            body: jsonEncode({'action': 'welcome'}),
          )
          .timeout(const Duration(seconds: 15));
    } catch (_) {
      // The welcome is optional; a later run asks again.
      _welcomeRequestedFor.remove(userId);
    }
  }

  Future<void> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) async {
    await _runAuth<void>(() async {
      await _supabase.signInWithEmailPassword(
        email: email.trim(),
        password: password,
      );
      await reloadUserSession();
      if (_currentUser == null) {
        throw AuthException(_errorMessage ?? 'تعذر تحميل ملف العميل.');
      }
    }, fallbackMessage: 'تعذر تسجيل الدخول.');
  }

  Future<bool> signUpWithEmailAndPassword({
    required String email,
    required String password,
    required String fullName,
    required String phone,
    String address = '',
    String floor = '',
    String room = '',
  }) async {
    return _runAuth<bool>(() async {
      final response = await _supabase.signUpWithEmailPassword(
        email: email.trim(),
        password: password,
        data: {
          'full_name': fullName.trim(),
          'phone': phone.trim(),
          'ministry': address.trim(),
          'floor_number': floor.trim(),
          'room_number': room.trim(),
        },
        emailRedirectTo: authRedirectUrl,
      );

      // Supabase creates the public profile through the database trigger.
      // A missing session means email confirmation is required by project settings.
      if (response.session == null) return false;

      await reloadUserSession();
      if (_currentUser == null) {
        throw AuthException(_errorMessage ?? 'تعذر تحميل ملف العميل.');
      }
      return true;
    }, fallbackMessage: 'تعذر إنشاء الحساب.');
  }

  static const _openFailed =
      'لم نتمكن من فتح صفحة الدخول الآن. حاول مرة أخرى أو سجّل الدخول بالبريد الإلكتروني.';
  static const expiredProviderAttempt =
      'انتهت محاولة الدخول السابقة. اضغط زر Google مرة واحدة وأكمل الدخول في الصفحة التي تفتح.';
  static const appleUnavailable =
      'الدخول بحساب Apple سيتوفر قريبًا. يمكنك الآن الدخول بحساب Google أو بالبريد الإلكتروني.';

  /// Short technical code of the last failed Google or Apple launch, shown
  /// small under the error so a failing device can be diagnosed.
  String? lastLaunchDiagnostic;

  Future<void> signInWithGoogle() =>
      _signInWithProvider(OAuthProvider.google, 'Google');

  Future<void> signInWithApple() async {
    if (!await _providerEnabled('apple')) {
      _errorMessage = null;
      throw const AuthException(appleUnavailable);
    }
    await _signInWithProvider(OAuthProvider.apple, 'Apple');
  }

  /// Whether Apple sign-in is switched on in Supabase Auth, for showing the
  /// Apple button as available or as coming soon.
  Future<bool> isAppleEnabled() => _providerEnabled('apple', unknown: false);

  /// Whether the provider is switched on in Supabase Auth. [unknown] is the
  /// answer when the settings cannot be read.
  Future<bool> _providerEnabled(String provider, {bool unknown = true}) async {
    try {
      final response = await http
          .get(
            Uri.parse('${SupabaseService.supabaseUrl}/auth/v1/settings'),
            headers: {'apikey': SupabaseService.supabasePublishableKey},
          )
          .timeout(const Duration(seconds: 6));
      if (response.statusCode != 200) return unknown;
      final external = (jsonDecode(response.body) as Map)['external'];
      return external is Map ? external[provider] == true : unknown;
    } catch (_) {
      return unknown;
    }
  }

  Future<Uri?> _brandedGoogleAuthUri() async {
    try {
      final origin = kIsWeb ? Uri.base.origin : ApiService.baseUrl;
      final response = await http
          .get(Uri.parse('$origin/api/auth/google/status'))
          .timeout(const Duration(seconds: 4));
      if (response.statusCode != 200) return null;
      final body = jsonDecode(response.body);
      if (body is! Map || body['configured'] != true) return null;
      return Uri.parse('$origin/api/auth/google/start').replace(
        queryParameters: {'redirect_to': authRedirectUrl},
      );
    } catch (_) {
      return null;
    }
  }

  /// Opens the provider's page. Supabase's own helper forces an external
  /// browser for Google on Android, which fails on devices with no default
  /// browser (some emulators), so the URL is launched here with a fallback to
  /// the in-app browser tab.
  Future<void> _signInWithProvider(OAuthProvider provider, String name) async {
    lastLaunchDiagnostic = null;
    final steps = <String>[];
    await _runAuth<void>(() async {
      final Uri uri;
      try {
        final brandedUri = provider == OAuthProvider.google
            ? await _brandedGoogleAuthUri()
            : null;
        if (brandedUri != null) {
          uri = brandedUri;
        } else {
          final response = await _supabase.client.auth.getOAuthSignInUrl(
            provider: provider,
            redirectTo: authRedirectUrl,
          );
          uri = Uri.parse(response.url);
        }
      } catch (error) {
        lastLaunchDiagnostic = '${name[0]}-URL-${error.runtimeType}';
        rethrow;
      }
      if (kIsWeb) {
        // The provider page replaces the site and sends the browser back here.
        if (await launchUrl(uri, webOnlyWindowName: '_self')) return;
        throw const AuthException(_openFailed);
      }
      for (final (mode, tag) in const [
        (LaunchMode.externalApplication, 'EXT'),
        (LaunchMode.inAppBrowserView, 'TAB'),
        (LaunchMode.inAppWebView, 'WEB'),
      ]) {
        try {
          if (await launchUrl(uri, mode: mode)) return;
          steps.add('$tag-FALSE');
        } on PlatformException catch (error) {
          steps.add(
            '$tag-${error.code == 'ACTIVITY_NOT_FOUND' ? 'ANF' : error.code}',
          );
        } catch (error) {
          steps.add('$tag-${error.runtimeType}');
        }
      }
      lastLaunchDiagnostic = '${name[0]} ${steps.join(' ')}';
      debugPrint('$name sign-in launch failed: $lastLaunchDiagnostic');
      throw const AuthException(_openFailed);
    }, fallbackMessage: _openFailed);
  }

  Future<void> sendPasswordResetEmail(String email) async {
    await _runAuth<void>(() async {
      await _supabase.client.auth.resetPasswordForEmail(
        email.trim(),
        redirectTo: authRedirectUrl,
      );
    }, fallbackMessage: 'تعذر إرسال رابط استعادة كلمة المرور.');
  }

  Future<void> finishPasswordRecovery(String password) async {
    final owner = _recoveryOwner;
    if (owner == null || _supabase.currentUser?.id != owner) {
      throw const AuthException(
        'انتهت جلسة استعادة كلمة المرور. اطلب رابطًا جديدًا.',
      );
    }
    await _runAuth<void>(() async {
      final result = await _supabase.client.auth.updateUser(
        UserAttributes(password: password),
      );
      if (result.user?.id != owner || _supabase.currentUser?.id != owner) {
        throw const AuthException('تعذر تأكيد تحديث كلمة المرور.');
      }
      _recoveryOwner = null;
      await reloadUserSession();
    }, fallbackMessage: 'تعذر تحديث كلمة المرور.');
  }

  Future<void> cancelPasswordRecovery() async {
    final owner = _recoveryOwner;
    if (owner != null && _supabase.currentUser?.id == owner) {
      await _supabase.client.auth.signOut(scope: SignOutScope.local);
    }
  }

  Future<void> updateCustomerProfile({
    required String fullName,
    required String phone,
    String? ministry,
    String? floorNumber,
    String? roomNumber,
  }) async {
    final user = _supabase.currentUser;
    if (user == null) throw const AuthException('سجّل الدخول أولاً.');

    await _runAuth<void>(() async {
      await _supabase.updateProfile(user.id, {
        'full_name': fullName.trim(),
        'phone': phone.trim(),
        if (ministry != null) 'ministry': ministry.trim(),
        if (floorNumber != null) 'floor_number': floorNumber.trim(),
        if (roomNumber != null) 'room_number': roomNumber.trim(),
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      });
      await reloadUserSession();
    }, fallbackMessage: 'تعذر تحديث بيانات الحساب.');
  }

  Future<void> saveDeliveryLocation(String address) async {
    final user = _supabase.currentUser;
    if (user == null) return;
    final profileAddress = address.length > 120
        ? address.substring(0, 120)
        : address;
    await _supabase.updateProfile(user.id, {'ministry': profileAddress});
    if (_currentUser?.id == user.id && _supabase.currentUser?.id == user.id) {
      _currentUser = _currentUser!.copyWith(ministryName: profileAddress);
      notifyListeners();
    }
  }

  Future<void> signOut() async {
    final owner = _supabase.currentUser?.id;
    try {
      await NotificationService.instance.unregisterCurrentDeviceToken();
    } catch (error) {
      debugPrint('FCM token unregister notice: $error');
    }
    if (_supabase.currentUser?.id != owner) return;
    await _supabase.signOut();
    if (_supabase.currentUser?.id != null &&
        _supabase.currentUser?.id != owner) {
      return;
    }
    _currentUser = null;
    _errorMessage = null;
    notifyListeners();
    unawaited(NotificationService.instance.rejoinGuestAfterSignOut());
  }

  void updateAvatarUrl(String url) {
    if (_currentUser == null) return;
    _currentUser = _currentUser!.copyWith(avatarUrl: url);
    notifyListeners();
  }

  Future<T> _runAuth<T>(
    Future<T> Function() action, {
    required String fallbackMessage,
  }) async {
    try {
      _isLoading = true;
      _errorMessage = null;
      notifyListeners();
      return await action();
    } catch (error) {
      _errorMessage = _friendlyAuthError(
        error,
        fallbackMessage: fallbackMessage,
      );
      throw AuthException(_errorMessage!);
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  String _friendlyAuthError(
    Object error, {
    String fallbackMessage = 'فشلت عملية المصادقة.',
  }) {
    final message = error.toString().toLowerCase();
    if (message.contains('invalid login credentials') ||
        message.contains('invalid_credentials')) {
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    }
    if (message.contains('user already registered') ||
        message.contains('email_exists')) {
      return 'هذا البريد الإلكتروني مسجل بالفعل.';
    }
    if (message.contains('password should be at least') ||
        message.contains('weak_password')) {
      return 'كلمة المرور ضعيفة. أدخل 6 خانات على الأقل.';
    }
    if (message.contains('email not confirmed')) {
      return 'أكد بريدك الإلكتروني من الرسالة التي أرسلناها ثم حاول الدخول.';
    }
    // A Google or Apple return that belongs to an older attempt, e.g. a
    // second tap on the button or an old browser tab finished later.
    if (message.contains('code challenge') ||
        message.contains('code verifier') ||
        message.contains('bad_code_verifier') ||
        message.contains('flow_state') ||
        message.contains('flow state')) {
      return expiredProviderAttempt;
    }
    if (message.contains('redirect') ||
        message.contains('provider is not enabled')) {
      return _openFailed;
    }
    if (error is AuthException) return error.message;
    return fallbackMessage;
  }

  @override
  void dispose() {
    _authSubscription?.cancel();
    super.dispose();
  }
}
