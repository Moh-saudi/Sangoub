import 'package:url_launcher/url_launcher.dart';

import 'courier_contact.dart';

/// Sangoub's number as people read and dial it.
const sangoubSupportPhone = '01029613338';

/// Said when the phone cannot open the dialer or WhatsApp.
const sangoubSupportFailed =
    'مقدرناش نفتحها من هنا. رقم سنجوب: $sangoubSupportPhone';

/// Opens the phone's dialer on Sangoub's number, for what cannot wait.
Future<bool> callSangoub() => openCourierDialer('+2$sangoubSupportPhone');

/// Opens WhatsApp with [message] written to Sangoub.
Future<bool> openSangoubSupport(String message) async {
  final link = Uri(
    scheme: 'https',
    host: 'wa.me',
    path: '/2$sangoubSupportPhone',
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
