import 'dart:math' as math;
import 'package:flutter/material.dart';

/// Authentic VIMS Events Editorial Enterprise Palette
class VimsColors {
  static const midnight = Color(0xFF0A1628);
  static const obsidian = Color(0xFF050911);
  static const navy = Color(0xFF0E1F3D);
  static const royal = Color(0xFF1B3B7A);
  static const slateCardTop = Color(0xFF13223B);
  static const slateCardBot = Color(0xFF0E1A2F);

  static const cream = Color(0xFFF7F4EE);
  static const linen = Color(0xFFEFE9DC);
  static const sand = Color(0xFFE6DEC8);
  static const gold = Color(0xFFD4B483);
  static const bronze = Color(0xFF9A6B3F);
  static const sandBorder = Color(0xFFD9CEB8);

  static const teal = Color(0xFF0D9488);
  static const tealLight = Color(0xFF5EEAD4);
  static const emerald = Color(0xFF10B981);
  static const rose = Color(0xFFBE123C);
  static const amber = Color(0xFFD97706);

  static const mutedLight = Color(0xFF5C6B82);
  static const mutedDark = Color(0xFF94A3B8);
}

enum CardFinish { navy, ivory, obsidian }

const List<String> kConnectCategories = [
  'Software',
  'Manufacturing',
  'Finance',
  'Healthcare',
  'Real Estate',
  'Consulting',
  'Retail',
  'Education',
  'Marketing',
  'Startup',
];

ThemeData buildVimsLightTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.light,
    scaffoldBackgroundColor: VimsColors.cream,
    colorScheme: const ColorScheme.light(
      primary: VimsColors.navy,
      secondary: VimsColors.teal,
      surface: Colors.white,
      error: VimsColors.rose,
    ),
    cardColor: Colors.white,
    dividerColor: VimsColors.sandBorder,
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: VimsColors.midnight,
      contentTextStyle: const TextStyle(
        color: Colors.white,
        fontSize: 12.5,
        fontWeight: FontWeight.w700,
      ),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: VimsColors.cream,
      hintStyle: TextStyle(color: VimsColors.mutedLight.withValues(alpha: 0.65), fontSize: 13.5),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: VimsColors.sandBorder),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: VimsColors.sandBorder),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: VimsColors.teal, width: 1.5),
      ),
    ),
  );
}

ThemeData buildVimsDarkTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: VimsColors.obsidian,
    colorScheme: const ColorScheme.dark(
      primary: VimsColors.gold,
      secondary: VimsColors.tealLight,
      surface: VimsColors.slateCardTop,
      error: Color(0xFFF43F5E),
    ),
    cardColor: VimsColors.slateCardTop,
    dividerColor: VimsColors.gold.withValues(alpha: 0.22),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: const Color(0xFF13284A),
      contentTextStyle: const TextStyle(
        color: Colors.white,
        fontSize: 12.5,
        fontWeight: FontWeight.w700,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.32)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xFF0B1526),
      hintStyle: TextStyle(color: VimsColors.mutedDark.withValues(alpha: 0.55), fontSize: 13.5),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: VimsColors.gold.withValues(alpha: 0.22)),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: VimsColors.gold.withValues(alpha: 0.22)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: VimsColors.tealLight, width: 1.5),
      ),
    ),
  );
}

/// Editorial enterprise `ios-glass` card container matching original VIMS UI
class VimsGlassCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final VoidCallback? onTap;

  const VimsGlassCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 24,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final box = Container(
      padding: padding,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: isDark
              ? const [VimsColors.slateCardTop, VimsColors.slateCardBot]
              : const [Colors.white, Color(0xFFFDFCF9)],
        ),
        border: Border.all(
          color: isDark
              ? VimsColors.gold.withValues(alpha: 0.22)
              : VimsColors.sandBorder.withValues(alpha: 0.85),
        ),
        boxShadow: [
          BoxShadow(
            color: isDark
                ? Colors.black.withValues(alpha: 0.45)
                : VimsColors.midnight.withValues(alpha: 0.08),
            blurRadius: 24,
            offset: const Offset(0, 10),
          ),
        ],
      ),
      child: child,
    );
    if (onTap == null) return box;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(radius),
        child: box,
      ),
    );
  }
}

/// Centered 430px iOS phone frame on desktop, full-bleed on mobile phones
class VimsPhoneCanvas extends StatelessWidget {
  final Widget child;

  const VimsPhoneCanvas({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final screenWidth = MediaQuery.sizeOf(context).width;
    final isDesktop = screenWidth > 500;

    return Container(
      decoration: BoxDecoration(
        color: isDark ? VimsColors.obsidian : VimsColors.cream,
        gradient: RadialGradient(
          center: const Alignment(-0.7, -0.85),
          radius: 1.3,
          colors: isDark
              ? [
                  VimsColors.royal.withValues(alpha: 0.22),
                  VimsColors.obsidian,
                ]
              : [
                  VimsColors.gold.withValues(alpha: 0.12),
                  VimsColors.cream,
                ],
        ),
      ),
      child: Center(
        child: Container(
          width: double.infinity,
          constraints: const BoxConstraints(maxWidth: 460),
          margin: isDesktop ? const EdgeInsets.symmetric(vertical: 14) : EdgeInsets.zero,
          decoration: isDesktop
              ? BoxDecoration(
                  color: isDark ? VimsColors.obsidian : VimsColors.cream,
                  borderRadius: BorderRadius.circular(34),
                  border: Border.all(
                    color: isDark
                        ? VimsColors.gold.withValues(alpha: 0.26)
                        : const Color(0xFFDFD7C4),
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: isDark ? 0.65 : 0.24),
                      blurRadius: 56,
                      offset: const Offset(0, 20),
                    ),
                  ],
                )
              : BoxDecoration(
                  color: isDark ? VimsColors.obsidian : VimsColors.cream,
                ),
          clipBehavior: isDesktop ? Clip.antiAlias : Clip.none,
          child: child,
        ),
      ),
    );
  }
}

/// Consistent circular VIMS logo badge styled in the Midnight Navy & Champagne Gold palette.
class VimsLogoBadge extends StatelessWidget {
  final double size;
  final Color? borderColor;

  const VimsLogoBadge({
    super.key,
    this.size = 32,
    this.borderColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: VimsColors.midnight,
        border: Border.all(
          color: borderColor ?? VimsColors.gold.withValues(alpha: 0.50),
          width: size >= 44 ? 1.5 : 1.1,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.30),
            blurRadius: size >= 44 ? 16 : 6,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      child: ClipOval(
        child: Image.asset(
          'assets/logo.png',
          width: size,
          height: size,
          fit: BoxFit.cover,
        ),
      ),
    );
  }
}

/// Animated circular VIMS logo emblem for the Login / Welcome screen:
/// spring pop-in entrance + gentle breathing glow + delicate rotating gold-to-teal halo arc.
class VimsAnimatedLogo extends StatefulWidget {
  final double size;

  const VimsAnimatedLogo({super.key, this.size = 58});

  @override
  State<VimsAnimatedLogo> createState() => _VimsAnimatedLogoState();
}

class _VimsAnimatedLogoState extends State<VimsAnimatedLogo>
    with TickerProviderStateMixin {
  late final AnimationController _enterCtrl;
  late final AnimationController _loopCtrl;
  late final Animation<double> _enterScale;
  late final Animation<double> _enterFade;

  @override
  void initState() {
    super.initState();
    _enterCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 520),
    )..forward();
    _enterScale = Tween<double>(begin: 0.72, end: 1.0).animate(
      CurvedAnimation(parent: _enterCtrl, curve: Curves.easeOutBack),
    );
    _enterFade = CurvedAnimation(
      parent: _enterCtrl,
      curve: const Interval(0.0, 0.75, curve: Curves.easeOut),
    );
    _loopCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 3600),
    )..repeat();
  }

  @override
  void dispose() {
    _enterCtrl.dispose();
    _loopCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final outer = widget.size + 14;
    return AnimatedBuilder(
      animation: Listenable.merge([_enterCtrl, _loopCtrl]),
      builder: (_, child) {
        final angle = _loopCtrl.value * math.pi * 2;
        final pulse = 0.5 + 0.5 * math.sin(angle);
        return Opacity(
          opacity: _enterFade.value.clamp(0.0, 1.0),
          child: Transform.scale(
            scale: _enterScale.value,
            child: SizedBox(
              width: outer,
              height: outer,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Container(
                    width: outer,
                    height: outer,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: RadialGradient(
                        colors: [
                          VimsColors.tealLight.withValues(alpha: 0.14 + pulse * 0.10),
                          VimsColors.gold.withValues(alpha: 0.08 + pulse * 0.06),
                          Colors.transparent,
                        ],
                      ),
                    ),
                  ),
                  Transform.rotate(
                    angle: angle,
                    child: CustomPaint(
                      size: Size(outer, outer),
                      painter: _VimsHaloArcPainter(),
                    ),
                  ),
                  child!,
                ],
              ),
            ),
          ),
        );
      },
      child: VimsLogoBadge(size: widget.size),
    );
  }
}

class _VimsHaloArcPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.0
      ..strokeCap = StrokeCap.round
      ..shader = const SweepGradient(
        startAngle: 0,
        endAngle: math.pi * 2,
        colors: [
          Color(0x00D4B483),
          VimsColors.gold,
          VimsColors.tealLight,
          Color(0x005EEAD4),
        ],
        stops: [0.0, 0.35, 0.65, 1.0],
      ).createShader(rect);
    canvas.drawArc(
      rect.deflate(2.0),
      0,
      math.pi * 1.15,
      false,
      paint,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
