import 'package:url_launcher/url_launcher.dart';

Future<bool> openSangoubSupport(String message) async {
  final link = Uri(
    scheme: 'https',
    host: 'wa.me',
    path: '/201017799580',
    query: 'text=${Uri.encodeComponent(message)}',
  );
  try {
    if (await launchUrl(link, mode: LaunchMode.externalNonBrowserApplication)) {
      return true;
    }
  } on Exception {
    // Try the browser when WhatsApp is unavailable.
  }
  try {
    return await launchUrl(link, mode: LaunchMode.externalApplication);
  } on Exception {
    return false;
  }
}
