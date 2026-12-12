import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app_image.dart';

/// Remembers which opening promotions the customer already saw, so the
/// dashboard's "once", "daily" and "every open" choices hold for each one.
class LaunchPopupMemory {
  LaunchPopupMemory(this._preferences);

  final SharedPreferences? _preferences;
  static const _key = 'sangoub_launch_popup_seen_v2';

  /// The first version kept only the last popup, as "id|day".
  static const _legacyKey = 'sangoub_launch_popup_seen_v1';
  static const _maxRemembered = 50;

  /// Popups already shown since the app started; "every open" means once per
  /// launch, not every return to the home tab.
  static final Set<String> _shownThisRun = {};

  /// True once any popup was shown in this launch. One promotion per
  /// opening is enough; the next one waits for the next opening.
  static bool get shownThisRun => _shownThisRun.isNotEmpty;

  static String _day(DateTime time) =>
      '${time.year}-${time.month.toString().padLeft(2, '0')}-${time.day.toString().padLeft(2, '0')}';

  /// Popup id to the day it was last shown.
  Map<String, String> _seen() {
    final seen = <String, String>{};
    final legacy = _preferences?.getString(_legacyKey) ?? '';
    final separator = legacy.indexOf('|');
    if (separator > 0) {
      seen[legacy.substring(0, separator)] = legacy.substring(separator + 1);
    }
    try {
      final stored = jsonDecode(_preferences?.getString(_key) ?? '{}');
      if (stored is Map) {
        stored.forEach((id, day) => seen['$id'] = '$day');
      }
    } catch (_) {
      // A damaged value only means popups may show once more.
    }
    return seen;
  }

  bool shouldShow(Map<String, dynamic> popup, {DateTime? now}) {
    final id = '${popup['id'] ?? ''}';
    if (id.isEmpty || _shownThisRun.contains(id)) return false;
    final seenDay = _seen()[id];
    return switch ('${popup['frequency'] ?? 'once'}') {
      'every_open' => true,
      'daily' => seenDay != _day(now ?? DateTime.now()),
      _ => seenDay == null,
    };
  }

  Future<void> markShown(Map<String, dynamic> popup, {DateTime? now}) async {
    final id = '${popup['id'] ?? ''}';
    _shownThisRun.add(id);
    final preferences = _preferences;
    if (preferences == null) return;
    final seen = _seen()
      ..remove(id)
      ..[id] = _day(now ?? DateTime.now());
    final kept = seen.entries.skip(
      seen.length > _maxRemembered ? seen.length - _maxRemembered : 0,
    );
    await preferences.setString(_key, jsonEncode(Map.fromEntries(kept)));
    await preferences.remove(_legacyKey);
  }

  @visibleForTesting
  static void resetRun() => _shownThisRun.clear();
}

/// The dashboard image over a dimmed home screen, with a close button.
/// Returns true when the customer tapped the image to open its target.
Future<bool> showLaunchPopup(
  BuildContext context,
  Map<String, dynamic> popup,
) async {
  final tappable = '${popup['targetType'] ?? 'none'}' != 'none';
  final opened = await showGeneralDialog<bool>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'إغلاق العرض',
    barrierColor: const Color(0xB30F172A),
    transitionDuration: const Duration(milliseconds: 220),
    pageBuilder: (dialogContext, _, _) => SafeArea(
      child: Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420, maxHeight: 620),
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Semantics(
                  button: tappable,
                  label: tappable ? 'افتح العرض' : 'صورة العرض',
                  child: GestureDetector(
                    key: const ValueKey('launch-popup-image'),
                    onTap: tappable
                        ? () => Navigator.of(dialogContext).pop(true)
                        : null,
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(20),
                      child: AppImage(
                        urlOrPath: '${popup['imageUrl']}',
                        fit: BoxFit.contain,
                        fallbackIcon: Icons.local_offer_outlined,
                      ),
                    ),
                  ),
                ),
                // A small mark with a larger invisible touch area.
                PositionedDirectional(
                  top: -10,
                  end: -10,
                  child: Semantics(
                    button: true,
                    label: 'إغلاق العرض',
                    child: GestureDetector(
                      key: const ValueKey('launch-popup-close'),
                      behavior: HitTestBehavior.opaque,
                      onTap: () => Navigator.of(dialogContext).pop(false),
                      child: SizedBox.square(
                        dimension: 40,
                        child: Center(
                          child: Container(
                            width: 26,
                            height: 26,
                            decoration: const BoxDecoration(
                              color: Color(0xE6FFFFFF),
                              shape: BoxShape.circle,
                              boxShadow: [
                                BoxShadow(
                                  color: Color(0x33000000),
                                  blurRadius: 4,
                                ),
                              ],
                            ),
                            child: const Icon(
                              Icons.close_rounded,
                              size: 16,
                              color: Color(0xFF0F172A),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
    transitionBuilder: (_, animation, _, child) => FadeTransition(
      opacity: animation,
      child: ScaleTransition(
        scale: Tween(begin: .94, end: 1.0).animate(
          CurvedAnimation(parent: animation, curve: Curves.easeOutCubic),
        ),
        child: DefaultTextStyle(style: GoogleFonts.cairo(), child: child),
      ),
    ),
  );
  return opened == true;
}
