import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:sangoub_customer_app/core/services/customer_account_service.dart';
import 'package:sangoub_customer_app/models/account_resources.dart';
import 'package:sangoub_customer_app/firebase_options.dart';

http.Response _json(String body, int status) => http.Response(
  body,
  status,
  headers: const {'content-type': 'application/json'},
);

void main() {
  const owner = '11111111-1111-4111-8111-111111111111';
  SupabaseClient client(Future<http.Response> Function(http.Request) handle) =>
      SupabaseClient(
        'https://unit.invalid',
        'unit-public-key',
        httpClient: MockClient((request) async {
          final response = await handle(request);
          return http.Response.bytes(
            response.bodyBytes,
            response.statusCode,
            headers: response.headers,
            request: request,
          );
        }),
      );
  test(
    'coupons exclude future, expired and exhausted data without inventing offers',
    () {
      final now = DateTime.utc(2026, 11, 20);
      final row = <String, dynamic>{
        'code': 'unit',
        'value': 10,
        'discount_type': 'percent',
        'min_order': 50,
      };
      expect(
        CustomerCoupon.activeRow(row, now)?.summary,
        'كود UNIT متاح (10%)',
      );
      for (final change in [
        {'starts_at': '2026-11-21T00:00:00Z'},
        {'expires_at': now.toIso8601String()},
        {'max_uses': 2, 'used_count': 2},
        {'value': 0},
        {'code': ''},
      ]) {
        expect(CustomerCoupon.activeRow({...row, ...change}, now), isNull);
      }
    },
  );
  test(
    'invalid card identifiers and expired dates are rejected before any request',
    () async {
      final db = client((_) async => throw StateError('Unexpected request'));
      final service = CustomerAccountService(
        client: db,
        currentOwner: () => owner,
      );
      for (final (last4, brand) in [
        ('4111111111111111', 'visa'),
        ('12', 'visa'),
        ('1111', 'unknown'),
      ]) {
        await expectLater(
          service.addCard(
            last4: last4,
            brand: brand,
            holder: 'UNIT TEST',
            month: '12',
            year: '29',
          ),
          throwsArgumentError,
        );
      }
      await db.dispose();
      expect(
        CustomerSavedCard.validExpiry('11', '26', DateTime(2026, 11, 20)),
        isTrue,
      );
      expect(
        CustomerSavedCard.validExpiry('10', '26', DateTime(2026, 11, 20)),
        isFalse,
      );
      expect(
        CustomerSavedCard.validExpiry('13', '28', DateTime(2026, 11, 20)),
        isFalse,
      );
    },
  );
  test(
    'saving a card sends only identification metadata and scopes all reads to its owner',
    () async {
      final requests = <http.Request>[];
      final db = client((request) async {
        requests.add(request);
        expect(request.url.path, '/rest/v1/user_saved_cards');
        if (request.method == 'GET') {
          expect(request.url.queryParameters['user_id'], 'eq.$owner');
          return _json('[]', 200);
        }
        final payload = jsonDecode(request.body) as Map;
        expect(payload.keys.toSet(), {
          'id',
          'user_id',
          'cardholder_name',
          'brand',
          'last4',
          'expiry_month',
          'expiry_year',
          'is_default',
        });
        expect(payload['user_id'], owner);
        expect(payload['last4'], '1111');
        expect(payload['is_default'], false);
        expect(request.body, isNot(contains('4111111111111111')));
        expect(payload['brand'], 'visa');
        return _json('[{"id":"unit-card"}]', 201);
      });
      final service = CustomerAccountService(
        client: db,
        currentOwner: () => owner,
      );
      await service.addCard(
        last4: '1111',
        brand: 'visa',
        holder: 'UNIT TEST',
        month: '12',
        year: '29',
      );
      expect(requests.map((request) => request.method), ['GET', 'POST']);
      await db.dispose();
    },
  );
  test(
    'an account change during a read drops its result and cannot issue a write for the new account',
    () async {
      String? current = owner;
      final pending = Completer<http.Response>();
      var writes = 0;
      final db = client((request) async {
        if (request.method != 'GET') writes++;
        return pending.future;
      });
      final service = CustomerAccountService(
        client: db,
        currentOwner: () => current,
      );
      final future = service.addCard(
        last4: '1111',
        brand: 'visa',
        holder: 'UNIT TEST',
        month: '12',
        year: '29',
      );
      final rejected = expectLater(future, throwsStateError);
      current = '22222222-2222-4222-8222-222222222222';
      pending.complete(_json('[]', 200));
      await rejected;
      expect(writes, 0);
      await db.dispose();
    },
  );
  test(
    'choosing default on add updates the new owned card without transmitting PAN or CVV',
    () async {
      var inserted = false;
      final patches = <http.Request>[];
      final db = client((request) async {
        if (request.method == 'GET') {
          return _json(
            jsonEncode([
              {'id': 'old-card', 'is_default': true},
              if (inserted) {'id': 'new-card', 'is_default': false},
            ]),
            200,
          );
        }
        if (request.method == 'POST') {
          expect(request.body, isNot(contains('4111111111111111')));
          expect(request.body, isNot(contains('cvv')));
          inserted = true;
          return _json('[{"id":"new-card"}]', 201);
        }
        patches.add(request);
        expect(request.url.queryParameters['user_id'], 'eq.$owner');
        return _json('[{"id":"new-card"}]', 200);
      });
      final service = CustomerAccountService(
        client: db,
        currentOwner: () => owner,
      );
      await service.addCard(
        last4: '1111',
        brand: 'visa',
        holder: 'ISOLATED TEST',
        month: '12',
        year: '29',
        setAsDefault: true,
      );
      expect(patches.length, 2);
      expect(patches.last.url.queryParameters['id'], 'eq.new-card');
      expect(jsonDecode(patches.last.body)['is_default'], true);
      await db.dispose();
    },
  );
  test('a missing card row never reports successful deletion', () async {
    final db = client((request) async {
      expect(request.method, 'DELETE');
      expect(request.url.queryParameters['user_id'], 'eq.$owner');
      expect(request.url.queryParameters['id'], 'eq.unit-card');
      return _json('[]', 200);
    });
    await expectLater(
      CustomerAccountService(
        client: db,
        currentOwner: () => owner,
      ).removeCard('unit-card'),
      throwsStateError,
    );
    await db.dispose();
  });
  test(
    'failure to select a default card restores the previous choice and never reports success',
    () async {
      var previousDefault = true;
      final db = client((request) async {
        expect(request.url.queryParameters['user_id'], 'eq.$owner');
        if (request.method == 'GET') {
          return _json(
            jsonEncode([
              {'id': 'old-card', 'is_default': true},
              {'id': 'new-card', 'is_default': false},
            ]),
            200,
          );
        }
        final body = jsonDecode(request.body) as Map;
        final target = request.url.queryParameters['id'];
        if (target == null) {
          previousDefault = body['is_default'] == true;
          return _json('', 204);
        }
        if (target == 'eq.new-card') return _json('[]', 200);
        expect(target, 'eq.old-card');
        previousDefault = body['is_default'] == true;
        return _json('', 204);
      });
      const selected = CustomerSavedCard(
        id: 'new-card',
        holder: '',
        brand: 'card',
        last4: '1111',
        month: '12',
        year: '29',
        isDefault: false,
      );
      await expectLater(
        CustomerAccountService(
          client: db,
          currentOwner: () => owner,
        ).makeDefault(selected),
        throwsStateError,
      );
      expect(previousDefault, isTrue);
      await db.dispose();
    },
  );
  test(
    'partner creation uses the existing native origin contract and requires server acknowledgement',
    () async {
      var calls = 0;
      final transport = MockClient((request) async {
        calls++;
        expect(request.headers['Origin'], request.url.origin);
        final body = jsonDecode(request.body) as Map;
        expect(body['branchesCount'], '1');
        expect(body['locationInCapital'], 'العاصمة الإدارية');
        expect(body['notes'], '');
        expect(body['id'], 'partner-local-retry');
        return _json(calls == 1 ? '{}' : '{"ok":true}', 200);
      });
      final service = CustomerAccountService(transport: transport);
      await expectLater(
        service.submitPartner({}, requestId: 'partner-local-retry'),
        throwsStateError,
      );
      await service.submitPartner({}, requestId: 'partner-local-retry');
      transport.close();
    },
  );
  test(
    'the iOS configuration uses its registered Apple identity, resource and push entitlement',
    () {
      final plist = File(
        'ios/Runner/GoogleService-Info.plist',
      ).readAsStringSync();
      String value(String key) => RegExp(
        '<key>$key</key>\\s*<string>([^<]+)</string>',
      ).firstMatch(plist)!.group(1)!;
      expect(DefaultFirebaseOptions.ios.appId, contains(':ios:'));
      expect(DefaultFirebaseOptions.ios.appId, value('GOOGLE_APP_ID'));
      expect(DefaultFirebaseOptions.ios.iosBundleId, value('BUNDLE_ID'));
      final pbx = File(
        'ios/Runner.xcodeproj/project.pbxproj',
      ).readAsStringSync();
      expect(
        RegExp(
          'PRODUCT_BUNDLE_IDENTIFIER = com.el7lm.sangoub;',
        ).allMatches(pbx).length,
        3,
      );
      expect(
        RegExp(
          'CODE_SIGN_ENTITLEMENTS = Runner/Runner.entitlements;',
        ).allMatches(pbx).length,
        3,
      );
      expect(
        RegExp('GoogleService-Info.plist in Resources').allMatches(pbx).length,
        2,
      );
      expect(
        File('ios/Runner/Info.plist').readAsStringSync(),
        contains('<string>remote-notification</string>'),
      );
      expect(
        File('ios/Runner/Runner.entitlements').readAsStringSync(),
        contains('<key>aps-environment</key>'),
      );
    },
  );
}
