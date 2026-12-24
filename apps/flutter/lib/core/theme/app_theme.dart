import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class VimsColors {
  // Editorial Midnight Navy & Warm Cream Palette
  static const Color midnight = Color(0xFF0A1628);
  static const Color navy = Color(0xFF0E1F3D);
  static const Color royal = Color(0xFF1B3B7A);
  static const Color cream = Color(0xFFF7F4EE);
  static const Color linen = Color(0xFFEFE9DC);
  static const Color sand = Color(0xFFE6DEC8);
  static const Color sandDeep = Color(0xFFC8B99B);
  static const Color bronze = Color(0xFF9A6B3F);
  static const Color bronzeLight = Color(0xFFC69B6D);

  // Backwards-compatible aliases
  static const Color primary = navy;
  static const Color primaryLight = royal;
  static const Color primaryDark = midnight;

  // Role Accents
  static const Color attendeeEmerald = Color(0xFF0F766E);
  static const Color organiserIndigo = royal;
  static const Color adminRose = Color(0xFFBE123C);

  // Semantic
  static const Color success = Color(0xFF0F766E);
  static const Color warning = Color(0xFFB45309);
  static const Color danger = Color(0xFFBE123C);
  static const Color info = royal;

  // Neutrals Light (Warm Cream & Sand)
  static const Color lightBg = cream;
  static const Color lightSurface = Color(0xFFFFFFFF);
  static const Color lightBorder = Color(0xFFDFD7C4);
  static const Color lightText = midnight;
  static const Color lightMuted = Color(0xFF53627A);

  // Neutrals Dark (Deep Midnight Navy)
  static const Color darkBg = Color(0xFF07101E);
  static const Color darkSurface = Color(0xFF0D1B30);
  static const Color darkBorder = Color(0xFF1D2E49);
  static const Color darkText = Color(0xFFF5F0E6);
  static const Color darkMuted = Color(0xFF94A3B8);
}

class AppTheme {
  static ThemeData light() {
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      colorScheme: ColorScheme.fromSeed(
        seedColor: VimsColors.navy,
        brightness: Brightness.light,
        primary: VimsColors.navy,
        onPrimary: VimsColors.cream,
        secondary: VimsColors.sand,
        onSecondary: VimsColors.midnight,
        surface: VimsColors.lightSurface,
        error: VimsColors.danger,
      ),
      scaffoldBackgroundColor: VimsColors.lightBg,
    );

    return base.copyWith(
      textTheme: GoogleFonts.plusJakartaSansTextTheme(base.textTheme).apply(
        bodyColor: VimsColors.lightText,
        displayColor: VimsColors.lightText,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: VimsColors.cream,
        foregroundColor: VimsColors.midnight,
        elevation: 0,
        scrolledUnderElevation: 1,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: GoogleFonts.plusJakartaSans(
          fontSize: 16,
          fontWeight: FontWeight.w800,
          color: VimsColors.midnight,
        ),
      ),
      cardTheme: CardThemeData(
        color: VimsColors.lightSurface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: VimsColors.lightBorder),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.lightBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.lightBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.navy, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.danger),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: VimsColors.navy,
          foregroundColor: VimsColors.cream,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 15),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: GoogleFonts.plusJakartaSans(
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: VimsColors.navy,
          backgroundColor: Colors.white,
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
          side: const BorderSide(color: VimsColors.lightBorder),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: GoogleFonts.plusJakartaSans(
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      chipTheme: base.chipTheme.copyWith(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
      dividerTheme: const DividerThemeData(
        color: VimsColors.lightBorder,
        thickness: 1,
        space: 1,
      ),
    );
  }

  static ThemeData dark() {
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: ColorScheme.fromSeed(
        seedColor: VimsColors.sand,
        brightness: Brightness.dark,
        primary: VimsColors.sand,
        onPrimary: VimsColors.midnight,
        secondary: VimsColors.royal,
        surface: VimsColors.darkSurface,
        error: VimsColors.danger,
      ),
      scaffoldBackgroundColor: VimsColors.darkBg,
    );

    return base.copyWith(
      textTheme: GoogleFonts.plusJakartaSansTextTheme(base.textTheme).apply(
        bodyColor: VimsColors.darkText,
        displayColor: VimsColors.darkText,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: VimsColors.darkBg,
        foregroundColor: VimsColors.darkText,
        elevation: 0,
        scrolledUnderElevation: 1,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: GoogleFonts.plusJakartaSans(
          fontSize: 16,
          fontWeight: FontWeight.w800,
          color: VimsColors.darkText,
        ),
      ),
      cardTheme: CardThemeData(
        color: VimsColors.darkSurface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: VimsColors.darkBorder),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: const Color(0xFF13243E),
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.darkBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.darkBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: VimsColors.sand, width: 1.5),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: VimsColors.sand,
          foregroundColor: VimsColors.midnight,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 15),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: GoogleFonts.plusJakartaSans(
            fontSize: 14,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: VimsColors.darkText,
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
          side: const BorderSide(color: VimsColors.darkBorder),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
      ),
      dividerTheme: const DividerThemeData(
        color: VimsColors.darkBorder,
        thickness: 1,
        space: 1,
      ),
    );
  }
}
