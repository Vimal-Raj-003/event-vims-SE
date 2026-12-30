import 'dart:async';
import 'dart:math' as math;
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
    final totalHeight = _overhang + _barHeight;
    final count = widget.items.length;

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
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
                      Positioned.fill(
                        child: CustomPaint(
                          painter: _LiquidDipPainter(
                            dipX: dipX,
                            top: _overhang,
                            radius: _circleRadius + _gap,
                            shoulder: _shoulder,
                          ),
                        ),
                      ),

                      // Inactive tab icons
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
                                child: widget.items[i].isAnimatedScan
                                    ? AnimatedQrCardIcon(
                                        color: const Color(0xFF94A3B8),
                                        showCard: _showScanLabel,
                                        size: 22,
                                      )
                                    : Icon(
                                        widget.items[i].icon,
                                        color: const Color(0xFF94A3B8),
                                        size: 22,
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
                            style: const TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.6,
                              color: VimsColors.sand,
                            ),
                          ),
                        ),
                      ),

                      // Raised Warm Sand / Bronze floating orb
                      Positioned(
                        left: orbX - _circleRadius,
                        top: orbTop,
                        width: _circleRadius * 2,
                        height: _circleRadius * 2,
                        child: GestureDetector(
                          onTap: () => widget.onTap(widget.activeIndex),
                          child: Container(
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
                                color: VimsColors.sand.withValues(alpha: 0.35),
                                width: 2,
                              ),
                              boxShadow: [
                                BoxShadow(
                                  color: const Color(0xFFC69B6D).withValues(alpha: 0.52),
                                  blurRadius: 20,
                                  offset: const Offset(0, 7),
                                ),
                                BoxShadow(
                                  color: VimsColors.midnight.withValues(alpha: 0.35),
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
                        ),
                      ),
                    ],
                  );
                },
              );
            },
          ),
        ),
        if (bottomInset > 0)
          Container(
            height: bottomInset,
            width: double.infinity,
            color: VimsColors.midnight,
          ),
      ],
    );
  }
}

class _LiquidDipPainter extends CustomPainter {
  final double dipX;
  final double top;
  final double radius;
  final double shoulder;

  _LiquidDipPainter({
    required this.dipX,
    required this.top,
    required this.radius,
    required this.shoulder,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final half = radius + shoulder;
    final depth = radius;
    final corner = (dipX - half - 4).clamp(0.0, 18.0);
    final rightCorner = (w - (dipX + half) - 4).clamp(0.0, 18.0);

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
    path.lineTo(w, h);
    path.lineTo(0, h);
    path.close();

    canvas.drawShadow(path, Colors.black.withValues(alpha: 0.45), 14, false);
    final paint = Paint()
      ..color = VimsColors.midnight
      ..style = PaintingStyle.fill;
    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(covariant _LiquidDipPainter old) => old.dipX != dipX;
}
