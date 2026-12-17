import 'dart:async';
import 'dart:math' as math;
import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../core/constants/colors.dart';
import '../../core/services/app_update_checker.dart';
import '../client/client_home_screen.dart';

/// Opening sequence: the Sangoub courier rides in on his scooter, brakes in
/// the middle, rides off, and the logo lands where he stood.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key, this.next});

  /// Screen shown afterwards; the customer home by default.
  final Widget? next;

  static const scooterAsset = 'assets/images/volt_scooter.webp';
  static const logoAsset = 'assets/images/app_icon.png';

  /// Length of the whole sequence before the home screen fades in.
  static const total = Duration(milliseconds: 3000);

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with TickerProviderStateMixin {
  late final AnimationController _story = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2400),
  );
  late final AnimationController _glow = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 4),
  );
  Timer? _leave;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final reduceMotion = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (reduceMotion) {
      _story.value = 1;
    } else {
      // Decode both images first so the ride never starts on a blank frame.
      Future.wait([
        precacheImage(const AssetImage(SplashScreen.scooterAsset), context),
        precacheImage(const AssetImage(SplashScreen.logoAsset), context),
      ]).whenComplete(() {
        if (!mounted) return;
        _story.forward();
        _glow.repeat();
      });
    }
    // Customers can browse as guests; authentication is requested at checkout.
    _leave = Timer(
      reduceMotion ? const Duration(milliseconds: 900) : SplashScreen.total,
      _goNext,
    );
  }

  void _goNext() {
    if (!mounted) return;
    Navigator.of(context).pushReplacement(
      PageRouteBuilder(
        pageBuilder: (context, animation, secondaryAnimation) =>
            widget.next ?? const ClientHomeScreen(),
        transitionsBuilder: (context, animation, secondaryAnimation, child) =>
            FadeTransition(opacity: animation, child: child),
        transitionDuration: const Duration(milliseconds: 450),
      ),
    );
    Future<void>.delayed(const Duration(seconds: 2), AppUpdateChecker.check);
  }

  @override
  void dispose() {
    _leave?.cancel();
    _story.dispose();
    _glow.dispose();
    super.dispose();
  }

  /// Progress of [t] through the window [start, end], eased by [curve].
  static double _phase(double t, double start, double end, Curve curve) =>
      curve.transform(((t - start) / (end - start)).clamp(0.0, 1.0));

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => AnimatedBuilder(
            animation: Listenable.merge([_story, _glow]),
            builder: (context, _) => _frame(constraints.maxWidth),
          ),
        ),
      ),
    );
  }

  Widget _frame(double width) {
    final t = _story.value;
    // Timeline (fraction of 2.4 s): ride in, brake, wave, ride off, logo.
    final rideIn = _phase(t, 0, .30, Curves.easeOutCubic);
    final rideOff = _phase(t, .44, .62, Curves.easeInCubic);
    final logo = _phase(t, .52, .80, Curves.easeOutBack);
    final logoFade = _phase(t, .52, .66, Curves.easeOut);
    final title = _phase(t, .68, .92, Curves.easeOutCubic);

    const scooterSize = 170.0;
    final offStage = width / 2 + scooterSize;
    // Shifted by half the streaks' width so the scooter itself stops centred.
    final dx = -offStage * (1 - rideIn) + offStage * rideOff - 23;
    // A little body roll: leaning back while braking, forward when leaving.
    final brake = math.sin(_phase(t, .22, .40, Curves.linear) * math.pi);
    final tilt = -0.10 * brake + 0.12 * rideOff;
    final bump = rideIn < 1 || rideOff > 0
        ? math.sin(t * 60) * 2.0
        : math.sin(_phase(t, .30, .44, Curves.linear) * math.pi) * -6;
    final moving = (rideIn < 1 ? 1 - rideIn : 0) + rideOff;
    final scooterVisible = rideOff < 1;

    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: width,
            height: 240,
            child: Stack(
              alignment: Alignment.center,
              clipBehavior: Clip.none,
              children: [
                if (logoFade > 0) ...[
                  Opacity(opacity: logoFade, child: _aura()),
                  Opacity(
                    opacity: logoFade,
                    child: Transform.scale(
                      scale: .6 + .4 * logo,
                      child: _logoCard(),
                    ),
                  ),
                ],
                if (scooterVisible)
                  Transform.translate(
                    offset: Offset(dx, bump),
                    child: Transform.rotate(
                      angle: tilt,
                      alignment: Alignment.bottomCenter,
                      // The scooter faces right, so the streaks trail on its
                      // left whatever the app's reading direction.
                      child: Row(
                        textDirection: TextDirection.ltr,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          _speedLines(moving.clamp(0.0, 1.0)),
                          Image.asset(
                            SplashScreen.scooterAsset,
                            key: const Key('splash-scooter'),
                            width: scooterSize,
                            height: scooterSize,
                            fit: BoxFit.contain,
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 28),
          Opacity(
            opacity: title,
            child: Transform.translate(
              offset: Offset(0, 14 * (1 - title)),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    'سنجوب ',
                    style: GoogleFonts.cairo(
                      fontSize: 26,
                      fontWeight: FontWeight.w900,
                      color: AppColors.primary,
                    ),
                  ),
                  Text(
                    'Sangoub',
                    style: GoogleFonts.cairo(
                      fontSize: 26,
                      fontWeight: FontWeight.w900,
                      color: AppColors.navy,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Short motion streaks trailing the scooter while it is moving.
  Widget _speedLines(double strength) => SizedBox(
    width: 46,
    height: 70,
    child: Opacity(
      opacity: strength,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          for (final length in const [30.0, 44.0, 24.0])
            Container(
              width: length * (.5 + .5 * strength),
              height: 4,
              margin: const EdgeInsets.symmetric(vertical: 5),
              decoration: BoxDecoration(
                color: AppColors.primary.withValues(alpha: .35),
                borderRadius: BorderRadius.circular(4),
              ),
            ),
        ],
      ),
    ),
  );

  Widget _aura() => Transform.rotate(
    angle: _glow.value * 2 * math.pi,
    child: ImageFiltered(
      imageFilter: ImageFilter.blur(sigmaX: 38, sigmaY: 38),
      child: Container(
        width: 170,
        height: 170,
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          gradient: SweepGradient(
            colors: [
              Color(0xFFFF5A00),
              Color(0xFFE11D48),
              Color(0xFF8B5CF6),
              Color(0xFF06B6D4),
              Color(0xFF10B981),
              Color(0xFFF59E0B),
              Color(0xFFFF5A00),
            ],
          ),
        ),
      ),
    ),
  );

  Widget _logoCard() => Container(
    width: 145,
    height: 145,
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(32),
      boxShadow: [
        BoxShadow(
          color: Colors.black.withValues(alpha: 0.08),
          blurRadius: 20,
          offset: const Offset(0, 8),
        ),
        BoxShadow(
          color: AppColors.primary.withValues(alpha: 0.15),
          blurRadius: 30,
          offset: const Offset(0, 10),
        ),
      ],
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(24),
      child: Image.asset(
        SplashScreen.logoAsset,
        key: const Key('splash-logo'),
        fit: BoxFit.contain,
      ),
    ),
  );
}
