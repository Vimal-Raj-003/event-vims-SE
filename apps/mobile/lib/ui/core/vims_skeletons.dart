import 'package:flutter/material.dart';
import 'vims_theme.dart';

/// Animated midnight-glass / warm-ivory shimmer sweep for skeleton placeholders.
class VimsShimmer extends StatefulWidget {
  final Widget child;
  final Duration period;

  const VimsShimmer({
    super.key,
    required this.child,
    this.period = const Duration(milliseconds: 1450),
  });

  @override
  State<VimsShimmer> createState() => _VimsShimmerState();
}

class _VimsShimmerState extends State<VimsShimmer> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: widget.period)..repeat();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return AnimatedBuilder(
      animation: _ctrl,
      child: widget.child,
      builder: (context, child) {
        final slide = -1.2 + (_ctrl.value * 2.4);
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (bounds) {
            return LinearGradient(
              begin: Alignment(slide - 0.65, -0.35),
              end: Alignment(slide + 0.65, 0.35),
              colors: isDark
                  ? [
                      Colors.white.withValues(alpha: 0.02),
                      VimsColors.gold.withValues(alpha: 0.14),
                      Colors.white.withValues(alpha: 0.16),
                      VimsColors.tealLight.withValues(alpha: 0.10),
                      Colors.white.withValues(alpha: 0.02),
                    ]
                  : [
                      Colors.white.withValues(alpha: 0.0),
                      Colors.white.withValues(alpha: 0.65),
                      VimsColors.gold.withValues(alpha: 0.16),
                      Colors.white.withValues(alpha: 0.0),
                    ],
            ).createShader(bounds);
          },
          child: child,
        );
      },
    );
  }
}

/// Frosted glass shimmer block used inside skeleton placeholders.
class VimsShimmerBox extends StatelessWidget {
  final double? width;
  final double height;
  final double radius;
  final bool circle;

  const VimsShimmerBox({
    super.key,
    this.width,
    required this.height,
    this.radius = 10,
    this.circle = false,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      width: circle ? height : width,
      height: height,
      decoration: BoxDecoration(
        shape: circle ? BoxShape.circle : BoxShape.rectangle,
        borderRadius: circle ? null : BorderRadius.circular(radius),
        color: isDark
            ? const Color(0xFF1A2D4F).withValues(alpha: 0.72)
            : const Color(0xFFE7E0D2),
      ),
    );
  }
}

/// Sleek midnight-glass list skeleton (avatar + text lines + optional pill action).
class VimsListSkeleton extends StatelessWidget {
  final int count;
  final bool showAvatar;
  final bool showTrailingPill;
  final EdgeInsetsGeometry padding;

  const VimsListSkeleton({
    super.key,
    this.count = 4,
    this.showAvatar = true,
    this.showTrailingPill = true,
    this.padding = EdgeInsets.zero,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Padding(
      padding: padding,
      child: VimsShimmer(
        child: Column(
          children: List.generate(count, (index) {
            final titleFrac = index.isEven ? 0.56 : 0.44;
            final subFrac = index % 3 == 0 ? 0.78 : 0.64;
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(13),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                color: isDark
                    ? Colors.white.withValues(alpha: 0.045)
                    : Colors.white.withValues(alpha: 0.78),
                border: Border.all(
                  color: isDark
                      ? VimsColors.gold.withValues(alpha: 0.14)
                      : VimsColors.sandBorder,
                ),
              ),
              child: Row(
                children: [
                  if (showAvatar) ...[
                    const VimsShimmerBox(height: 40, circle: true),
                    const SizedBox(width: 11),
                  ],
                  Expanded(
                    child: LayoutBuilder(
                      builder: (context, constraints) {
                        final maxW = constraints.maxWidth;
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            VimsShimmerBox(width: maxW * titleFrac, height: 13, radius: 7),
                            const SizedBox(height: 7),
                            VimsShimmerBox(width: maxW * subFrac, height: 10, radius: 6),
                            const SizedBox(height: 6),
                            VimsShimmerBox(width: maxW * 0.36, height: 9, radius: 6),
                          ],
                        );
                      },
                    ),
                  ),
                  if (showTrailingPill) ...[
                    const SizedBox(width: 10),
                    const VimsShimmerBox(width: 66, height: 30, radius: 12),
                  ],
                ],
              ),
            );
          }),
        ),
      ),
    );
  }
}

/// Sleek full-dashboard midnight-glass skeleton (Hero card + KPI grid + list cards).
class VimsDashboardSkeleton extends StatelessWidget {
  final EdgeInsetsGeometry padding;

  const VimsDashboardSkeleton({
    super.key,
    this.padding = const EdgeInsets.fromLTRB(16, 14, 16, 96),
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return ListView(
      physics: const NeverScrollableScrollPhysics(),
      padding: padding,
      children: [
        VimsShimmer(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Hero Banner Skeleton
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(24),
                  color: isDark
                      ? const Color(0xFF0E203F).withValues(alpha: 0.78)
                      : Colors.white.withValues(alpha: 0.85),
                  border: Border.all(
                    color: isDark
                        ? VimsColors.gold.withValues(alpha: 0.20)
                        : VimsColors.sandBorder,
                  ),
                ),
                child: const Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          VimsShimmerBox(width: 100, height: 11, radius: 6),
                          SizedBox(height: 10),
                          VimsShimmerBox(width: 185, height: 20, radius: 8),
                          SizedBox(height: 8),
                          VimsShimmerBox(width: 140, height: 11, radius: 6),
                        ],
                      ),
                    ),
                    SizedBox(width: 12),
                    VimsShimmerBox(height: 60, circle: true),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 2x2 KPI Grid Skeleton
              Row(
                children: [
                  Expanded(child: _kpiTile(isDark)),
                  const SizedBox(width: 10),
                  Expanded(child: _kpiTile(isDark)),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(child: _kpiTile(isDark)),
                  const SizedBox(width: 10),
                  Expanded(child: _kpiTile(isDark)),
                ],
              ),
              const SizedBox(height: 16),

              // Chart / Feature Card Skeleton
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(20),
                  color: isDark
                      ? Colors.white.withValues(alpha: 0.045)
                      : Colors.white.withValues(alpha: 0.82),
                  border: Border.all(
                    color: isDark
                        ? VimsColors.gold.withValues(alpha: 0.14)
                        : VimsColors.sandBorder,
                  ),
                ),
                child: const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    VimsShimmerBox(width: 140, height: 14, radius: 7),
                    SizedBox(height: 12),
                    VimsShimmerBox(width: double.infinity, height: 92, radius: 14),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        const VimsListSkeleton(count: 3, showAvatar: true, showTrailingPill: true),
      ],
    );
  }

  Widget _kpiTile(bool isDark) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(18),
        color: isDark
            ? Colors.white.withValues(alpha: 0.045)
            : Colors.white.withValues(alpha: 0.82),
        border: Border.all(
          color: isDark
              ? VimsColors.gold.withValues(alpha: 0.14)
              : VimsColors.sandBorder,
        ),
      ),
      child: const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          VimsShimmerBox(width: 68, height: 10, radius: 5),
          SizedBox(height: 10),
          VimsShimmerBox(width: 48, height: 22, radius: 7),
          SizedBox(height: 7),
          VimsShimmerBox(width: 90, height: 9, radius: 5),
        ],
      ),
    );
  }
}

/// Sleek digital business card & profile skeleton.
class VimsProfileSkeleton extends StatelessWidget {
  const VimsProfileSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return ListView(
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
      children: [
        VimsShimmer(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  VimsShimmerBox(width: 130, height: 20, radius: 8),
                  VimsShimmerBox(width: 92, height: 28, radius: 12),
                ],
              ),
              const SizedBox(height: 14),
              Container(
                height: 210,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(24),
                  color: isDark
                      ? const Color(0xFF0E203F).withValues(alpha: 0.80)
                      : Colors.white.withValues(alpha: 0.88),
                  border: Border.all(
                    color: isDark
                        ? VimsColors.gold.withValues(alpha: 0.22)
                        : VimsColors.sandBorder,
                  ),
                ),
                child: const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        VimsShimmerBox(height: 48, circle: true),
                        SizedBox(width: 12),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            VimsShimmerBox(width: 140, height: 16, radius: 7),
                            SizedBox(height: 8),
                            VimsShimmerBox(width: 100, height: 11, radius: 6),
                          ],
                        ),
                      ],
                    ),
                    Spacer(),
                    VimsShimmerBox(width: 190, height: 11, radius: 6),
                    SizedBox(height: 8),
                    VimsShimmerBox(width: 150, height: 11, radius: 6),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              const Row(
                children: [
                  Expanded(child: VimsShimmerBox(height: 44, radius: 14)),
                  SizedBox(width: 10),
                  Expanded(child: VimsShimmerBox(height: 44, radius: 14)),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        const VimsListSkeleton(count: 3, showAvatar: false, showTrailingPill: false),
      ],
    );
  }
}

/// Sleek alternating frosted-glass chat bubble shimmer skeleton.
class VimsChatSkeleton extends StatelessWidget {
  const VimsChatSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    return VimsShimmer(
      child: ListView(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 18),
        children: const [
          Align(
            alignment: Alignment.centerLeft,
            child: VimsShimmerBox(width: 210, height: 48, radius: 18),
          ),
          SizedBox(height: 12),
          Align(
            alignment: Alignment.centerRight,
            child: VimsShimmerBox(width: 185, height: 42, radius: 18),
          ),
          SizedBox(height: 12),
          Align(
            alignment: Alignment.centerLeft,
            child: VimsShimmerBox(width: 240, height: 60, radius: 18),
          ),
          SizedBox(height: 12),
          Align(
            alignment: Alignment.centerRight,
            child: VimsShimmerBox(width: 150, height: 38, radius: 18),
          ),
        ],
      ),
    );
  }
}

/// Guided midnight-glass empty state card with icon, clear copy, and optional action CTA(s).
class VimsEmptyStateCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Color accentColor;
  final String? actionLabel;
  final IconData? actionIcon;
  final VoidCallback? onAction;
  final String? secondaryLabel;
  final VoidCallback? onSecondary;
  final bool compact;

  const VimsEmptyStateCard({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    this.accentColor = VimsColors.tealLight,
    this.actionLabel,
    this.actionIcon,
    this.onAction,
    this.secondaryLabel,
    this.onSecondary,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      width: double.infinity,
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 16 : 20,
        vertical: compact ? 18 : 24,
      ),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: isDark
            ? LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  const Color(0xFF0E1D39).withValues(alpha: 0.72),
                  const Color(0xFF0B162C).withValues(alpha: 0.88),
                ],
              )
            : const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFFFFFFFF), Color(0xFFF9F5EC)],
              ),
        border: Border.all(
          color: isDark
              ? accentColor.withValues(alpha: 0.24)
              : VimsColors.sandBorder,
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: compact ? 44 : 52,
            height: compact ? 44 : 52,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              color: accentColor.withValues(alpha: isDark ? 0.16 : 0.12),
              border: Border.all(color: accentColor.withValues(alpha: 0.34)),
            ),
            child: Icon(icon, color: accentColor, size: compact ? 22 : 25),
          ),
          SizedBox(height: compact ? 10 : 12),
          Text(
            title,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: compact ? 14 : 15,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 5),
          Text(
            subtitle,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 12,
              height: 1.4,
              color: VimsColors.mutedDark,
            ),
          ),
          if (actionLabel != null && onAction != null) ...[
            SizedBox(height: compact ? 12 : 15),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                ElevatedButton.icon(
                  onPressed: onAction,
                  icon: Icon(actionIcon ?? Icons.arrow_forward_rounded, size: 16),
                  label: Text(
                    actionLabel!,
                    style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                  ),
                ),
                if (secondaryLabel != null && onSecondary != null)
                  OutlinedButton(
                    onPressed: onSecondary,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                      side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.42)),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                    ),
                    child: Text(
                      secondaryLabel!,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
