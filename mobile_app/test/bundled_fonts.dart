import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';

Future<void> loadBundledTestFonts() async {
  TestWidgetsFlutterBinding.ensureInitialized();
  GoogleFonts.config.allowRuntimeFetching = false;
  for (final weight in FontWeight.values.skip(1)) {
    GoogleFonts.cairo(fontWeight: weight);
  }
  await GoogleFonts.pendingFonts();
  final icons = FontLoader('MaterialIcons')
    ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'));
  await icons.load();
  final lucide = FontLoader('SangoubLucide')
    ..addFont(rootBundle.load('assets/icons/SangoubLucide.ttf'));
  await lucide.load();
}
