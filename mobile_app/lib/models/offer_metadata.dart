import 'dart:convert';

import 'package:timezone/data/latest.dart' as zone_data;
import 'package:timezone/timezone.dart' as tz;

final _cairo = (() {
  zone_data.initializeTimeZones();
  return tz.getLocation('Africa/Cairo');
})();

final _dateOnly = RegExp(r'^\d{4}-\d{2}-\d{2}$');

DateTime? parseOfferBoundary(Object? value, {bool end = false}) {
  if (value is! String) return null;
  final date = DateTime.tryParse(value);
  if (date == null || !_dateOnly.hasMatch(value)) return date;
  return tz.TZDateTime(_cairo, date.year, date.month, date.day + (end ? 1 : 0));
}

({String title, Map<String, dynamic> metadata}) decodeOfferTitle(String raw) {
  const prefix = '[[SNG_OFFER:';
  final marker = raw.indexOf(prefix);
  if (marker < 0) return (title: raw.trim(), metadata: const {});

  final title = raw.substring(0, marker).trim();
  final start = marker + prefix.length;
  final end = raw.lastIndexOf(']]');
  if (end >= start) {
    try {
      final decoded = jsonDecode(raw.substring(start, end));
      if (decoded is Map<String, dynamic>) {
        return (title: title, metadata: decoded);
      }
    } on FormatException {
      // Retain the display title even when the stored metadata is malformed.
    }
  }
  return (title: title, metadata: const {});
}
