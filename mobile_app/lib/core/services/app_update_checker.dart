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
    if (url == null) return false;
    return launchUrl(url, mode: LaunchMode.externalApplication);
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

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !required,
    child: Directionality(
      textDirection: TextDirection.rtl,
      child: AlertDialog(
        icon: ClipRRect(
          borderRadius: BorderRadius.circular(18),
          child: Image.asset(
            'assets/images/app_icon.png',
            width: 72,
            height: 72,
          ),
        ),
        title: const Text('يوجد تحديث جديد لسنجوب'),
        content: InkWell(
          // The message itself says "tap here", so it opens the store too.
          onTap: () =>
              launchUrl(info.storeUrl, mode: LaunchMode.externalApplication),
          child: Text(
            required
                ? 'هذه النسخة لم تعد مدعومة. حدّث التطبيق من المتجر لتكمل استخدام سنجوب.'
                : 'نسخة أحدث من سنجوب متاحة الآن. اضغط هنا للتحديث\nنسعد بخدمتكم',
            textAlign: TextAlign.center,
          ),
        ),
        actionsAlignment: MainAxisAlignment.center,
        actions: [
          if (!required)
            TextButton(
              key: const ValueKey('app-update-later'),
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('لاحقًا'),
            ),
          FilledButton.icon(
            key: const ValueKey('app-update-now'),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFFF5900),
            ),
            onPressed: () =>
                launchUrl(info.storeUrl, mode: LaunchMode.externalApplication),
            icon: const Icon(Icons.download_rounded),
            label: const Text('تحديث الآن'),
          ),
        ],
      ),
    ),
  );
}
