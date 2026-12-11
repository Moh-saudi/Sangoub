import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/secure_session_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _MemorySecure implements SecureKeyValue {
  final values = <String, String>{};
  bool broken = false;

  void _check() {
    if (broken) throw PlatformException(code: 'keystore');
  }

  @override
  Future<String?> read(String key) async {
    _check();
    return values[key];
  }

  @override
  Future<void> write(String key, String value) async {
    _check();
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    _check();
    values.remove(key);
  }
}

const _key = 'sb-tvnsqatkaqyubeznhnmu-auth-token';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('key matches the supabase_flutter default for the project', () {
    expect(
      SecureSessionStorage.keyForUrl(
        'https://tvnsqatkaqyubeznhnmu.supabase.co',
      ),
      _key,
    );
  });

  test(
    'moves a plain session into secure storage and deletes the copy',
    () async {
      SharedPreferences.setMockInitialValues({_key: '{"session":1}'});
      final secure = _MemorySecure();
      final storage = SecureSessionStorage(
        persistSessionKey: _key,
        secure: secure,
      );
      await storage.initialize();

      expect(await storage.accessToken(), '{"session":1}');
      expect(secure.values[_key], '{"session":1}');
      final preferences = await SharedPreferences.getInstance();
      expect(preferences.containsKey(_key), isFalse);
    },
  );

  test('a newer secure session wins over a stale plain copy', () async {
    SharedPreferences.setMockInitialValues({_key: 'old'});
    final secure = _MemorySecure()..values[_key] = 'new';
    final storage = SecureSessionStorage(
      persistSessionKey: _key,
      secure: secure,
    );
    await storage.initialize();

    expect(await storage.accessToken(), 'new');
    expect((await SharedPreferences.getInstance()).containsKey(_key), isFalse);
  });

  test('persists, then removes on sign-out', () async {
    SharedPreferences.setMockInitialValues({});
    final secure = _MemorySecure();
    final storage = SecureSessionStorage(
      persistSessionKey: _key,
      secure: secure,
    );
    await storage.initialize();
    expect(await storage.hasAccessToken(), isFalse);

    await storage.persistSession('token');
    expect(secure.values[_key], 'token');
    expect(await storage.hasAccessToken(), isTrue);

    await storage.removePersistedSession();
    expect(secure.values, isEmpty);
    expect(await storage.accessToken(), isNull);
  });

  test(
    'without a keystore the session stays in memory, never in plain storage',
    () async {
      SharedPreferences.setMockInitialValues({});
      final secure = _MemorySecure()..broken = true;
      final storage = SecureSessionStorage(
        persistSessionKey: _key,
        secure: secure,
      );
      await storage.initialize();
      await storage.persistSession('token');

      expect(await storage.accessToken(), 'token');
      final preferences = await SharedPreferences.getInstance();
      expect(preferences.getKeys(), isEmpty);
    },
  );
}
