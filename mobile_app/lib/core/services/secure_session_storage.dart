import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// Minimal key-value store, so the session logic can be tested without the
/// platform keystore.
abstract class SecureKeyValue {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// Android Keystore (AES-GCM with an RSA-wrapped key) and the iOS Keychain,
/// readable after the first unlock and never synced or restored to another
/// device.
class PlatformSecureKeyValue implements SecureKeyValue {
  PlatformSecureKeyValue([FlutterSecureStorage? storage])
    : _storage =
          storage ??
          const FlutterSecureStorage(
            aOptions: AndroidOptions(),
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
          );

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// Keeps the Supabase session (access and refresh tokens) in secure storage
/// instead of plain SharedPreferences. A session saved by an earlier app
/// version moves over on first launch, so updating does not sign anyone out.
///
/// If secure storage is unavailable, the session lives in memory for this
/// launch only: the tokens are never written to plain storage as a fallback.
class SecureSessionStorage extends LocalStorage {
  SecureSessionStorage({
    required this.persistSessionKey,
    SecureKeyValue? secure,
    Future<SharedPreferences> Function()? legacyPreferences,
  }) : _secure = secure ?? PlatformSecureKeyValue(),
       _legacyPreferences = legacyPreferences ?? SharedPreferences.getInstance;

  /// The key supabase_flutter uses for a project: `sb-<ref>-auth-token`.
  static String keyForUrl(String supabaseUrl) =>
      'sb-${Uri.parse(supabaseUrl).host.split('.').first}-auth-token';

  final String persistSessionKey;
  final SecureKeyValue _secure;
  final Future<SharedPreferences> Function() _legacyPreferences;

  String? _session;
  bool _secureAvailable = true;

  @override
  Future<void> initialize() async {
    try {
      _session = await _secure.read(persistSessionKey);
    } on PlatformException {
      _secureAvailable = false;
    }
    await _moveLegacySession();
  }

  Future<void> _moveLegacySession() async {
    SharedPreferences preferences;
    try {
      preferences = await _legacyPreferences();
    } catch (_) {
      return;
    }
    final legacy = preferences.getString(persistSessionKey);
    if (legacy == null) return;
    if (_session == null) {
      _session = legacy;
      await _writeSecure(legacy);
    }
    // The plain copy goes either way: it must not outlive the move.
    await preferences.remove(persistSessionKey);
  }

  Future<void> _writeSecure(String value) async {
    if (!_secureAvailable) return;
    try {
      await _secure.write(persistSessionKey, value);
    } on PlatformException {
      _secureAvailable = false;
    }
  }

  @override
  Future<bool> hasAccessToken() async => _session != null;

  @override
  Future<String?> accessToken() async => _session;

  @override
  Future<void> persistSession(String persistSessionString) async {
    _session = persistSessionString;
    await _writeSecure(persistSessionString);
  }

  @override
  Future<void> removePersistedSession() async {
    _session = null;
    if (_secureAvailable) {
      try {
        await _secure.delete(persistSessionKey);
      } on PlatformException {
        _secureAvailable = false;
      }
    }
    try {
      await (await _legacyPreferences()).remove(persistSessionKey);
    } catch (_) {
      // Nothing left to remove when preferences are unavailable.
    }
  }
}

/// Holds the short-lived PKCE code verifier used by Google and Apple sign-in.
/// It is written to secure storage so the flow survives the app being closed
/// while the browser is open, and kept in memory as well, so a device whose
/// storage plugin fails can still open the sign-in page.
class ResilientPkceStorage extends GotrueAsyncStorage {
  ResilientPkceStorage({SecureKeyValue? secure})
    : _secure = secure ?? PlatformSecureKeyValue();

  final SecureKeyValue _secure;
  final Map<String, String> _memory = {};

  @override
  Future<String?> getItem({required String key}) async {
    final cached = _memory[key];
    if (cached != null) return cached;
    try {
      return await _secure.read(key);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> setItem({required String key, required String value}) async {
    _memory[key] = value;
    try {
      await _secure.write(key, value);
    } catch (_) {}
  }

  @override
  Future<void> removeItem({required String key}) async {
    _memory.remove(key);
    try {
      await _secure.delete(key);
    } catch (_) {}
  }
}
