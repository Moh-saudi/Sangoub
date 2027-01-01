import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'scope.dart';
import 'tokens.dart';

enum SwipeSide { back, forward }

/// A page that moves with the finger: one way goes back, the other goes to
/// what comes next. In Arabic the previous page is on the right, so pushing
/// the page to the left goes back. Both stay reachable by their own buttons.
class AppSwipe extends StatefulWidget {
  const AppSwipe({
    super.key,
    required this.child,
    this.onBack,
    this.onForward,
    this.onReveal,
    this.leavesRoute = false,
  });

  final Widget child;
  final VoidCallback? onBack;
  final VoidCallback? onForward;

  /// Which side shows behind the page while it moves; null once it rests.
  final ValueChanged<SwipeSide?>? onReveal;

  /// The page is a route of its own, whose leaving is already animated.
  final bool leavesRoute;

  @override
  State<AppSwipe> createState() => _AppSwipeState();
}

class _AppSwipeState extends State<AppSwipe>
    with SingleTickerProviderStateMixin {
  late final AnimationController _motion = AnimationController.unbounded(
    vsync: this,
  );
  SwipeSide? _side;
  int? _shielded;

  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  VoidCallback? _actionOf(SwipeSide side) =>
      side == SwipeSide.back ? widget.onBack : widget.onForward;

  SwipeSide _sideOf(double dx) {
    final rtl = Directionality.of(context) == TextDirection.rtl;
    return (dx < 0) == rtl ? SwipeSide.back : SwipeSide.forward;
  }

  void _reveal(SwipeSide? side) {
    if (side == _side) return;
    _side = side;
    widget.onReveal?.call(side);
  }

  void _move(DragUpdateDetails details) {
    final dx = _motion.value + details.delta.dx;
    // Nothing that way: the page does not move.
    if (dx == 0 || _actionOf(_sideOf(dx)) == null) {
      _motion.value = 0;
      return _reveal(null);
    }
    _motion.value = dx;
    _reveal(_sideOf(dx));
  }

  Future<void> _release(double velocity) async {
    final dx = _motion.value;
    if (dx == 0) return;
    final width = context.size?.width ?? 400;
    final side = _sideOf(dx);
    final sameWay = velocity == 0 || velocity.sign == dx.sign;
    final goes =
        (dx.abs() > width * 0.3 && sameWay) ||
        (velocity.abs() > 600 && velocity.sign == dx.sign);
    if (goes) {
      HapticFeedback.selectionClick();
      if (!widget.leavesRoute) {
        await _slide(width * dx.sign);
        if (!mounted) return;
      }
      _actionOf(side)?.call();
      if (!mounted || widget.leavesRoute) return;
    } else {
      await _slide(0);
      if (!mounted) return;
    }
    _motion.value = 0;
    _reveal(null);
  }

  Future<void> _slide(double to) => _motion
      .animateTo(to, duration: context.motion(180), curve: Curves.easeOutCubic)
      .orCancel
      .catchError((_) {});

  @override
  Widget build(BuildContext context) => RawGestureDetector(
    behavior: HitTestBehavior.translucent,
    gestures: {
      _SwipeRecognizer: GestureRecognizerFactoryWithHandlers<_SwipeRecognizer>(
        () => _SwipeRecognizer((pointer) => pointer != _shielded),
        (recognizer) => recognizer
          ..onUpdate = _move
          ..onEnd = ((details) => _release(details.primaryVelocity ?? 0))
          ..onCancel = (() => _release(0)),
      ),
    },
    child: AnimatedBuilder(
      animation: _motion,
      builder: (context, child) => Transform.translate(
        offset: Offset(_motion.value, 0),
        child: DecoratedBox(
          decoration: BoxDecoration(
            boxShadow: [
              if (_motion.value != 0)
                const BoxShadow(color: Palette.line, blurRadius: 16),
            ],
          ),
          child: child,
        ),
      ),
      child: widget.child,
    ),
  );
}

class _SwipeRecognizer extends HorizontalDragGestureRecognizer {
  _SwipeRecognizer(this.allowed);
  final bool Function(int pointer) allowed;

  @override
  bool isPointerAllowed(PointerEvent event) =>
      allowed(event.pointer) && super.isPointerAllowed(event);
}

/// Keeps the finger for what is inside, such as a map that is dragged.
class AppSwipeShield extends StatelessWidget {
  const AppSwipeShield({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (event) =>
        context.findAncestorStateOfType<_AppSwipeState>()?._shielded =
            event.pointer,
    child: child,
  );
}
