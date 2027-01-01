import 'package:flutter/material.dart';

import 'scope.dart';
import 'tokens.dart';

/// Lowers a curtain from under the header, which stays in sight above it. It
/// goes back up with a push up, a tap outside or the back button. [top] is
/// where the header ends.
Future<T?> showAppCurtain<T>(
  BuildContext context, {
  required String label,
  required WidgetBuilder builder,
  required double top,
}) {
  final type = context.type;
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'إغلاق',
    barrierColor: Colors.transparent,
    transitionDuration: context.motion(280),
    transitionBuilder: (context, animation, _, child) {
      final drop = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      );
      return Padding(
        padding: EdgeInsets.only(top: top),
        child: ClipRect(
          child: Stack(
            fit: StackFit.expand,
            children: [
              // The page under the header dims; the header does not.
              IgnorePointer(
                child: FadeTransition(
                  opacity: animation,
                  child: const ColoredBox(color: Palette.shade),
                ),
              ),
              SlideTransition(
                position: Tween(
                  begin: const Offset(0, -1),
                  end: Offset.zero,
                ).animate(drop),
                child: MediaQuery.removePadding(
                  context: context,
                  removeTop: true,
                  child: child,
                ),
              ),
            ],
          ),
        ),
      );
    },
    pageBuilder: (_, _, _) => DesignScope(
      type: type,
      child: Semantics(
        scopesRoute: true,
        namesRoute: true,
        label: label,
        explicitChildNodes: true,
        child: _Curtain(child: Builder(builder: builder)),
      ),
    ),
  );
}

class _Curtain extends StatefulWidget {
  const _Curtain({required this.child});
  final Widget child;

  @override
  State<_Curtain> createState() => _CurtainState();
}

class _CurtainState extends State<_Curtain> {
  /// How far up the curtain was pushed.
  double _up = 0;

  void _release(DragEndDetails details) {
    if (_up > 72 || (details.primaryVelocity ?? 0) < -600) {
      Navigator.of(context).maybePop();
    } else {
      setState(() => _up = 0);
    }
  }

  @override
  Widget build(BuildContext context) => Align(
    // Under the bell, which is at the end of the header.
    alignment: AlignmentDirectional.topEnd,
    child: Transform.translate(
      offset: Offset(0, -_up),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width < 600 ? 600 : 420,
          maxHeight: MediaQuery.sizeOf(context).height * 0.7,
        ),
        child: Material(
          color: Palette.surface,
          clipBehavior: Clip.antiAlias,
          borderRadius: const BorderRadius.vertical(bottom: Corner.xl),
          child: SafeArea(
            bottom: false,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Divider(height: 1, color: Palette.line),
                Flexible(child: widget.child),
                GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => Navigator.of(context).maybePop(),
                  onVerticalDragUpdate: (details) => setState(
                    () => _up = (_up - details.delta.dy).clamp(0, 400),
                  ),
                  onVerticalDragEnd: _release,
                  child: Semantics(
                    button: true,
                    label: 'ارفع الستارة',
                    child: SizedBox(
                      height: 36,
                      width: double.infinity,
                      child: Center(
                        child: Container(
                          width: 44,
                          height: 5,
                          decoration: const BoxDecoration(
                            color: Palette.line,
                            borderRadius: Corner.small,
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
  );
}
