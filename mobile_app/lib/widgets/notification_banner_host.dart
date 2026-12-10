import 'dart:async';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../core/constants/colors.dart';
import '../models/foreground_notification.dart';
import '../models/notification_destination.dart';

class NotificationBannerHost extends StatefulWidget {
  const NotificationBannerHost({
    super.key,
    required this.child,
    required this.events,
    required this.onOpen,
    this.ownerId,
    this.duration = const Duration(seconds: 6),
  });
  final Widget child;
  final Stream<ForegroundNotification> events;
  final ValueChanged<ForegroundNotification> onOpen;
  final String? ownerId;
  final Duration duration;
  @override
  State<NotificationBannerHost> createState() => _NotificationBannerHostState();
}

class _NotificationBannerHostState extends State<NotificationBannerHost>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  late final AnimationController _animation;
  late final Animation<Offset> _slide;
  StreamSubscription<ForegroundNotification>? _subscription;
  ForegroundNotification? _current;
  Timer? _timer;
  bool _foreground = true;
  bool _opened = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _animation = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 240),
      reverseDuration: const Duration(milliseconds: 160),
    );
    _slide = Tween(
      begin: const Offset(0, -1.25),
      end: Offset.zero,
    ).animate(CurvedAnimation(parent: _animation, curve: Curves.easeOutCubic));
    _subscribe();
  }

  void _subscribe() => _subscription = widget.events.listen(_show);

  @override
  void didUpdateWidget(covariant NotificationBannerHost oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.events != widget.events) {
      _subscription?.cancel();
      _subscribe();
    }
    if (oldWidget.ownerId != widget.ownerId) {
      _timer?.cancel();
      _current = null;
      _opened = false;
      _animation.reset();
    }
  }

  void _show(ForegroundNotification event) {
    if (!mounted ||
        !_foreground ||
        (event.tap.ownerId != null && event.tap.ownerId != widget.ownerId)) {
      return;
    }
    if (_current?.tap.key == event.tap.key) return;
    _timer?.cancel();
    _opened = false;
    setState(() => _current = event);
    if (MediaQuery.disableAnimationsOf(context)) {
      _animation.value = 1;
    } else {
      _animation.forward(from: 0);
    }
    if (!MediaQuery.accessibleNavigationOf(context)) {
      _timer = Timer(widget.duration, _dismiss);
    }
  }

  Future<void> _dismiss() async {
    _timer?.cancel();
    final event = _current;
    if (event == null) return;
    if (!MediaQuery.disableAnimationsOf(context)) {
      try {
        await _animation.reverse().orCancel;
      } on TickerCanceled {
        return;
      }
    }
    if (mounted && identical(_current, event)) setState(() => _current = null);
  }

  void _open(ForegroundNotification event) {
    if (_opened || !identical(_current, event)) return;
    _opened = true;
    unawaited(_dismiss());
    widget.onOpen(event);
  }

  String _sourceLabel(ForegroundNotification event) {
    if (event.isPreview) return 'سنجوب · معاينة';
    final kind = NotificationDestination.resolve(
      event.tap.screen,
      event.tap.targetId,
      legacyOrder: true,
    ).kind;
    return switch (kind) {
      NotificationDestinationKind.order => 'سنجوب · تحديث الطلب',
      NotificationDestinationKind.offers => 'عروض سنجوب',
      _ => 'سنجوب',
    };
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (!_foreground && mounted) {
      _timer?.cancel();
      setState(() => _current = null);
      _animation.reset();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _subscription?.cancel();
    _animation.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      widget.child,
      if (_current case final event?)
        Positioned(
          top: MediaQuery.viewPaddingOf(context).top + 8,
          left: 12,
          right: 12,
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: SlideTransition(
                position: _slide,
                child: FadeTransition(
                  opacity: _animation,
                  child: Dismissible(
                    key: ValueKey(event.tap.key),
                    direction: DismissDirection.up,
                    onDismissed: (_) {
                      if (!identical(_current, event)) return;
                      _timer?.cancel();
                      setState(() => _current = null);
                    },
                    child: Semantics(
                      liveRegion: true,
                      container: true,
                      child: Material(
                        key: const ValueKey('foreground-notification'),
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        clipBehavior: Clip.antiAlias,
                        elevation: 9,
                        shadowColor: AppColors.navy.withValues(alpha: .23),
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: const Color(0xFFFFDFCD)),
                            gradient: const LinearGradient(
                              begin: AlignmentDirectional.centerStart,
                              end: AlignmentDirectional.centerEnd,
                              colors: [
                                Color(0xFFFFF5EF),
                                Colors.white,
                                Colors.white,
                              ],
                            ),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: InkWell(
                                  key: const ValueKey(
                                    'open-notification-banner',
                                  ),
                                  onTap: () => _open(event),
                                  child: Padding(
                                    padding:
                                        const EdgeInsetsDirectional.fromSTEB(
                                          12,
                                          12,
                                          0,
                                          12,
                                        ),
                                    child: Row(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.all(4),
                                          decoration: BoxDecoration(
                                            color: Colors.white,
                                            borderRadius: BorderRadius.circular(
                                              12,
                                            ),
                                            border: Border.all(
                                              color: const Color(0xFFFFE6D7),
                                            ),
                                          ),
                                          child: Image.asset(
                                            'assets/images/app_icon.png',
                                            width: 31,
                                            height: 31,
                                            fit: BoxFit.contain,
                                          ),
                                        ),
                                        const SizedBox(width: 10),
                                        Expanded(
                                          child: Column(
                                            mainAxisSize: MainAxisSize.min,
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                _sourceLabel(event),
                                                style: GoogleFonts.cairo(
                                                  fontSize: 10,
                                                  fontWeight: FontWeight.w800,
                                                  color: const Color(
                                                    0xFFA84A19,
                                                  ),
                                                ),
                                              ),
                                              const SizedBox(height: 2),
                                              Text(
                                                event.title,
                                                maxLines: 2,
                                                overflow: TextOverflow.ellipsis,
                                                style: GoogleFonts.cairo(
                                                  fontSize: 12.5,
                                                  height: 1.4,
                                                  fontWeight: FontWeight.w800,
                                                  color: AppColors.navy,
                                                ),
                                              ),
                                              if (event.body.isNotEmpty) ...[
                                                const SizedBox(height: 3),
                                                Text(
                                                  event.body,
                                                  maxLines: 2,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: GoogleFonts.cairo(
                                                    fontSize: 11,
                                                    height: 1.5,
                                                    fontWeight: FontWeight.w500,
                                                    color:
                                                        AppColors.textSecondary,
                                                  ),
                                                ),
                                              ],
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                              SizedBox(
                                width: 44,
                                height: 44,
                                child: Semantics(
                                  label: 'إغلاق التنبيه',
                                  button: true,
                                  child: IconButton(
                                    key: const ValueKey(
                                      'close-notification-banner',
                                    ),
                                    onPressed: _dismiss,
                                    icon: const Icon(
                                      Icons.close_rounded,
                                      size: 17,
                                      color: AppColors.textMuted,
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
                ),
              ),
            ),
          ),
        ),
    ],
  );
}
