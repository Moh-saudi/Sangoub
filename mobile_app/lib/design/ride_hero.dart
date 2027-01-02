import 'dart:io' show Platform;
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'scope.dart';
import 'tokens.dart';

/// The top of the courier's home: the one number of the day beside the
/// Sangoub scooter, which drives while the courier is [moving].
class RideHero extends StatefulWidget {
  const RideHero({
    super.key,
    required this.name,
    required this.label,
    required this.value,
    required this.moving,
    required this.actions,
    this.note,
  });

  final String name;
  final String label;
  final String value;
  final String? note;
  final bool moving;

  /// The round buttons of the first line.
  final List<Widget> actions;

  /// The colour behind it, and behind the clock of the phone.
  static const color = Palette.primaryDeep;

  /// Pictures of the movement turn it on inside a test.
  @visibleForTesting
  static bool moveInTests = false;

  @override
  State<RideHero> createState() => _RideHeroState();
}

class _RideHeroState extends State<RideHero>
    with SingleTickerProviderStateMixin {
  static final bool _underTest =
      !kIsWeb && Platform.environment.containsKey('FLUTTER_TEST');

  late final _drive = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1400),
  );

  void _sync() {
    final still =
        _underTest && !RideHero.moveInTests ||
        MediaQuery.disableAnimationsOf(context);
    if (widget.moving && !still) {
      if (!_drive.isAnimating) _drive.repeat();
    } else {
      _drive
        ..stop()
        ..value = 0;
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(RideHero old) {
    super.didUpdateWidget(old);
    _sync();
  }

  @override
  void dispose() {
    _drive.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final ride = math.min(210.0, width * 0.47);
    return ColoredBox(
      color: RideHero.color,
      child: SafeArea(
        bottom: false,
        child: Stack(
          children: [
            PositionedDirectional(
              end: -10,
              bottom: -8,
              child: RepaintBoundary(
                child: AnimatedBuilder(
                  animation: _drive,
                  builder: (_, picture) {
                    final turn = _drive.value * 2 * math.pi;
                    return CustomPaint(
                      painter: _WindPainter(
                        widget.moving ? _drive.value : null,
                      ),
                      child: Transform.translate(
                        offset: Offset(
                          widget.moving ? 4 * math.sin(turn) : 0,
                          widget.moving ? 1.5 * math.sin(turn * 3) : 0,
                        ),
                        child: picture,
                      ),
                    );
                  },
                  child: AnimatedOpacity(
                    duration: context.motion(300),
                    opacity: widget.moving ? 1 : 0.75,
                    child: Image.asset(
                      'assets/images/courier_ride.webp',
                      width: ride,
                      excludeFromSemantics: true,
                    ),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(
                Gap.l,
                Gap.s,
                Gap.l,
                Gap.xl,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      for (final action in widget.actions) ...[
                        action,
                        const SizedBox(width: Gap.s),
                      ],
                    ],
                  ),
                  const SizedBox(height: Gap.l),
                  SizedBox(
                    width: width - ride - Gap.l,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: context.type.title(color: Palette.surface),
                        ),
                        const SizedBox(height: Gap.m),
                        Column(
                          key: const ValueKey('ride-hero-value'),
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              widget.label,
                              style: context.type.note(color: Palette.surface),
                            ),
                            FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Text(
                                widget.value,
                                maxLines: 1,
                                style: context.type.hero(
                                  color: Palette.surface,
                                ),
                              ),
                            ),
                          ],
                        ),
                        Text(
                          widget.note ?? '',
                          style: context.type.note(color: Palette.surface),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A round button on the coloured top.
class RideHeroButton extends StatelessWidget {
  const RideHeroButton({
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
  });
  final IconData icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Material(
    color: Palette.surface,
    shape: const CircleBorder(),
    child: IconButton(
      tooltip: label,
      constraints: const BoxConstraints(
        minWidth: Tall.normal,
        minHeight: Tall.normal,
      ),
      color: Palette.ink,
      onPressed: onPressed,
      icon: Icon(icon, size: 24),
    ),
  );
}

/// Streaks that run past the scooter, away from where it is going.
class _WindPainter extends CustomPainter {
  _WindPainter(this.progress);

  /// Null while it stands.
  final double? progress;

  @override
  void paint(Canvas canvas, Size size) {
    final at = progress;
    if (at == null) return;
    for (var i = 0; i < 7; i++) {
      final t = (at + i * 0.37) % 1;
      final y = size.height * (0.1 + 0.13 * i);
      final length = 26.0 + 9 * (i % 3);
      final x = size.width * (1.15 - 1.5 * t);
      canvas.drawLine(
        Offset(x, y),
        Offset(x + length, y),
        Paint()
          ..color = Palette.surface.withValues(
            alpha: 0.55 * math.sin(t * math.pi),
          )
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round,
      );
    }
  }

  @override
  bool shouldRepaint(_WindPainter old) => old.progress != progress;
}
