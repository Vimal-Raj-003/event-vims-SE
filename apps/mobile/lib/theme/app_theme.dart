import 'package:flutter/material.dart';

class AppColors {
  static const bg = Color(0xFFF4F8FF);
  static const card = Color(0xFFFFFFFF);
  static const primary = Color(0xFF2563EB);
  static const primaryDark = Color(0xFF1D4ED8);
  static const primarySoft = Color(0xFFEFF6FF);
  static const primaryBorder = Color(0xFFDBEAFE);

  static const emerald = Color(0xFF10B981);
  static const emeraldSoft = Color(0xFFECFDF5);
  static const emeraldBorder = Color(0xFFD1FAE5);

  static const amber = Color(0xFFD97706);
  static const amberSoft = Color(0xFFFEF3C7);

  static const coral = Color(0xFFEF4444);
  static const coralSoft = Color(0xFFFEF2F2);
  static const coralBorder = Color(0xFFFECACA);

  static const text = Color(0xFF0F172A);
  static const textMuted = Color(0xFF64748B);
  static const border = Color(0xFFE2E8F0);
}

const List<String> kEventCategories = [
  'Software',
  'Logistics',
  'Content Creator',
  'Sales & Executive',
  'Marketing',
  'Finance',
  'Healthcare',
  'Manufacturing',
  'Consulting',
  'Other',
];

ThemeData buildAppTheme() {
  return ThemeData(
    useMaterial3: true,
    scaffoldBackgroundColor: AppColors.bg,
    colorScheme: ColorScheme.fromSeed(
      seedColor: AppColors.primary,
      surface: AppColors.card,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.bg,
      elevation: 0,
      foregroundColor: AppColors.text,
    ),
  );
}
