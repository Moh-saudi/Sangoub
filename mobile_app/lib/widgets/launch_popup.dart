import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app_image.dart';

/// Remembers which opening promotion the customer already saw, so the
/// dashboard's "once", "daily" and "every open" choices hold.
class LaunchPopupMemory {
  LaunchPopupMemory(this._preferences);

  final SharedPreferences? _preferences;
  static const _key = 'sangoub_launch_popup_seen_v1';

  /// Popups already shown since the app started; "every open" means once per
  /// launch, not every return to the home tab.
  static final Set<String> _shownThisRun = {};

  static String _day(DateTime time) =>
      '${time.year}-${time.month.toString().padLeft(2, '0')}-${time.day.toString().padLeft(2, '0')}';

  bool shouldShow(Map<String, dynamic> popup, {DateTime? now}) {
    final id = '${popup['id'] ?? ''}';
    if (id.isEmpty || _shownThisRun.contains(id)) return false;
    final seen = _preferences?.getString(_key) ?? '';
    final separator = seen.indexOf('|');
    final seenId = separator < 0 ? '' : seen.substring(0, separator);
    final seenDay = separator < 0 ? '' : seen.substring(separator + 1);
    return switch ('${popup['frequency'] ?? 'once'}') {
      'every_open' => true,
      'daily' => seenId != id || seenDay != _day(now ?? DateTime.now()),
      _ => seenId != id,
    };
  }

  Future<void> markShown(Map<String, dynamic> popup, {DateTime? now}) async {
    final id = '${popup['id'] ?? ''}';
    _shownThisRun.add(id);
    await _preferences?.setString(_key, '$id|${_day(now ?? DateTime.now())}');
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
                PositionedDirectional(
                  top: -14,
                  end: -14,
                  child: Material(
                    color: Colors.white,
                    shape: const CircleBorder(),
                    elevation: 2,
                    child: IconButton(
                      key: const ValueKey('launch-popup-close'),
                      tooltip: 'إغلاق العرض',
                      icon: const Icon(Icons.close_rounded, size: 20),
                      color: const Color(0xFF0F172A),
                      onPressed: () => Navigator.of(dialogContext).pop(false),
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
