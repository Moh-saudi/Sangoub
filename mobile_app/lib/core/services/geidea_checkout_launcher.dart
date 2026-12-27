import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:url_launcher/url_launcher.dart';

Future<bool> launchGeideaCheckout(Uri uri) async {
  if (uri.scheme != 'https' || uri.host.isEmpty || uri.userInfo.isNotEmpty) {
    return false;
  }
  if (kIsWeb) {
    // A browser blocks a new window opened after the order request, so the
    // payment page replaces the site and Geidea returns to it afterwards.
    return launchUrl(uri, webOnlyWindowName: '_self');
  }
  try {
    if (await launchUrl(uri, mode: LaunchMode.inAppBrowserView)) return true;
  } on Exception {
    // Some devices have a browser but cannot present its in-app view.
  }
  return launchUrl(uri, mode: LaunchMode.externalApplication);
}
