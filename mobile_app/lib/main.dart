import 'dart:async';

import 'package:flutter/material.dart';
import 'package:app_links/app_links.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:provider/provider.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'firebase_options.dart';
import 'core/services/notification_service.dart';
import 'core/services/supabase_service.dart';
import 'core/services/visitor_tracker.dart';
import 'core/theme/app_theme.dart';
import 'providers/auth_provider.dart';
import 'providers/app_config_provider.dart';
import 'providers/catalog_provider.dart';
import 'providers/cart_provider.dart';
import 'providers/orders_provider.dart';
import 'providers/favorites_provider.dart';
import 'providers/notification_inbox_provider.dart';
import 'providers/customer_shell_controller.dart';
import 'screens/splash/splash_screen.dart';
import 'screens/auth/password_recovery_screen.dart';
import 'widgets/notification_banner_host.dart';

final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Release builds keep diagnostics out of the device log, where other tools
  // could read error text that carries URLs, ids or server messages.
  if (kReleaseMode) debugPrint = (String? message, {int? wrapWidth}) {};
  AppLinks();
  GoogleFonts.config.allowRuntimeFetching = false;
  for (final weight in FontWeight.values.skip(1)) {
    GoogleFonts.cairo(fontWeight: weight);
  }
  // Bundled fonts load from assets; a timeout keeps a font problem from
  // holding the launch screen forever.
  try {
    await GoogleFonts.pendingFonts().timeout(const Duration(seconds: 5));
  } catch (e) {
    debugPrint('Font preload notice: $e');
  }
  await initializeDateFormatting('ar_EG');
  LicenseRegistry.addLicense(() async* {
    final license = await rootBundle.loadString('assets/fonts/OFL.txt');
    yield LicenseEntryWithLineBreaks(const ['Cairo'], license);
  });
  LicenseRegistry.addLicense(() async* {
    final license = await rootBundle.loadString('assets/licenses/LUCIDE.txt');
    yield LicenseEntryWithLineBreaks(const ['Lucide'], license);
  });
  await SupabaseService.initialize();
  SharedPreferences? cartPreferences;
  try {
    cartPreferences = await SharedPreferences.getInstance();
  } catch (_) {
    // The current session can still use the cart when storage is unavailable.
  }
  unawaited(VisitorTracker.recordDailyVisit(preferences: cartPreferences));
  // The site version has no phone notifications: Firebase messaging stays off
  // in a browser and the app's in-page banners still show order updates.
  if (!kIsWeb) {
    try {
      // تهيئة نظام الإشعارات ودفع التنبيهات FCM. Notifications must never block
      // the first frame; on a slow device the chain finishes in the background.
      final notificationsReady = Firebase.initializeApp(
        options: DefaultFirebaseOptions.currentPlatform,
      ).then((_) => NotificationService.instance.initialize());
      await notificationsReady.timeout(const Duration(seconds: 8));
    } catch (e) {
      debugPrint('Firebase/Notification initialization notice: $e');
    }
  }

  runApp(
    MultiProvider(
      providers: [
        Provider(create: (_) => CustomerShellController()),
        ChangeNotifierProvider(create: (_) => AuthProvider()),
        ChangeNotifierProxyProvider<AuthProvider, NotificationInboxProvider>(
          create: (_) => NotificationInboxProvider(
            changes: NotificationService.inboxUpdates,
          ),
          update: (_, auth, inbox) =>
              inbox!..setAccount(auth.authenticatedUserId),
        ),
        ChangeNotifierProvider(
          create: (_) => AppConfigProvider(preferences: cartPreferences),
        ),
        ChangeNotifierProxyProvider<AppConfigProvider, CatalogProvider>(
          create: (_) => CatalogProvider(),
          update: (_, config, catalog) => catalog!
            ..configureVisibility(
              categories: config.disabledCategories,
              storeTypes: config.disabledStoreTypes,
              archivedStoreIds: config.archivedStoreIds,
              newAppStoreIds: config.newAppStoreIds,
            ),
        ),
        ChangeNotifierProxyProvider<AuthProvider, CartProvider>(
          create: (_) => CartProvider(preferences: cartPreferences),
          update: (_, auth, cart) =>
              cart!..setAccount(auth.authenticatedUserId),
        ),
        ChangeNotifierProvider(create: (_) => OrdersProvider()),
        ChangeNotifierProvider(create: (_) => FavoritesProvider()),
      ],
      child: const SangoubApp(),
    ),
  );
}

class SangoubApp extends StatelessWidget {
  const SangoubApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: appNavigatorKey,
      title: 'Sangoub',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      // Arabic RTL localization settings
      locale: const Locale('ar', 'EG'),
      supportedLocales: const [Locale('ar', 'EG'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      builder: (context, child) {
        final auth = context.watch<AuthProvider>();
        final content = Directionality(
          textDirection: TextDirection.rtl,
          child: NotificationBannerHost(
            events: NotificationService.foregroundBanners,
            ownerId: auth.authenticatedUserId,
            onOpen: (notification) =>
                NotificationService.instance.openBanner(notification),
            child: Stack(
              fit: StackFit.expand,
              children: [
                Offstage(
                  offstage: auth.isRecoveringPassword,
                  child: ExcludeFocus(
                    excluding: auth.isRecoveringPassword,
                    child: child!,
                  ),
                ),
                if (auth.isRecoveringPassword) const PasswordRecoveryScreen(),
              ],
            ),
          ),
        );
        return _PhoneFrame(child: AppTheme.compactTypography(context, content));
      },
      home: const SplashScreen(),
    );
  }
}

/// On a wide browser window the site shows the app in a phone-width column,
/// so every screen keeps the layout it has on a phone.
class _PhoneFrame extends StatelessWidget {
  const _PhoneFrame({required this.child});

  static const maxWidth = 480.0;

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    if (!kIsWeb || media.size.width <= maxWidth) return child;
    return ColoredBox(
      color: const Color(0xFFE9ECF2),
      child: Center(
        child: SizedBox(
          width: maxWidth,
          child: MediaQuery(
            data: media.copyWith(size: Size(maxWidth, media.size.height)),
            child: ClipRect(child: child),
          ),
        ),
      ),
    );
  }
}
