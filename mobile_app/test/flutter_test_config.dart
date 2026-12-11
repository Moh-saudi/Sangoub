import 'dart:async';

import 'package:google_fonts/google_fonts.dart';

/// Tests read Cairo from the bundled assets. Without this, a test that does
/// not load the bundled fonts makes google_fonts download Cairo, and on CI
/// that late download can land after the test ends and fail it.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  GoogleFonts.config.allowRuntimeFetching = false;
  await testMain();
}
