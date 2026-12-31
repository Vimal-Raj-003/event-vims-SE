import 'dart:async';
import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'vims_theme.dart';

/// Tactile iOS-style press scale wrapper for cards and action buttons.
/// Presses instantaneously on pointer down and springs smoothly back on release.
class VimsPressScale extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  final double pressedScale;

  const VimsPressScale({
    super.key,
    required this.child,
    this.onTap,
    this.pressedScale = 0.968,
  });

  @override
  State<VimsPressScale> createState() => _VimsPressScaleState();
}

class _VimsPressScaleState extends State<VimsPressScale> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final reduced = MediaQuery.disableAnimationsOf(context);
    return Listener(
      onPointerDown: widget.onTap != null ? (_) => setState(() => _pressed = true) : null,
      onPointerUp: (_) {
        if (_pressed) setState(() => _pressed = false);
      },
      onPointerCancel: (_) {
        if (_pressed) setState(() => _pressed = false);
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedScale(
          scale: (_pressed && !reduced) ? widget.pressedScale : 1.0,
          duration: Duration(milliseconds: _pressed ? 70 : 210),
          curve: _pressed ? Curves.easeOut : Curves.easeOutBack,
          child: widget.child,
        ),
      ),
    );
  }
}

/// Staggered spring pop-up entrance for cards, sections, and flash cards.
/// Animates strictly transform (scale + translateY) and opacity.
class VimsPopIn extends StatefulWidget {
  final Widget child;
  final int delayMs;
  final double beginScale;
  final double beginOffsetY;
  final Duration duration;

  const VimsPopIn({
    super.key,
    required this.child,
    this.delayMs = 0,
    this.beginScale = 0.93,
    this.beginOffsetY = 16,
    this.duration = const Duration(milliseconds: 340),
  });

  @override
  State<VimsPopIn> createState() => _VimsPopInState();
}

class _VimsPopInState extends State<VimsPopIn> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  late final Animation<double> _scaleAnim;
  late final Animation<double> _offsetAnim;
  late final Animation<double> _fadeAnim;
  Timer? _delayTimer;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: widget.duration);
    _scaleAnim = Tween<double>(begin: widget.beginScale, end: 1.0).animate(
      CurvedAnimation(parent: _ctrl, curve: Curves.easeOutBack),
    );
    _offsetAnim = Tween<double>(begin: widget.beginOffsetY, end: 0.0).animate(
      CurvedAnimation(parent: _ctrl, curve: const Cubic(0.22, 1, 0.36, 1)),
    );
    _fadeAnim = Tween<double>(begin: 0.0, end: 1.0).animate(
      CurvedAnimation(parent: _ctrl, curve: const Interval(0.0, 0.65, curve: Curves.easeOut)),
    );

    final delay = widget.delayMs.clamp(0, 320);
    if (delay == 0) {
      _ctrl.forward();
    } else {
      _delayTimer = Timer(Duration(milliseconds: delay), () {
        if (mounted) _ctrl.forward();
      });
    }
  }

  @override
  void dispose() {
    _delayTimer?.cancel();
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) {
      return widget.child;
    }
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, child) => Opacity(
        opacity: _fadeAnim.value.clamp(0.0, 1.0),
        child: Transform.translate(
          offset: Offset(0, _offsetAnim.value),
          child: Transform.scale(
            scale: _scaleAnim.value,
            alignment: Alignment.center,
            child: child,
          ),
        ),
      ),
      child: widget.child,
    );
  }
}

/// Spring-animated frosted glass modal dialog framed inside the phone canvas width.
Future<T?> showVimsGlassDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool barrierDismissible = true,
  double maxWidth = 404,
}) {
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: barrierDismissible,
    barrierLabel: 'Dismiss',
    barrierColor: Colors.black.withValues(alpha: 0.56),
    transitionDuration: const Duration(milliseconds: 280),
    pageBuilder: (ctx, _, __) => Center(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
          child: Material(
            color: Colors.transparent,
            child: builder(ctx),
          ),
        ),
      ),
    ),
    transitionBuilder: (ctx, anim, __, child) {
      final reduced = MediaQuery.disableAnimationsOf(ctx);
      final fade = CurvedAnimation(parent: anim, curve: Curves.easeOut);
      final scale = Tween<double>(begin: 0.88, end: 1.0).animate(
        CurvedAnimation(
          parent: anim,
          curve: Curves.easeOutBack,
          reverseCurve: Curves.easeInCubic,
        ),
      );
      final slideY = Tween<double>(begin: 22.0, end: 0.0).animate(
        CurvedAnimation(parent: anim, curve: const Cubic(0.22, 1, 0.36, 1)),
      );
      return Stack(
        children: [
          Positioned.fill(
            child: BackdropFilter(
              filter: ImageFilter.blur(
                sigmaX: 8 * fade.value,
                sigmaY: 8 * fade.value,
              ),
              child: const SizedBox.expand(),
            ),
          ),
          FadeTransition(
            opacity: fade,
            child: reduced
                ? child
                : AnimatedBuilder(
                    animation: anim,
                    builder: (_, c) => Transform.translate(
                      offset: Offset(0, slideY.value),
                      child: Transform.scale(scale: scale.value, child: c),
                    ),
                    child: child,
                  ),
          ),
        ],
      );
    },
  );
}

/// Frosted glass shell for modal popup dialogs.
class VimsPopupSurface extends StatelessWidget {
  final Widget child;
  final Color? borderTint;
  final EdgeInsetsGeometry padding;

  const VimsPopupSurface({
    super.key,
    required this.child,
    this.borderTint,
    this.padding = const EdgeInsets.fromLTRB(20, 20, 20, 18),
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final tint = borderTint ?? (isDark ? VimsColors.gold : VimsColors.sandBorder);

    return ClipRRect(
      borderRadius: BorderRadius.circular(26),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(26),
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: isDark
                  ? [
                      const Color(0xFF142542).withValues(alpha: 0.96),
                      const Color(0xFF0B1629).withValues(alpha: 0.98),
                    ]
                  : [
                      Colors.white.withValues(alpha: 0.98),
                      const Color(0xFFFBF8F2).withValues(alpha: 0.97),
                    ],
            ),
            border: Border.all(
              color: tint.withValues(alpha: isDark ? 0.38 : 0.65),
              width: 1.2,
            ),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: isDark ? 0.58 : 0.20),
                blurRadius: 34,
                offset: const Offset(0, 16),
              ),
            ],
          ),
          child: child,
        ),
      ),
    );
  }
}

/// Spring-animated confirmation popup replacing plain Material AlertDialog.
Future<bool?> showVimsConfirmPopup({
  required BuildContext context,
  required String title,
  required String message,
  required String confirmLabel,
  String cancelLabel = 'Cancel',
  Color accentColor = VimsColors.teal,
  Color confirmTextColor = Colors.white,
  IconData icon = Icons.help_outline_rounded,
  Widget? extraContent,
}) {
  return showVimsGlassDialog<bool>(
    context: context,
    builder: (ctx) {
      final isDark = Theme.of(ctx).brightness == Brightness.dark;
      return VimsPopupSurface(
        borderTint: accentColor,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: accentColor.withValues(alpha: 0.16),
                    border: Border.all(color: accentColor.withValues(alpha: 0.45)),
                  ),
                  child: Icon(icon, color: accentColor, size: 21),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontSize: 16.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.2,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text(
              message,
              style: TextStyle(
                fontSize: 13,
                height: 1.4,
                color: isDark ? const Color(0xFFCBD5E1) : VimsColors.mutedLight,
              ),
            ),
            if (extraContent != null) ...[
              const SizedBox(height: 12),
              extraContent,
            ],
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.of(ctx).pop(false),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      side: BorderSide(
                        color: isDark
                            ? VimsColors.gold.withValues(alpha: 0.28)
                            : VimsColors.sandBorder,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    child: Text(
                      cancelLabel,
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton(
                    onPressed: () => Navigator.of(ctx).pop(true),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: accentColor,
                      foregroundColor: confirmTextColor,
                      elevation: 0,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    child: Text(
                      confirmLabel,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    },
  );
}

/// Spring-animated floating frosted glass bottom sheet framed inside the phone canvas.
Future<T?> showVimsGlassSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  String? title,
}) {
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'Close sheet',
    barrierColor: Colors.black.withValues(alpha: 0.54),
    transitionDuration: const Duration(milliseconds: 300),
    pageBuilder: (ctx, _, __) {
      final isDark = Theme.of(ctx).brightness == Brightness.dark;
      final bottomPad = MediaQuery.paddingOf(ctx).bottom;
      return Align(
        alignment: Alignment.bottomCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 444),
          child: Padding(
            padding: EdgeInsets.fromLTRB(10, 0, 10, bottomPad > 0 ? bottomPad + 6 : 14),
            child: Material(
              color: Colors.transparent,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(28),
                child: BackdropFilter(
                  filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 22),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(28),
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: isDark
                            ? [
                                const Color(0xFF142542).withValues(alpha: 0.96),
                                const Color(0xFF0A1527).withValues(alpha: 0.98),
                              ]
                            : [
                                Colors.white.withValues(alpha: 0.98),
                                const Color(0xFFF9F6EE).withValues(alpha: 0.98),
                              ],
                      ),
                      border: Border.all(
                        color: isDark
                            ? VimsColors.gold.withValues(alpha: 0.30)
                            : VimsColors.sandBorder,
                        width: 1.15,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: isDark ? 0.55 : 0.18),
                          blurRadius: 34,
                          offset: const Offset(0, -6),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Center(
                          child: Container(
                            width: 40,
                            height: 4,
                            margin: const EdgeInsets.only(bottom: 12),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(999),
                              color: isDark
                                  ? VimsColors.gold.withValues(alpha: 0.34)
                                  : VimsColors.sandBorder,
                            ),
                          ),
                        ),
                        if (title != null) ...[
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                title,
                                style: const TextStyle(
                                  fontSize: 16.5,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              IconButton(
                                onPressed: () => Navigator.of(ctx).pop(),
                                icon: const Icon(Icons.close_rounded, size: 20),
                                padding: EdgeInsets.zero,
                                constraints: const BoxConstraints(),
                              ),
                            ],
                          ),
                          const SizedBox(height: 12),
                        ],
                        builder(ctx),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    },
    transitionBuilder: (ctx, anim, __, child) {
      final reduced = MediaQuery.disableAnimationsOf(ctx);
      final fade = CurvedAnimation(parent: anim, curve: Curves.easeOut);
      final slide = Tween<Offset>(
        begin: const Offset(0, 0.22),
        end: Offset.zero,
      ).animate(CurvedAnimation(parent: anim, curve: const Cubic(0.22, 1, 0.36, 1)));
      final scale = Tween<double>(begin: 0.94, end: 1.0).animate(
        CurvedAnimation(parent: anim, curve: Curves.easeOutBack),
      );
      return Stack(
        children: [
          Positioned.fill(
            child: BackdropFilter(
              filter: ImageFilter.blur(
                sigmaX: 7 * fade.value,
                sigmaY: 7 * fade.value,
              ),
              child: const SizedBox.expand(),
            ),
          ),
          FadeTransition(
            opacity: fade,
            child: reduced
                ? child
                : SlideTransition(
                    position: slide,
                    child: ScaleTransition(
                      scale: scale,
                      alignment: Alignment.bottomCenter,
                      child: child,
                    ),
                  ),
          ),
        ],
      );
    },
  );
}

/// Brief spring-animated green checkmark popup shown on successful login / verification
/// before automatically entering the portal.
Future<void> showVimsSuccessTick(
  BuildContext context, {
  String label = 'Verified',
  Duration hold = const Duration(milliseconds: 650),
}) async {
  if (!context.mounted) return;
  final nav = Navigator.of(context, rootNavigator: true);
  var closed = false;
  Future.delayed(hold, () {
    if (!closed && nav.canPop()) {
      closed = true;
      nav.pop();
    }
  });
  await showVimsGlassDialog<void>(
    context: context,
    barrierDismissible: false,
    maxWidth: 230,
    builder: (_) => VimsPopupSurface(
      borderTint: VimsColors.emerald,
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 22),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 58,
            height: 58,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: VimsColors.emerald.withValues(alpha: 0.18),
              border: Border.all(color: VimsColors.emerald, width: 2.2),
            ),
            child: const Icon(
              Icons.check_rounded,
              color: VimsColors.emerald,
              size: 34,
            ),
          ),
          if (label.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              label,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ],
      ),
    ),
  );
  closed = true;
}
