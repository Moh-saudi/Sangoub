import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../constants/colors.dart';

class AppTheme {
  static const catalogMetadataSize = 10.0;
  static const catalogTitleSize = 12.0;
  static const catalogPriceSize = 14.0;
  static const filterLabelSize = 11.0;
  static const categoryLogoSize = 56.0;
  static const storeLogoSize = 70.0;
  static const storeLogoRadius = 14.0;
  static const storeLogoLabelGap = 6.0;
  static const storeTileWidth = 84.0;
  static const storeTileSpacing = 8.0;

  static double logoTileHeight(
    TextScaler scaler, {
    double size = storeLogoSize,
  }) =>
      size +
      storeLogoLabelGap +
      (scaler.scale(catalogTitleSize) * 2.6).ceilToDouble() +
      4;

  static Widget compactTypography(BuildContext context, Widget child) {
    final media = MediaQuery.of(context);
    // The app keeps its own compact sizes: a large system font-size setting
    // does not enlarge it (a smaller one still applies).
    final platform = media.textScaler.clamp(maxScaleFactor: 1.0);
    return MediaQuery(
      data: media.copyWith(
        textScaler: _CompactTextScaler(platform, media.textScaler),
      ),
      child: child,
    );
  }

  /// The phone's own text setting, before [compactTypography] shrank it.
  static TextScaler systemTextScaler(BuildContext context) {
    final scaler = MediaQuery.textScalerOf(context);
    return scaler is _CompactTextScaler ? scaler.system : scaler;
  }

  static ThemeData get lightTheme {
    final baseTextTheme = GoogleFonts.cairoTextTheme();

    return ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: AppColors.primary,
        primary: AppColors.primary,
        secondary: AppColors.navy,
        surface: AppColors.surface,
        // Seeded containers come out pink; sheets, menus and dialogs are white.
        surfaceContainerLow: Colors.white,
        surfaceContainer: Colors.white,
        surfaceContainerHigh: Colors.white,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        titleTextStyle: GoogleFonts.cairo(
          fontSize: 17,
          fontWeight: FontWeight.w800,
          color: AppColors.navy,
        ),
        contentTextStyle: GoogleFonts.cairo(
          fontSize: 13,
          height: 1.6,
          color: AppColors.textSecondary,
        ),
        actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: GoogleFonts.cairo(
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: GoogleFonts.cairo(
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      scaffoldBackgroundColor: AppColors.background,
      textTheme: baseTextTheme.copyWith(
        displayLarge: GoogleFonts.cairo(
          fontSize: 28,
          fontWeight: FontWeight.bold,
          color: AppColors.textPrimary,
        ),
        titleLarge: GoogleFonts.cairo(
          fontSize: 20,
          fontWeight: FontWeight.w700,
          color: AppColors.textPrimary,
        ),
        titleMedium: GoogleFonts.cairo(
          fontSize: 16,
          fontWeight: FontWeight.w600,
          color: AppColors.textPrimary,
        ),
        bodyLarge: GoogleFonts.cairo(
          fontSize: 15,
          color: AppColors.textPrimary,
        ),
        bodyMedium: GoogleFonts.cairo(
          fontSize: 13,
          color: AppColors.textSecondary,
        ),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        iconTheme: const IconThemeData(color: AppColors.navy),
        titleTextStyle: GoogleFonts.cairo(
          fontSize: 18,
          fontWeight: FontWeight.bold,
          color: AppColors.navy,
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.primary,
          foregroundColor: Colors.white,
          minimumSize: const Size(0, 50),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          textStyle: GoogleFonts.cairo(
            fontSize: 16,
            fontWeight: FontWeight.bold,
          ),
          elevation: 2,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppColors.primary, width: 2),
        ),
        hintStyle: GoogleFonts.cairo(color: AppColors.textMuted, fontSize: 14),
      ),
    );
  }
}

class _CompactTextScaler extends TextScaler {
  const _CompactTextScaler(this.platform, this.system);

  static const _appTextFactor = 0.88;

  final TextScaler platform;

  /// What the phone asks for, larger sizes included.
  final TextScaler system;

  @override
  double scale(double fontSize) {
    // Keep small labels legible and compress the scale progressively up to headlines.
    final size = fontSize <= 10
        ? fontSize
        : (fontSize <= 20 ? 10 + (fontSize - 10) * 0.6 : fontSize * 0.8);
    // The whole app reads one step smaller than the raw design sizes, while
    // labels never drop below 10 before the phone's own setting applies.
    return platform.scale(
      fontSize <= 10 ? size : math.max(10, size * _appTextFactor),
    );
  }

  @override
  double get textScaleFactor => scale(14) / 14;

  @override
  bool operator ==(Object other) =>
      other is _CompactTextScaler &&
      other.platform == platform &&
      other.system == system;

  @override
  int get hashCode => Object.hash(platform, system);
}
