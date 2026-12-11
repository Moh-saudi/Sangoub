import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/volt_service.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

void main() {
  final supabase = SupabaseClient('https://example.supabase.co', 'anon');

  test('guests get a courier count and ETA without a session', () async {
    late http.Request sent;
    final service = VoltService(
      supabase: supabase,
      httpClient: MockClient((request) async {
        sent = request;
        return http.Response(
          jsonEncode({
            'count': 3,
            'nearestEtaMinutes': 5,
            'dispatchEnabled': true,
          }),
          200,
        );
      }),
    );
    final summary = await service.nearbySummary(30.12, 31.73);
    expect(summary?.count, 3);
    expect(summary?.nearestEtaMinutes, 5);
    expect(summary?.dispatchEnabled, isTrue);
    expect(sent.headers.containsKey('Authorization'), isFalse);
    expect(jsonDecode(sent.body), {
      'action': 'volt-nearby-summary',
      'latitude': 30.12,
      'longitude': 31.73,
    });
  });

  test('a throttled or failed summary reads as unknown', () async {
    final service = VoltService(
      supabase: supabase,
      httpClient: MockClient(
        (_) async => http.Response('{"error":"slow down"}', 429),
      ),
    );
    expect(await service.nearbySummary(30.12, 31.73), isNull);
  });
}
