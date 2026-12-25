import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../main.dart' show appNavigatorKey;
import 'api_service.dart';

/// The build published on Google Play, read from /app/android-version.json on
/// the Sangoub site. Raise latestBuild there once Play has published a build;
/// raise minimumBuild only when older builds can no longer work.
class AppVersionInfo {
  const AppVersionInfo({
    required this.latestBuild,
    required this.minimumBuild,
    required this.storeUrl,
  });

  static AppVersionInfo? fromJson(Object? value) {
    if (value is! Map) return null;
    final latest = value['latestBuild'];
    final minimum = value['minimumBuild'] ?? 0;
    final url = Uri.tryParse('${value['storeUrl'] ?? ''}');
    if (latest is! int ||
        minimum is! int ||
        url == null ||
        url.scheme != 'https' ||
        url.host != 'play.google.com') {
      return null;
    }
    return AppVersionInfo(
      latestBuild: latest,
      minimumBuild: minimum,
      storeUrl: url,
    );
  }

  final int latestBuild;
  final int minimumBuild;
  final Uri storeUrl;

  bool newerThan(int build) => latestBuild > build;
  bool requires(int build) => minimumBuild > build;
}

class AppUpdateChecker {
  AppUpdateChecker._();

  static bool _asked = false;

  static bool get _supported =>
      !kIsWeb &&
      Platform.isAndroid &&
      !Platform.environment.containsKey('FLUTTER_TEST');

  static final Uri _playStoreUrl = Uri.parse(
    'https://play.google.com/store/apps/details?id=com.el7lm.sangoub',
  );

  /// Opens this app's page in the phone's own store: Google Play on Android,
  /// the App Store on iPhone once `iosStoreUrl` is set in the version file.
  /// Used by the "app update" push notification.
  static Future<bool> openStore() async {
    Uri? url;
    if (!kIsWeb && Platform.isAndroid) {
      url = _playStoreUrl;
    } else {
      try {
        final response = await http
            .get(Uri.parse('${ApiService.baseUrl}/app/android-version.json'))
            .timeout(const Duration(seconds: 8));
        if (response.statusCode == 200) {
          final value = jsonDecode(response.body);
          if (value is Map) {
            final ios = Uri.tryParse('${value['iosStoreUrl'] ?? ''}');
            if (ios != null && ios.scheme == 'https') url = ios;
          }
        }
      } catch (_) {
        // No network: nothing to open.
      }
    }
    // Until the App Store page exists, iPhones get new versions from TestFlight.
    if (url == null && !kIsWeb && Platform.isIOS) {
      url = Uri.parse('itms-beta://');
    }
    if (url == null) return false;
    try {
      return await launchUrl(url, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }

  /// Asks a moment after the first screen is up, once per app start.
  static void schedule() {
    if (_asked || !_supported) return;
    Future<void>.delayed(const Duration(seconds: 2), check);
  }

  static Future<void> check() async {
    if (_asked || !_supported) return;
    _asked = true;
    try {
      final response = await http
          .get(Uri.parse('${ApiService.baseUrl}/app/android-version.json'))
          .timeout(const Duration(seconds: 8));
      if (response.statusCode != 200) return;
      final info = AppVersionInfo.fromJson(jsonDecode(response.body));
      final build =
          int.tryParse((await PackageInfo.fromPlatform()).buildNumber) ?? 0;
      if (info == null || build == 0 || !info.newerThan(build)) return;
      final context = appNavigatorKey.currentContext;
      if (context == null || !context.mounted) return;
      await showDialog<void>(
        context: context,
        barrierDismissible: !info.requires(build),
        builder: (context) =>
            _UpdateDialog(info: info, required: info.requires(build)),
      );
    } catch (_) {
      // No network or a bad file: try again next start.
    }
  }
}

class _UpdateDialog extends StatelessWidget {
  const _UpdateDialog({required this.info, required this.required});

  final AppVersionInfo info;
  final bool required;

  void _openStore() =>
      launchUrl(info.storeUrl, mode: LaunchMode.externalApplication);

  @override
  Widget build(BuildContext context) {
    const brand = Color(0xFFFF5900);
    return PopScope(
      canPop: !required,
      child: Directionality(
        textDirection: TextDirection.rtl,
        // A small card instead of a full alert: round logo beside two lines
        // of text, with compact buttons underneath.
        child: Dialog(
          insetPadding: const EdgeInsets.symmetric(horizontal: 28),
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.transparent,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 340),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 14, 14, 8),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  InkWell(
                    // The message says "tap here", so it opens the store too.
                    onTap: _openStore,
                    borderRadius: BorderRadius.circular(10),
                    child: Row(
                      children: [
                        ClipOval(
                          child: Image.asset(
                            'assets/images/app_icon.png',
                            width: 44,
                            height: 44,
                            fit: BoxFit.cover,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                required
                                    ? 'هذه النسخة لم تعد مدعومة. حدّث التطبيق من المتجر لتكمل.'
                                    : 'نسخة أحدث من سنجوب متاحة الآن. اضغط هنا للتحديث',
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF1F2937),
                                ),
                              ),
                              const SizedBox(height: 2),
                              const Text(
                                'نسعد بخدمتكم',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF6B7280),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      if (!required)
                        TextButton(
                          key: const ValueKey('app-update-later'),
                          style: TextButton.styleFrom(
                            foregroundColor: const Color(0xFF6B7280),
                          ),
                          onPressed: () => Navigator.of(context).pop(),
                          child: const Text('لاحقًا'),
                        ),
                      TextButton(
                        key: const ValueKey('app-update-now'),
                        style: TextButton.styleFrom(foregroundColor: brand),
                        onPressed: _openStore,
                        child: const Text(
                          'تحديث',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
