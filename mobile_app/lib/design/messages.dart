import 'package:flutter/material.dart';

import 'icons.dart';
import 'scope.dart';
import 'tokens.dart';

enum MessageKind {
  done(AppIcons.circleCheck, Palette.success),
  problem(AppIcons.circleAlert, Palette.danger),
  info(AppIcons.info, Palette.ink);

  const MessageKind(this.icon, this.color);
  final IconData icon;
  final Color color;
}

/// Says in one line how something ended. [above] keeps the message clear of
/// the buttons at the bottom of the screen; [type] is for a [context] that is
/// not inside the design itself.
void showAppMessage(
  BuildContext context,
  String text, {
  MessageKind kind = MessageKind.done,
  double above = 0,
  AppType? type,
}) {
  final look = type ?? context.type;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        backgroundColor: kind.color,
        elevation: 2,
        margin: EdgeInsets.fromLTRB(Gap.l, 0, Gap.l, Gap.m + above),
        padding: const EdgeInsets.symmetric(horizontal: Gap.l, vertical: Gap.m),
        shape: const RoundedRectangleBorder(borderRadius: Corner.medium),
        // A problem stays long enough to be read and acted on.
        duration: Duration(seconds: kind == MessageKind.problem ? 6 : 3),
        content: DesignScope(
          type: look,
          child: Row(
            children: [
              Icon(kind.icon, color: Palette.surface, size: 22),
              const SizedBox(width: Gap.m),
              Expanded(
                child: Text(text, style: look.body(color: Palette.surface)),
              ),
            ],
          ),
        ),
      ),
    );
}
