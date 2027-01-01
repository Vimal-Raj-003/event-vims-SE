import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'vims_theme.dart';

class LiquidNavItem {
  final String label;
  final IconData icon;
  final bool isAnimatedScan;
  final int badge;

  const LiquidNavItem({
    required this.label,
    required this.icon,
    this.isAnimatedScan = false,
    this.badge = 0,
  });
}

/// Smoothly flips between a QR Code icon and a Visiting Card icon, synced with label
class AnimatedQrCardIcon extends StatelessWidget {
  final Color color;
  final double size;
  final bool showCard;

  const AnimatedQrCardIcon({
    super.key,
    required this.color,
    required this.showCard,
    this.size = 22,
  });

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 300),
      transitionBuilder: (child, anim) {
        final rot = Tween<double>(begin: math.pi / 2.4, end: 0).animate(
          CurvedAnimation(parent: anim, curve: Curves.easeOutCubic),
        );
        return AnimatedBuilder(
          animation: rot,
          builder: (_, __) => Transform(
            alignment: Alignment.center,
            transform: Matrix4.identity()
              ..setEntry(3, 2, 0.002)
              ..rotateY(rot.value),
            child: FadeTransition(opacity: anim, child: child),
          ),
        );
      },
      child: Icon(
        showCard ? Icons.contact_mail_outlined : Icons.qr_code_2_rounded,
        key: ValueKey(showCard),
        color: color,
        size: size,
      ),
    );
  }
}

/// Exact Curved-Dip Midnight Navy LiquidNavBar with spring-bounce raised Warm Sand/Bronze orb
class VimsLiquidNavBar extends StatefulWidget {
  final List<LiquidNavItem> items;
  final int activeIndex;
  final ValueChanged<int> onTap;

  const VimsLiquidNavBar({
    super.key,
    required this.items,
    required this.activeIndex,
    required this.onTap,
  });

  @override
  State<VimsLiquidNavBar> createState() => _VimsLiquidNavBarState();
}

class _VimsLiquidNavBarState extends State<VimsLiquidNavBar>
    with SingleTickerProviderStateMixin {
  static const double _overhang = 28;
  static const double _barHeight = 64;
  static const double _circleRadius = 25;
  static const double _gap = 7;
  static const double _shoulder = 18;

  late AnimationController _ctrl;
  late double _circleFrom;
  late double _dipFrom;
  late double _target;
  bool _showScanLabel = false;
  Timer? _lblTimer;

  @override
  void initState() {
    super.initState();
    _circleFrom = widget.activeIndex.toDouble();
    _dipFrom = widget.activeIndex.toDouble();
    _target = widget.activeIndex.toDouble();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 420),
      value: 1.0,
    );
    // Start animating right away after 700ms, then steady 1.8s QR <-> SCAN cycle (icon + label in sync)
    Future.delayed(const Duration(milliseconds: 700), () {
      if (!mounted) return;
      setState(() => _showScanLabel = true);
      _lblTimer = Timer.periodic(const Duration(milliseconds: 1800), (_) {
        if (mounted) setState(() => _showScanLabel = !_showScanLabel);
      });
    });
  }

  @override
  void didUpdateWidget(covariant VimsLiquidNavBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.activeIndex != widget.activeIndex) {
      final t = _ctrl.value;
      _circleFrom = _lerp(_circleFrom, _target, _easeOutBack((t / 0.85).clamp(0.0, 1.0)));
      _dipFrom = _lerp(_dipFrom, _target, _easeInOutCubic(((t - 0.1) / 0.9).clamp(0.0, 1.0)));
      _target = widget.activeIndex.toDouble();
      _ctrl.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    _lblTimer?.cancel();
    super.dispose();
  }

  static double _lerp(double a, double b, double t) => a + (b - a) * t;

  static double _easeOutBack(double t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * math.pow(t - 1, 3) + c1 * math.pow(t - 1, 2);
  }

  static double _easeInOutCubic(double t) {
    return t < 0.5 ? 4 * t * t * t : 1 - math.pow(-2 * t + 2, 3) / 2;
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.paddingOf(context).bottom;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final totalHeight = _overhang + _barHeight;
    final count = widget.items.length;

    return Padding(
      padding: EdgeInsets.fromLTRB(10, 0, 10, bottomInset > 0 ? bottomInset : 10),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 540),
          child: SizedBox(
            height: totalHeight,
            width: double.infinity,
            child: LayoutBuilder(
          builder: (context, constraints) {
            final width = constraints.maxWidth;
            final cellW = width / count;

            return AnimatedBuilder(
              animation: _ctrl,
              builder: (context, _) {
                final t = _ctrl.value;
                final circlePos = _lerp(
                  _circleFrom,
                  _target,
                  _easeOutBack((t / 0.85).clamp(0.0, 1.0)),
                );
                final dipPos = _lerp(
                  _dipFrom,
                  _target,
                  _easeInOutCubic(((t - 0.1) / 0.9).clamp(0.0, 1.0)),
                );
                final sink = math.sin(math.pi * t) * 9.0;

                final dipX = (dipPos + 0.5) * cellW;
                final orbX = (circlePos + 0.5) * cellW;
                final orbTop = _overhang + 4 + sink - _circleRadius;
                final activeItem = widget.items[widget.activeIndex];
                final activeLabel = activeItem.isAnimatedScan
                    ? (_showScanLabel ? 'SCAN' : 'QR')
                    : activeItem.label.toUpperCase();

                return Stack(
                  clipBehavior: Clip.none,
                  children: [
                    // Frosted Floating Glass Bar with Curved-Dip Silhouette & Gold Rim
                    Positioned.fill(
                      child: ClipPath(
                        clipper: _LiquidDipClipper(
                          dipX: dipX,
                          top: _overhang,
                          radius: _circleRadius + _gap,
                          shoulder: _shoulder,
                        ),
                        child: BackdropFilter(
                          filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                          child: Container(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: isDark
                                    ? [
                                        const Color(0xFF10203B).withValues(alpha: 0.84),
                                        VimsColors.midnight.withValues(alpha: 0.92),
                                      ]
                                    : [
                                        Colors.white.withValues(alpha: 0.86),
                                        const Color(0xFFF6F1E7).withValues(alpha: 0.92),
                                      ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    Positioned.fill(
                      child: CustomPaint(
                        painter: _LiquidDipPainter(
                          dipX: dipX,
                          top: _overhang,
                          radius: _circleRadius + _gap,
                          shoulder: _shoulder,
                          isDark: isDark,
                        ),
                      ),
                    ),

                    // Inactive tab icons + live notification count badge
                    for (int i = 0; i < count; i++)
                      Positioned(
                        left: i * cellW,
                        width: cellW,
                        top: _overhang,
                        height: _barHeight,
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () => widget.onTap(i),
                          child: AnimatedOpacity(
                            opacity: i == widget.activeIndex ? 0.0 : 1.0,
                            duration: const Duration(milliseconds: 140),
                            child: Center(
                              child: Stack(
                                clipBehavior: Clip.none,
                                children: [
                                  widget.items[i].isAnimatedScan
                                      ? AnimatedQrCardIcon(
                                          color: isDark
                                              ? const Color(0xFF94A3B8)
                                              : const Color(0xFF475569),
                                          showCard: _showScanLabel,
                                          size: 22,
                                        )
                                      : Icon(
                                          widget.items[i].icon,
                                          color: isDark
                                              ? const Color(0xFF94A3B8)
                                              : const Color(0xFF475569),
                                          size: 22,
                                        ),
                                  Positioned(
                                    right: -10,
                                    top: -7,
                                    child: _NavBadgePill(
                                      count: widget.items[i].badge,
                                      borderColor: isDark
                                          ? VimsColors.midnight
                                          : Colors.white,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),

                    // Active label centered beneath dip
                    Positioned(
                      left: dipX - 44,
                      width: 88,
                      top: _overhang + _circleRadius + _gap + 7,
                      child: IgnorePointer(
                        child: Text(
                          activeLabel,
                          textAlign: TextAlign.center,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 9.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.6,
                            color: isDark ? VimsColors.sand : VimsColors.navy,
                          ),
                        ),
                      ),
                    ),

                    // Raised Warm Sand / Bronze floating orb (+ live badge when active tab has pending requests)
                    Positioned(
                      left: orbX - _circleRadius,
                      top: orbTop,
                      width: _circleRadius * 2,
                      height: _circleRadius * 2,
                      child: GestureDetector(
                        onTap: () => widget.onTap(widget.activeIndex),
                        child: Stack(
                          clipBehavior: Clip.none,
                          children: [
                            Container(
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                gradient: const LinearGradient(
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                  colors: [
                                    Color(0xFFF2EBDA),
                                    VimsColors.sand,
                                    Color(0xFFC69B6D),
                                  ],
                                ),
                                border: Border.all(
                                  color: VimsColors.sand.withValues(alpha: 0.45),
                                  width: 2,
                                ),
                                boxShadow: [
                                  BoxShadow(
                                    color: const Color(0xFFC69B6D).withValues(alpha: 0.48),
                                    blurRadius: 18,
                                    offset: const Offset(0, 6),
                                  ),
                                  BoxShadow(
                                    color: VimsColors.midnight.withValues(alpha: 0.30),
                                    blurRadius: 10,
                                    offset: const Offset(0, 4),
                                  ),
                                ],
                              ),
                              child: Center(
                                child: activeItem.isAnimatedScan
                                    ? AnimatedQrCardIcon(
                                        color: VimsColors.midnight,
                                        showCard: _showScanLabel,
                                        size: 23,
                                      )
                                    : Icon(
                                        activeItem.icon,
                                        color: VimsColors.midnight,
                                        size: 23,
                                      ),
                              ),
                            ),
                            Positioned(
                              right: -4,
                              top: -4,
                              child: _NavBadgePill(
                                count: activeItem.badge,
                                borderColor: isDark
                                    ? VimsColors.midnight
                                    : Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                );
              },
            );
          },
        ),
          ),
        ),
      ),
    );
  }
}

Path _buildLiquidGlassPath(Size size, double dipX, double top, double radius, double shoulder) {
  final w = size.width;
  final h = size.height;
  final half = radius + shoulder;
  final depth = radius;
  const bottomR = 24.0;
  final corner = (dipX - half - 4).clamp(0.0, 22.0);
  final rightCorner = (w - (dipX + half) - 4).clamp(0.0, 22.0);

  final x0 = math.max(corner, dipX - half);
  final x1 = math.min(w - rightCorner, dipX + half);
  final c1x = dipX - half + shoulder * 0.9;
  final c2x = dipX - radius * 0.95;
  final c3x = dipX + radius * 0.95;
  final c4x = dipX + half - shoulder * 0.9;

  final path = Path();
  path.moveTo(0, top + corner);
  if (corner > 0) {
    path.quadraticBezierTo(0, top, corner, top);
  } else {
    path.lineTo(0, top);
  }
  path.lineTo(x0, top);
  path.cubicTo(c1x, top, c2x, top + depth, dipX, top + depth);
  path.cubicTo(c3x, top + depth, c4x, top, x1, top);
  path.lineTo(w - rightCorner, top);
  if (rightCorner > 0) {
    path.quadraticBezierTo(w, top, w, top + rightCorner);
  } else {
    path.lineTo(w, top);
  }
  path.lineTo(w, h - bottomR);
  path.quadraticBezierTo(w, h, w - bottomR, h);
  path.lineTo(bottomR, h);
  path.quadraticBezierTo(0, h, 0, h - bottomR);
  path.close();
  return path;
}

class _LiquidDipClipper extends CustomClipper<Path> {
  final double dipX;
  final double top;
  final double radius;
  final double shoulder;

  _LiquidDipClipper({
    required this.dipX,
    required this.top,
    required this.radius,
    required this.shoulder,
  });

  @override
  Path getClip(Size size) => _buildLiquidGlassPath(size, dipX, top, radius, shoulder);

  @override
  bool shouldReclip(covariant _LiquidDipClipper old) => old.dipX != dipX;
}

class _LiquidDipPainter extends CustomPainter {
  final double dipX;
  final double top;
  final double radius;
  final double shoulder;
  final bool isDark;

  _LiquidDipPainter({
    required this.dipX,
    required this.top,
    required this.radius,
    required this.shoulder,
    required this.isDark,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final path = _buildLiquidGlassPath(size, dipX, top, radius, shoulder);
    canvas.drawShadow(
      path,
      Colors.black.withValues(alpha: isDark ? 0.45 : 0.16),
      16,
      false,
    );
    final borderPaint = Paint()
      ..color = isDark
          ? VimsColors.gold.withValues(alpha: 0.28)
          : VimsColors.navy.withValues(alpha: 0.12)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.25;
    canvas.drawPath(path, borderPaint);
  }

  @override
  bool shouldRepaint(covariant _LiquidDipPainter old) =>
      old.dipX != dipX || old.isDark != isDark;
}

class _NavBadgePill extends StatelessWidget {
  final int count;
  final Color borderColor;

  const _NavBadgePill({
    required this.count,
    required this.borderColor,
  });

  @override
  Widget build(BuildContext context) {
    final visible = count > 0;
    final label = count > 99 ? '99+' : '$count';
    return IgnorePointer(
      child: AnimatedScale(
        scale: visible ? 1.0 : 0.0,
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOutBack,
        child: AnimatedOpacity(
          opacity: visible ? 1.0 : 0.0,
          duration: const Duration(milliseconds: 160),
          child: Container(
            constraints: const BoxConstraints(minWidth: 18, minHeight: 18),
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: VimsColors.rose,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: borderColor, width: 1.6),
              boxShadow: [
                BoxShadow(
                  color: VimsColors.rose.withValues(alpha: 0.55),
                  blurRadius: 8,
                  offset: const Offset(0, 2),
                ),
              ],
            ),
            child: Text(
              label,
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 9.5,
                fontWeight: FontWeight.w900,
                height: 1.05,
                fontFeatures: [FontFeature.tabularFigures()],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
