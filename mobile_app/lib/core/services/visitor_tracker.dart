import 'dart:convert';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import 'api_service.dart';

/// Records one anonymous daily visit per device/browser to `/api/visitors`
/// with the platform (`web`, `android`, `ios`) and optional UTM source.
class VisitorTracker {
  const VisitorTracker._();

  static const _idKey = 'sangoub_visitor_id_v1';
  static const _dayKey = 'sangoub_visitor_day_v1';
  static const _uuid = Uuid();

  static int _lastWeekdayOfMonth(int year, int month, int weekday) {
    final nextMonth = month == 12
        ? DateTime.utc(year + 1, 1, 1)
        : DateTime.utc(year, month + 1, 1);
    var day = nextMonth.subtract(const Duration(days: 1));
    while (day.weekday != weekday) {
      day = day.subtract(const Duration(days: 1));
    }
    return day.day;
  }

  /// Returns `YYYY-MM-DD` in `Africa/Cairo` (UTC+2 standard, UTC+3 during
  /// Egypt DST: last Friday of April 00:00 to last Thursday of October 24:00).
  static String cairoDay([DateTime? now]) {
    final utc = (now ?? DateTime.now()).toUtc();
    final dstStartDay = _lastWeekdayOfMonth(utc.year, 4, DateTime.friday);
    final dstEndDay = _lastWeekdayOfMonth(utc.year, 10, DateTime.thursday);
    final dstStartUtc = DateTime.utc(utc.year, 4, dstStartDay - 1, 22);
    final dstEndUtc = DateTime.utc(utc.year, 10, dstEndDay, 21);
    final isDst = !utc.isBefore(dstStartUtc) && utc.isBefore(dstEndUtc);
    final cairo = utc.add(Duration(hours: isDst ? 3 : 2));
    final y = cairo.year.toString().padLeft(4, '0');
    final m = cairo.month.toString().padLeft(2, '0');
    final d = cairo.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  /// Maps `utm_source` to one of the analytics channels accepted by the server.
  static String classifySource(Uri uri) {
    final raw = (uri.queryParameters['utm_source'] ?? '').trim().toLowerCase();
    if (raw.isEmpty) return 'direct';
    if (raw == 'facebook' || raw == 'fb') return 'facebook';
    if (raw == 'whatsapp' || raw == 'wa') return 'whatsapp';
    if (raw == 'instagram' || raw == 'ig') return 'instagram';
    if (raw == 'tiktok' || raw == 'tt') return 'tiktok';
    if (raw == 'telegram' || raw == 'tg') return 'telegram';
    if (raw == 'youtube' || raw == 'yt') return 'youtube';
    if (raw == 'qr' || raw == 'flyer' || raw == 'print' || raw == 'event') {
      return 'qr';
    }
    if (raw == 'google' || raw == 'bing' || raw == 'search') return 'search';
    return 'other';
  }

  static String detectPlatform() {
    if (kIsWeb) return 'web';
    if (Platform.isIOS) return 'ios';
    if (Platform.isAndroid) return 'android';
    return 'web';
  }

  static Future<bool> recordDailyVisit({
    SharedPreferences? preferences,
    http.Client? client,
    Uri? webUri,
    DateTime? now,
    String? platformOverride,
    bool allowInTest = false,
  }) async {
    if (!allowInTest &&
        !kIsWeb &&
        Platform.environment.containsKey('FLUTTER_TEST')) {
      return false;
    }
    try {
      final prefs = preferences ?? await SharedPreferences.getInstance();
      final today = cairoDay(now);
      if (prefs.getString(_dayKey) == today) return true;

      var visitorId = prefs.getString(_idKey) ?? '';
      final uuidRe = RegExp(
        r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
        caseSensitive: false,
      );
      if (!uuidRe.hasMatch(visitorId)) {
        visitorId = _uuid.v4();
        await prefs.setString(_idKey, visitorId);
      }

      final platform = platformOverride ?? detectPlatform();
      final activeUri = webUri ?? (kIsWeb ? Uri.base : null);
      final source = activeUri != null ? classifySource(activeUri) : 'direct';
      final origin = kIsWeb ? Uri.base.origin : ApiService.baseUrl;
      final endpoint = Uri.parse('$origin/api/visitors');

      final headers = <String, String>{
        'Content-Type': 'application/json',
        if (platform != 'web') 'x-sangoub-app': platform,
      };
      final body = jsonEncode({
        'visitorId': visitorId,
        'source': source,
        'platform': platform,
      });

      final ownsClient = client == null;
      final httpClient = client ?? http.Client();
      try {
        final response = await httpClient
            .post(endpoint, headers: headers, body: body)
            .timeout(const Duration(seconds: 5));
        if (response.statusCode == 200) {
          await prefs.setString(_dayKey, today);
          return true;
        }
        return false;
      } finally {
        if (ownsClient) httpClient.close();
      }
    } catch (_) {
      return false;
    }
  }
}
