import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../models/user_model.dart';
import 'secure_session_storage.dart';

class SupabaseService {
  static final SupabaseService _instance = SupabaseService._internal();
  factory SupabaseService() => _instance;
  SupabaseService._internal();

  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'https://tvnsqatkaqyubeznhnmu.supabase.co',
  );
  static const String supabasePublishableKey = String.fromEnvironment(
    'SUPABASE_PUBLISHABLE_KEY',
    defaultValue: 'sb_publishable_9ORqYV9HK0AbacKtYSRZiA_K7hcJ4yI',
  );

  SupabaseClient get client => Supabase.instance.client;

  static Future<void> initialize({String? url, String? publishableKey}) async {
    final projectUrl = url ?? supabaseUrl;
    await Supabase.initialize(
      url: projectUrl,
      publishableKey: publishableKey ?? supabasePublishableKey,
      authOptions: FlutterAuthClientOptions(
        localStorage: SecureSessionStorage(
          persistSessionKey: SecureSessionStorage.keyForUrl(projectUrl),
        ),
        pkceAsyncStorage: ResilientPkceStorage(),
      ),
    );
    if (kIsWeb &&
        Supabase.instance.client.auth.currentSession == null &&
        Uri.base.fragment.contains('refresh_token=')) {
      final params = Uri.splitQueryString(Uri.base.fragment);
      final refreshToken = params['refresh_token'];
      if (refreshToken != null && refreshToken.isNotEmpty) {
        try {
          await Supabase.instance.client.auth.setSession(refreshToken);
        } catch (_) {}
      }
    }
  }

  User? get currentUser => client.auth.currentUser;
  bool get isAuthenticated => currentUser != null;

  static String? _nonEmpty(Object? value) {
    final text = value?.toString().trim() ?? '';
    return text.isEmpty ? null : text;
  }

  Future<UserModel?> getUserProfile(String uid) async {
    if (client.auth.currentUser?.id != uid) {
      throw const AuthException('غير مصرح بقراءة ملف هذا الحساب.');
    }

    final data = await client
        .from('profiles')
        .select()
        .eq('id', uid)
        .maybeSingle();
    if (data == null) return null;
    if (client.auth.currentUser?.id != uid) {
      throw const AuthException('تغيّر الحساب. أعد المحاولة.');
    }

    final authUser = client.auth.currentUser!;
    final metadata = authUser.userMetadata ?? const <String, dynamic>{};
    String profileText(String key, String metadataKey) =>
        (data[key] ?? metadata[metadataKey] ?? '').toString();

    return UserModel(
      id: uid,
      name: profileText('full_name', 'full_name').trim().isEmpty
          ? 'مستخدم جديد'
          : profileText('full_name', 'full_name').trim(),
      phone: profileText('phone', 'phone'),
      email: (authUser.email ?? data['email'] ?? '').toString(),
      role: UserRoleExtension.fromString(data['role']?.toString()),
      ministryName: profileText('ministry', 'ministry'),
      floor: profileText('floor_number', 'floor_number'),
      officeNumber: profileText('room_number', 'room_number'),
      walletBalance: (data['wallet_balance'] as num?)?.toDouble() ?? 0,
      storeId: _nonEmpty(data['store_id']),
      courierStatus: data['courier_status']?.toString(),
      // A removed photo hides only the one the sign-in provider keeps, not one
      // saved on the profile since.
      avatarUrl:
          _nonEmpty(data['avatar_url']) ??
          (metadata['avatar_removed'] == true
              ? null
              : _nonEmpty(metadata['avatar_url'])),
    );
  }

  Future<void> updateProfile(String uid, Map<String, dynamic> updates) async {
    if (client.auth.currentUser?.id != uid) {
      throw const AuthException('غير مصرح بتحديث ملف هذا الحساب.');
    }
    final rows = await client
        .from('profiles')
        .update(updates)
        .eq('id', uid)
        .select('id');
    if (client.auth.currentUser?.id != uid || rows.length != 1) {
      throw const AuthException('لم يؤكد الخادم حفظ ملف الحساب. أعد المحاولة.');
    }
  }

  Future<AuthResponse> signInWithEmailPassword({
    required String email,
    required String password,
  }) => client.auth.signInWithPassword(email: email, password: password);

  Future<AuthResponse> signUpWithEmailPassword({
    required String email,
    required String password,
    Map<String, dynamic>? data,
    String? emailRedirectTo,
  }) => client.auth.signUp(
    email: email,
    password: password,
    data: data,
    emailRedirectTo: emailRedirectTo,
  );

  Future<void> signOut() => client.auth.signOut();
}
