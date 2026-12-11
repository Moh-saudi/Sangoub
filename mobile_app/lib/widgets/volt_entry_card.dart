import 'package:flutter/material.dart';

import '../screens/volt/volt_hub_screen.dart';

/// The floating Sangoub Volt launcher, as on the web storefront: the scooter
/// mascot in the corner opens Volt, and the small close mark above it hides
/// the launcher until the app is opened again.
class VoltFloatingLauncher extends StatefulWidget {
  const VoltFloatingLauncher({super.key});

  static void open(BuildContext context) => VoltHubScreen.open(context);

  @override
  State<VoltFloatingLauncher> createState() => _VoltFloatingLauncherState();
}

class _VoltFloatingLauncherState extends State<VoltFloatingLauncher> {
  static bool _hiddenThisSession = false;

  @override
  Widget build(BuildContext context) {
    if (_hiddenThisSession) return const SizedBox.shrink();
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Semantics(
          button: true,
          label: 'إخفاء سنجوب فولت',
          child: ExcludeSemantics(
            child: InkResponse(
              onTap: () => setState(() => _hiddenThisSession = true),
              radius: 22,
              child: SizedBox.square(
                dimension: 36,
                child: Center(
                  child: DecoratedBox(
                    decoration: const BoxDecoration(
                      color: Colors.white,
                      shape: BoxShape.circle,
                      boxShadow: [
                        BoxShadow(
                          color: Color(0x2E0F172A),
                          blurRadius: 8,
                          offset: Offset(0, 2),
                        ),
                      ],
                    ),
                    child: const SizedBox.square(
                      dimension: 24,
                      child: Icon(
                        Icons.close_rounded,
                        size: 14,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        Tooltip(
          message: 'افتح سنجوب فولت',
          child: Semantics(
            button: true,
            label: 'افتح سنجوب فولت',
            child: ExcludeSemantics(
              child: InkResponse(
                key: const Key('volt-launcher'),
                onTap: () => VoltFloatingLauncher.open(context),
                radius: 46,
                child: Image.asset(
                  'assets/images/volt_scooter.webp',
                  width: 84,
                  height: 84,
                  fit: BoxFit.contain,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
