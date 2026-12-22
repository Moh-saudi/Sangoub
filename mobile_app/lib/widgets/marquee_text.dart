import 'dart:async';

import 'package:flutter/material.dart';

/// One line of text that slowly scrolls to show its end when it is wider
/// than its space, pausing at each end. Short text stays still. Scrolling
/// stops when the platform asks for reduced motion.
class MarqueeText extends StatefulWidget {
  const MarqueeText(this.text, {super.key, required this.style});

  final String text;
  final TextStyle style;

  @override
  State<MarqueeText> createState() => _MarqueeTextState();
}

class _MarqueeTextState extends State<MarqueeText> {
  final _controller = ScrollController();
  Timer? _timer;
  bool _running = false;

  @override
  void didUpdateWidget(MarqueeText oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.text != widget.text) {
      _stop();
      if (_controller.hasClients) _controller.jumpTo(0);
    }
  }

  @override
  void dispose() {
    _stop();
    _controller.dispose();
    super.dispose();
  }

  void _stop() {
    _timer?.cancel();
    _timer = null;
    _running = false;
  }

  void _start() {
    if (_running) return;
    _running = true;
    _timer = Timer(const Duration(seconds: 2), _cycle);
  }

  Future<void> _cycle() async {
    if (!mounted || !_running || !_controller.hasClients) return;
    final max = _controller.position.maxScrollExtent;
    if (max <= 0) {
      _running = false;
      return;
    }
    final duration = Duration(milliseconds: (max * 28).round() + 600);
    await _controller.animateTo(max, duration: duration, curve: Curves.linear);
    if (!mounted || !_running) return;
    // Every wait is a cancellable timer, so nothing outlives the widget.
    _timer = Timer(const Duration(seconds: 2), () async {
      if (!mounted || !_running || !_controller.hasClients) return;
      await _controller.animateTo(
        0,
        duration: const Duration(milliseconds: 500),
        curve: Curves.easeOut,
      );
      if (!mounted || !_running) return;
      _timer = Timer(const Duration(seconds: 3), _cycle);
    });
  }

  @override
  Widget build(BuildContext context) {
    final reduceMotion = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return LayoutBuilder(
      builder: (context, constraints) {
        final painter = TextPainter(
          text: TextSpan(text: widget.text, style: widget.style),
          maxLines: 1,
          textDirection: Directionality.of(context),
          textScaler: MediaQuery.textScalerOf(context),
        )..layout();
        final overflows = painter.width > constraints.maxWidth;
        if (!overflows || reduceMotion) {
          if (_running) _stop();
          return Text(
            widget.text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: widget.style,
          );
        }
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _start();
        });
        return SingleChildScrollView(
          controller: _controller,
          scrollDirection: Axis.horizontal,
          physics: const NeverScrollableScrollPhysics(),
          child: Text(widget.text, maxLines: 1, style: widget.style),
        );
      },
    );
  }
}
