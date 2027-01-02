import 'package:flutter/material.dart';

import '../core/services/sangoub_support.dart';
import '../design/design.dart';

/// Runs [open], and says Sangoub's number when the phone cannot.
Future<void> contactSangoub(
  BuildContext context,
  Future<bool> Function() open,
) async {
  final opened = await open();
  if (opened || !context.mounted) return;
  ScaffoldMessenger.of(
    context,
  ).showSnackBar(const SnackBar(content: Text(sangoubSupportFailed)));
}

/// Asks how to reach Sangoub, where there is room for one button only: a call
/// for what cannot wait, or [message] on WhatsApp.
Future<void> showSangoubContact(BuildContext context, String message) =>
    showAppSheet<void>(
      context,
      builder: (sheet) {
        void go(Future<bool> Function() open) {
          Navigator.of(sheet).pop();
          contactSangoub(context, open);
        }

        return AppSheet(
          title: 'محتاج مساعدة؟',
          onClose: () => Navigator.of(sheet).pop(),
          first: AppButton(
            'اتصال',
            key: const ValueKey('sangoub-call'),
            icon: AppIcons.phone,
            onPressed: () => go(callSangoub),
          ),
          second: AppButton.outlined(
            'رسالة واتساب',
            key: const ValueKey('sangoub-message'),
            icon: AppIcons.messageCircle,
            color: Palette.success,
            onPressed: () => go(() => openSangoubSupport(message)),
          ),
          child: Text(
            'اتصل بينا لو المشكلة مستعجلة، أو ابعت رسالة ونرد عليك.',
            style: sheet.type.body(color: Palette.body),
          ),
        );
      },
    );
