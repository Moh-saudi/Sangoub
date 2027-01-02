import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// The look of the app is written once, in `lib/design`. A moved screen may
/// not write a size, a colour or a popup of its own, and the screens that
/// were not moved yet may not add any: their counts only go down.
void main() {
  final patterns = {
    'a colour': RegExp(r'\bColor\(0x|\bColors\.(?!transparent)'),
    'a text size': RegExp(r'\bfontSize:|GoogleFonts\.|\bTextStyle\('),
    'a corner': RegExp(r'(BorderRadius|Radius)\.circular\('),
    'a button': RegExp(r'\b(Filled|Outlined|Text|Elevated)Button(\.\w+)?\('),
    'an icon': RegExp(r'\bIcons\.'),
    'a popup': RegExp(
      r'\bshowDialog|showModalBottomSheet|AlertDialog\(|SnackBar\(',
    ),
  };

  /// Folders and files that use the unified design.
  const moved = [
    'lib/screens/cashier/',
    'lib/screens/courier/',
    'lib/widgets/notification_bell.dart',
    'lib/widgets/courier_photo.dart',
    'lib/widgets/home_announcement.dart',
    'lib/widgets/home_store_list.dart',
  ];

  Map<String, Map<String, int>> count(bool Function(String path) include) {
    final found = <String, Map<String, int>>{};
    for (final file in Directory('lib').listSync(recursive: true)) {
      if (file is! File || !file.path.endsWith('.dart')) continue;
      final path = file.path.replaceAll(r'\', '/');
      if (path.startsWith('lib/design/') || !include(path)) continue;
      final text = file.readAsStringSync();
      for (final MapEntry(:key, :value) in patterns.entries) {
        final times = value.allMatches(text).length;
        if (times > 0) (found[key] ??= {})[path] = times;
      }
    }
    return found;
  }

  bool isMoved(String path) => moved.any(path.startsWith);

  test('the moved screens take their look from lib/design only', () {
    expect(count(isMoved), isEmpty);
  });

  test('the other screens add nothing of their own', () {
    // Lower a number when a screen moves; never raise one.
    const most = {
      'a colour': 642,
      'a text size': 512,
      'a corner': 274,
      'a button': 157,
      'an icon': 297,
      'a popup': 103,
    };
    final now = {
      for (final MapEntry(:key, :value) in count(
        (path) => !isMoved(path),
      ).entries)
        key: value.values.fold(0, (sum, times) => sum + times),
    };
    for (final MapEntry(:key, :value) in now.entries) {
      expect(
        value,
        lessThanOrEqualTo(most[key]!),
        reason: 'Use lib/design instead of writing $key in a screen.',
      );
    }
  });
}
