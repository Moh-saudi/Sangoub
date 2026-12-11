import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/secure_session_storage.dart';

class _BrokenSecure implements SecureKeyValue {
  @override
  Future<String?> read(String key) async => throw StateError('no keystore');
  @override
  Future<void> write(String key, String value) async =>
      throw StateError('no keystore');
  @override
  Future<void> delete(String key) async => throw StateError('no keystore');
}

void main() {
  test(
    'the sign-in verifier survives a device whose secure storage fails',
    () async {
      final storage = ResilientPkceStorage(secure: _BrokenSecure());
      await storage.setItem(key: 'verifier', value: 'abc/signedIn');
      expect(await storage.getItem(key: 'verifier'), 'abc/signedIn');
      await storage.removeItem(key: 'verifier');
      expect(await storage.getItem(key: 'verifier'), isNull);
    },
  );
}
