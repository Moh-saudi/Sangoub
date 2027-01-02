import 'package:flutter/material.dart';

import 'buttons.dart';
import 'icons.dart';
import 'scope.dart';
import 'tokens.dart';

/// One step of a guide: what it says, and the key of the thing it lights up.
/// Without one, the words stand in the middle of the screen.
typedef TourStep = ({String title, String text, Key? target});

/// Walks through a page: everything darkens but the thing explained, and the
/// light slides from one to the next. [root] holds the targets.
Future<void> showAppTour(BuildContext root, List<TourStep> steps) {
  final type = root.type;
  return Navigator.of(root, rootNavigator: true).push(
    PageRouteBuilder<void>(
      opaque: false,
      transitionDuration: root.motion(200),
      reverseTransitionDuration: root.motion(160),
      pageBuilder: (_, _, _) => DesignScope(
        type: type,
        child: _Tour(root: root, steps: steps),
      ),
      transitionsBuilder: (_, animation, _, child) =>
          FadeTransition(opacity: animation, child: child),
    ),
  );
}

class _Tour extends StatefulWidget {
  const _Tour({required this.root, required this.steps});
  final BuildContext root;
  final List<TourStep> steps;

  @override
  State<_Tour> createState() => _TourState();
}

class _TourState extends State<_Tour> {
  int _at = 0;
  Rect? _light;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _show(0));
  }

  Element? _find(Key key) {
    Element? found;
    void visit(Element element) {
      if (found != null) return;
      if (element.widget.key == key) {
        found = element;
      } else {
        element.visitChildren(visit);
      }
    }

    if (widget.root.mounted) (widget.root as Element).visitChildren(visit);
    return found;
  }

  Future<void> _show(int step) async {
    final key = widget.steps[step].target;
    final target = key == null ? null : _find(key);
    if (target != null && Scrollable.maybeOf(target) != null) {
      await Scrollable.ensureVisible(
        target,
        alignment: 0.25,
        duration: widget.root.motion(),
      );
    }
    if (!mounted) return;
    final box = target == null || !target.mounted
        ? null
        : target.renderObject as RenderBox?;
    setState(() {
      _at = step;
      _light = box == null || !box.attached
          ? null
          : (box.localToGlobal(Offset.zero) & box.size).inflate(Gap.s);
    });
  }

  void _move(int by) {
    final to = _at + by;
    if (to >= widget.steps.length) {
      Navigator.of(context).pop();
    } else if (to >= 0) {
      _show(to);
    }
  }

  @override
  Widget build(BuildContext context) {
    final screen = MediaQuery.sizeOf(context);
    final middle = Rect.fromCenter(
      center: screen.center(Offset.zero),
      width: 0,
      height: 0,
    );
    return TweenAnimationBuilder<Rect?>(
      tween: RectTween(end: _light ?? middle),
      duration: context.motion(320),
      curve: Curves.easeInOutCubic,
      builder: (context, light, card) => CustomPaint(
        painter: _LightPainter(light!),
        child: CustomSingleChildLayout(
          delegate: _Beside(light, MediaQuery.paddingOf(context)),
          child: card,
        ),
      ),
      child: _card(context),
    );
  }

  Widget _card(BuildContext context) {
    final step = widget.steps[_at];
    final last = _at == widget.steps.length - 1;
    return Material(
      key: const ValueKey('app-tour'),
      color: Palette.ink,
      borderRadius: Corner.extra,
      child: Padding(
        padding: const EdgeInsets.all(Gap.l),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    step.title,
                    style: context.type.title(color: Palette.surface),
                  ),
                ),
                IconButton(
                  key: const ValueKey('app-tour-close'),
                  tooltip: 'إغلاق الشرح',
                  constraints: const BoxConstraints(
                    minWidth: Tall.normal,
                    minHeight: Tall.normal,
                  ),
                  color: Palette.surface,
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(AppIcons.x, size: 20),
                ),
              ],
            ),
            Text(step.text, style: context.type.body(color: Palette.line)),
            const SizedBox(height: Gap.l),
            Row(
              children: [
                Text(
                  '${_at + 1} من ${widget.steps.length}',
                  style: context.type.note(color: Palette.line),
                ),
                const SizedBox(width: Gap.m),
                Expanded(
                  child: AppButtonRow(
                    firstShare: 1.2,
                    first: AppButton(
                      last ? 'فهمت' : 'التالي',
                      key: const ValueKey('app-tour-next'),
                      onPressed: () => _move(1),
                    ),
                    second: _at == 0
                        ? null
                        : AppButton.outlined(
                            'السابق',
                            onPressed: () => _move(-1),
                          ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// Under the light when there is room, else over it.
class _Beside extends SingleChildLayoutDelegate {
  _Beside(this.light, this.safe);
  final Rect light;
  final EdgeInsets safe;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) =>
      BoxConstraints(
        maxWidth: (constraints.maxWidth - 2 * Gap.l).clamp(0, 400),
        maxHeight: constraints.maxHeight - safe.vertical - 2 * Gap.l,
      );

  @override
  Offset getPositionForChild(Size size, Size child) {
    final x = (size.width - child.width) / 2;
    final top = safe.top + Gap.l;
    final bottom = size.height - safe.bottom - Gap.l - child.height;
    final y = light.isEmpty
        ? (size.height - child.height) / 2
        : light.bottom + Gap.m <= bottom
        ? light.bottom + Gap.m
        : light.top - Gap.m - child.height;
    return Offset(x, bottom < top ? top : y.clamp(top, bottom));
  }

  @override
  bool shouldRelayout(_Beside old) => old.light != light || old.safe != safe;
}

class _LightPainter extends CustomPainter {
  _LightPainter(this.light);
  final Rect light;

  @override
  void paint(Canvas canvas, Size size) {
    final dark = Paint()..color = Palette.tourShade;
    if (light.isEmpty) {
      canvas.drawRect(Offset.zero & size, dark);
      return;
    }
    canvas.drawPath(
      Path()
        ..fillType = PathFillType.evenOdd
        ..addRect(Offset.zero & size)
        ..addRRect(RRect.fromRectAndRadius(light, Corner.l)),
      dark,
    );
  }

  @override
  bool shouldRepaint(_LightPainter old) => old.light != light;
}
