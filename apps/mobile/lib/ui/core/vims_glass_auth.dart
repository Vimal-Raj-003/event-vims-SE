import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'vims_popups.dart';
import 'vims_theme.dart';

/// Shared ambient frosted-glass canvas for all VIMS login & registration screens.
/// Places soft radial light orbs behind BackdropFilter panels and applies
/// silky curvy (20px radius) translucent input styling automatically.
class VimsGlassAuthShell extends StatelessWidget {
  final Widget child;
  final Color topOrbColor;
  final Color bottomOrbColor;

  const VimsGlassAuthShell({
    super.key,
    required this.child,
    this.topOrbColor = VimsColors.tealLight,
    this.bottomOrbColor = VimsColors.gold,
  });

  @override
  Widget build(BuildContext context) {
    final baseTheme = Theme.of(context);
    final isDark = baseTheme.brightness == Brightness.dark;
    final glassInputBorder = OutlineInputBorder(
      borderRadius: BorderRadius.circular(20),
      borderSide: BorderSide(
        color: isDark
            ? Colors.white.withValues(alpha: 0.14)
            : VimsColors.midnight.withValues(alpha: 0.12),
        width: 1.15,
      ),
    );

    final curvyInputTheme = baseTheme.inputDecorationTheme.copyWith(
      filled: true,
      fillColor: isDark
          ? Colors.white.withValues(alpha: 0.06)
          : Colors.white.withValues(alpha: 0.72),
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 15),
      border: glassInputBorder,
      enabledBorder: glassInputBorder,
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(20),
        borderSide: BorderSide(
          color: isDark ? VimsColors.tealLight : VimsColors.teal,
          width: 1.65,
        ),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(20),
        borderSide: const BorderSide(color: VimsColors.rose, width: 1.3),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(20),
        borderSide: const BorderSide(color: VimsColors.rose, width: 1.65),
      ),
    );

    return Theme(
      data: baseTheme.copyWith(inputDecorationTheme: curvyInputTheme),
      child: Stack(
        children: [
          Positioned(
            top: -54,
            right: -54,
            child: IgnorePointer(
              child: Container(
                width: 240,
                height: 240,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      topOrbColor.withValues(alpha: isDark ? 0.24 : 0.26),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            bottom: 24,
            left: -68,
            child: IgnorePointer(
              child: Container(
                width: 250,
                height: 250,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      bottomOrbColor.withValues(alpha: isDark ? 0.18 : 0.24),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            top: 220,
            left: -40,
            child: IgnorePointer(
              child: Container(
                width: 160,
                height: 160,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      VimsColors.royal.withValues(alpha: isDark ? 0.22 : 0.08),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
          ),
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 500),
              child: child,
            ),
          ),
        ],
      ),
    );
  }
}

/// Smooth curvy (default 30px radius) frosted-glass panel using BackdropFilter.
class VimsCurvyGlassCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final Color? borderTint;
  final VoidCallback? onTap;

  const VimsCurvyGlassCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(20),
    this.radius = 30,
    this.borderTint,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final tint = borderTint ?? (isDark ? VimsColors.gold : Colors.white);

    final card = ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(radius),
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: isDark
                  ? [
                      const Color(0xFF172B4D).withValues(alpha: 0.74),
                      const Color(0xFF0C182E).withValues(alpha: 0.64),
                    ]
                  : [
                      Colors.white.withValues(alpha: 0.80),
                      const Color(0xFFFDFBF7).withValues(alpha: 0.66),
                    ],
            ),
            border: Border.all(
              color: tint.withValues(alpha: isDark ? 0.30 : 0.82),
              width: 1.25,
            ),
            boxShadow: [
              BoxShadow(
                color: isDark
                    ? Colors.black.withValues(alpha: 0.42)
                    : VimsColors.midnight.withValues(alpha: 0.08),
                blurRadius: 32,
                offset: const Offset(0, 14),
              ),
            ],
          ),
          child: child,
        ),
      ),
    );

    if (onTap == null) return card;
    return VimsPressScale(onTap: onTap, child: card);
  }
}

/// Curvy (30px radius) frosted midnight glass hero banner for login headers.
class VimsCurvyGlassBanner extends StatelessWidget {
  final Widget child;
  final Color accentColor;
  final List<Color>? gradientColors;
  final EdgeInsetsGeometry padding;

  const VimsCurvyGlassBanner({
    super.key,
    required this.child,
    this.accentColor = VimsColors.gold,
    this.gradientColors,
    this.padding = const EdgeInsets.symmetric(horizontal: 22, vertical: 22),
  });

  @override
  Widget build(BuildContext context) {
    final colors = gradientColors ??
        [
          VimsColors.midnight.withValues(alpha: 0.92),
          const Color(0xFF10284D).withValues(alpha: 0.88),
          const Color(0xFF0C3B48).withValues(alpha: 0.85),
        ];
    return ClipRRect(
      borderRadius: BorderRadius.circular(30),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(30),
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: colors,
            ),
            border: Border.all(
              color: accentColor.withValues(alpha: 0.36),
              width: 1.25,
            ),
            boxShadow: [
              BoxShadow(
                color: VimsColors.midnight.withValues(alpha: 0.34),
                blurRadius: 30,
                offset: const Offset(0, 14),
              ),
            ],
          ),
          child: Stack(
            children: [
              Positioned(
                right: -34,
                top: -34,
                child: IgnorePointer(
                  child: Container(
                    width: 130,
                    height: 130,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: RadialGradient(
                        colors: [
                          accentColor.withValues(alpha: 0.22),
                          Colors.transparent,
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Padding(padding: padding, child: child),
            ],
          ),
        ),
      ),
    );
  }
}

/// Silky pill-curvy (20px radius) tactile primary CTA button for glass login screens.
class VimsCurvyGlassButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final List<Color> gradient;
  final Color foregroundColor;

  const VimsCurvyGlassButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.gradient = const [Color(0xFF14B8A6), VimsColors.teal, Color(0xFF0F766E)],
    this.foregroundColor = Colors.white,
  });

  const VimsCurvyGlassButton.gold({
    super.key,
    required this.label,
    required this.onPressed,
  })  : gradient = const [Color(0xFFF3ECDC), VimsColors.sand, Color(0xFFC89E6F)],
        foregroundColor = VimsColors.midnight;

  @override
  Widget build(BuildContext context) {
    final disabled = onPressed == null;
    return VimsPressScale(
      onTap: onPressed,
      child: AnimatedOpacity(
        duration: const Duration(milliseconds: 160),
        opacity: disabled ? 0.58 : 1.0,
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: gradient,
            ),
            boxShadow: disabled
                ? null
                : [
                    BoxShadow(
                      color: gradient.last.withValues(alpha: 0.34),
                      blurRadius: 18,
                      offset: const Offset(0, 8),
                    ),
                  ],
          ),
          child: ElevatedButton(
            onPressed: onPressed,
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.transparent,
              disabledBackgroundColor: Colors.transparent,
              shadowColor: Colors.transparent,
              foregroundColor: foregroundColor,
              disabledForegroundColor: foregroundColor,
              padding: const EdgeInsets.symmetric(vertical: 15),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
            ),
            child: Text(
              label,
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
            ),
          ),
        ),
      ),
    );
  }
}
