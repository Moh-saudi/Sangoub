import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/visitor_tracker.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('classifySource maps known UTM parameters cleanly', () {
    final cases = <String, String>{
      'https://sangoub.el7lm.com/': 'direct',
      'https://sangoub.el7lm.com/?utm_source=facebook': 'facebook',
      'https://sangoub.el7lm.com/?utm_source=fb': 'facebook',
      'https://sangoub.el7lm.com/?utm_source=wa': 'whatsapp',
      'https://sangoub.el7lm.com/?utm_source=instagram': 'instagram',
      'https://sangoub.el7lm.com/?utm_source=tiktok': 'tiktok',
      'https://sangoub.el7lm.com/?utm_source=telegram': 'telegram',
      'https://sangoub.el7lm.com/?utm_source=youtube': 'youtube',
      'https://sangoub.el7lm.com/?utm_source=qr': 'qr',
      'https://sangoub.el7lm.com/?utm_source=event': 'qr',
      'https://sangoub.el7lm.com/?utm_source=flyer': 'qr',
      'https://sangoub.el7lm.com/?utm_source=google': 'search',
      'https://sangoub.el7lm.com/?utm_source=partner_xyz': 'other',
    };
    for (final entry in cases.entries) {
      expect(
        VisitorTracker.classifySource(Uri.parse(entry.key)),
        entry.value,
        reason: entry.key,
      );
    }
  });

  test('cairoDay respects Africa/Cairo winter and summer offsets', () {
    expect(
      VisitorTracker.cairoDay(DateTime.utc(2026, 12, 30, 22, 30)),
      '2026-12-31',
    );
    expect(
      VisitorTracker.cairoDay(DateTime.utc(2026, 12, 30, 21, 30)),
      '2026-12-30',
    );
    expect(
      VisitorTracker.cairoDay(DateTime.utc(2026, 6, 15, 21, 30)),
      '2026-06-16',
    );
  });

  test(
    'recordDailyVisit sends once per Cairo day, reuses UUIDv4, and retries after failure',
    () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final calls = <http.Request>[];
      var nextStatus = 500;

      final client = MockClient((request) async {
        calls.add(request);
        return http.Response('{"ok":true}', nextStatus);
      });

      final now = DateTime.utc(2026, 12, 30, 12, 0);
      final webUri = Uri.parse('https://sangoub.el7lm.com/?utm_source=tiktok');

      // First call fails -> should return false and NOT mark day recorded.
      final first = await VisitorTracker.recordDailyVisit(
        preferences: prefs,
        client: client,
        webUri: webUri,
        now: now,
        platformOverride: 'ios',
        allowInTest: true,
      );
      expect(first, isFalse);
      expect(calls.length, 1);

      final firstBody = jsonDecode(calls[0].body) as Map<String, dynamic>;
      expect(firstBody['source'], 'tiktok');
      expect(firstBody['platform'], 'ios');
      expect(calls[0].headers['x-sangoub-app'], 'ios');
      final savedId = firstBody['visitorId'] as String;
      expect(savedId, isNotEmpty);

      // Second call succeeds -> marks day recorded and reuses same visitorId.
      nextStatus = 200;
      final second = await VisitorTracker.recordDailyVisit(
        preferences: prefs,
        client: client,
        webUri: webUri,
        now: now,
        platformOverride: 'ios',
        allowInTest: true,
      );
      expect(second, isTrue);
      expect(calls.length, 2);
      final secondBody = jsonDecode(calls[1].body) as Map<String, dynamic>;
      expect(secondBody['visitorId'], savedId);

      // Third call same day -> skipped without network call.
      final third = await VisitorTracker.recordDailyVisit(
        preferences: prefs,
        client: client,
        webUri: webUri,
        now: now,
        platformOverride: 'ios',
        allowInTest: true,
      );
      expect(third, isTrue);
      expect(calls.length, 2);
    },
  );
}
