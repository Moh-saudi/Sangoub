import 'package:flutter/material.dart';

import 'scope.dart';
import 'tokens.dart';

/// Under the store's name: how many orders need the cashier now, beside the
/// Sangoub squirrel with its box, which hops when one more arrives.
class StoreHero extends StatefulWidget {
  const StoreHero({
    super.key,
    required this.count,
    required this.label,
    required this.note,
  });

  final int count;
  final String label;
  final String note;

  @override
  State<StoreHero> createState() => _StoreHeroState();
}

class _StoreHeroState extends State<StoreHero>
    with SingleTickerProviderStateMixin {
  late final _hop = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 520),
  );
  late final _height = TweenSequence([
    TweenSequenceItem(
      tween: Tween(
        begin: 0.0,
        end: -12.0,
      ).chain(CurveTween(curve: Curves.easeOut)),
      weight: 40,
    ),
    TweenSequenceItem(
      tween: Tween(
        begin: -12.0,
        end: 0.0,
      ).chain(CurveTween(curve: Curves.bounceOut)),
      weight: 60,
    ),
  ]).animate(_hop);

  @override
  void didUpdateWidget(StoreHero old) {
    super.didUpdateWidget(old);
    if (widget.count > old.count && !MediaQuery.disableAnimationsOf(context)) {
      _hop.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _hop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ClipRect(
    child: Stack(
      children: [
        PositionedDirectional(
          end: Gap.m,
          top: 14,
          child: AnimatedBuilder(
            animation: _height,
            builder: (_, picture) => Transform.translate(
              offset: Offset(0, _height.value),
              child: picture,
            ),
            child: Image.asset(
              'assets/images/store_box.webp',
              width: 128,
              excludeFromSemantics: true,
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            Gap.l,
            Gap.xs,
            128 + Gap.l,
            Gap.m,
          ),
          child: SizedBox(
            width: double.infinity,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  widget.label,
                  style: context.type.note(color: Palette.surface),
                ),
                AnimatedSwitcher(
                  duration: context.motion(260),
                  child: Text(
                    '${widget.count}',
                    key: ValueKey(widget.count),
                    style: context.type.hero(color: Palette.surface),
                  ),
                ),
                Text(
                  widget.note,
                  style: context.type.note(color: Palette.surface),
                ),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}
