import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/screens/splash/splash_screen.dart';
import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);

  Widget app({bool reduceMotion = false}) => MaterialApp(
    builder: (context, child) => MediaQuery(
      data: MediaQuery.of(context).copyWith(disableAnimations: reduceMotion),
      child: Directionality(textDirection: TextDirection.rtl, child: child!),
    ),
    home: const SplashScreen(next: Scaffold(body: Text('home'))),
  );

  testWidgets('the courier rides through, then the logo and home appear', (
    tester,
  ) async {
    // The timer to the home screen lives on the fake clock; the image
    // precache needs real time to decode the assets.
    await tester.pumpWidget(app());
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 300)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 900));
    expect(find.byKey(const Key('splash-scooter')), findsOneWidget);
    expect(find.byKey(const Key('splash-logo')), findsNothing);
    await tester.pump(const Duration(milliseconds: 1500));
    expect(find.byKey(const Key('splash-scooter')), findsNothing);
    expect(find.byKey(const Key('splash-logo')), findsOneWidget);
    await tester.pump(SplashScreen.total);
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('home'), findsOneWidget);
  });

  testWidgets('reduced motion skips the ride and shows the logo at once', (
    tester,
  ) async {
    await tester.pumpWidget(app(reduceMotion: true));
    await tester.pump();
    expect(find.byKey(const Key('splash-scooter')), findsNothing);
    expect(find.byKey(const Key('splash-logo')), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('home'), findsOneWidget);
  });
}
