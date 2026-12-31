import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'vims_theme.dart';

class EventTimePoint {
  final String label;
  final int value;
  final String detail;

  const EventTimePoint({
    required this.label,
    required this.value,
    this.detail = '',
  });
}

class InteractionLogItem {
  final String name;
  final String subtitle;
  final String status;
  final String timeLabel;
  final Color accent;

  const InteractionLogItem({
    required this.name,
    required this.subtitle,
    required this.status,
    required this.timeLabel,
    required this.accent,
  });
}

/// Recharts-styled smooth monotone Area Chart with dashed CartesianGrid,
/// gradient fill, interactive tap tooltip, and peak-time highlight badge.
class VimsAreaAnalyticsChart extends StatefulWidget {
  final String title;
  final String peakBadge;
  final List<EventTimePoint> points;
  final Color strokeColor;

  const VimsAreaAnalyticsChart({
    super.key,
    required this.title,
    required this.peakBadge,
    required this.points,
    this.strokeColor = VimsColors.tealLight,
  });

  @override
  State<VimsAreaAnalyticsChart> createState() => _VimsAreaAnalyticsChartState();
}

class _VimsAreaAnalyticsChartState extends State<VimsAreaAnalyticsChart> {
  int _selected = -1;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final pts = widget.points;
    final activeIdx = (_selected >= 0 && _selected < pts.length)
        ? _selected
        : _peakIndex(pts);
    final active = pts.isNotEmpty ? pts[activeIdx] : null;

    return VimsGlassCard(
      radius: 22,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  widget.title,
                  style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
                ),
              ),
              if (widget.peakBadge.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: widget.strokeColor.withValues(alpha: 0.14),
                    border: Border.all(color: widget.strokeColor.withValues(alpha: 0.35)),
                  ),
                  child: Text(
                    widget.peakBadge,
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      color: isDark ? widget.strokeColor : VimsColors.teal,
                    ),
                  ),
                ),
            ],
          ),
          if (active != null) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(10),
                color: isDark
                    ? Colors.white.withValues(alpha: 0.05)
                    : VimsColors.cream,
                border: Border.all(
                  color: widget.strokeColor.withValues(alpha: 0.25),
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: widget.strokeColor,
                    ),
                  ),
                  const SizedBox(width: 7),
                  Text(
                    '${active.label}: ${active.value}${active.detail.isNotEmpty ? ' · ${active.detail}' : ''}',
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          SizedBox(
            height: 158,
            width: double.infinity,
            child: LayoutBuilder(
              builder: (ctx, box) {
                return GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTapDown: (d) => _selectFromX(d.localPosition.dx, box.maxWidth, pts.length),
                  onHorizontalDragUpdate: (d) =>
                      _selectFromX(d.localPosition.dx, box.maxWidth, pts.length),
                  child: CustomPaint(
                    painter: _RechartsAreaPainter(
                      points: pts,
                      selectedIndex: activeIdx,
                      strokeColor: isDark ? widget.strokeColor : VimsColors.teal,
                      gridColor: isDark
                          ? Colors.white.withValues(alpha: 0.09)
                          : VimsColors.navy.withValues(alpha: 0.09),
                      labelColor: isDark ? VimsColors.mutedDark : VimsColors.mutedLight,
                      dotCenterColor: isDark ? VimsColors.midnight : Colors.white,
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  int _peakIndex(List<EventTimePoint> pts) {
    if (pts.isEmpty) return 0;
    int best = 0;
    for (int i = 1; i < pts.length; i++) {
      if (pts[i].value > pts[best].value) best = i;
    }
    return best;
  }

  void _selectFromX(double dx, double width, int count) {
    if (count <= 1) return;
    const leftPad = 28.0;
    const rightPad = 10.0;
    final usable = math.max(1.0, width - leftPad - rightPad);
    final t = ((dx - leftPad) / usable).clamp(0.0, 1.0);
    final idx = (t * (count - 1)).round().clamp(0, count - 1);
    if (idx != _selected) setState(() => _selected = idx);
  }
}

class _RechartsAreaPainter extends CustomPainter {
  final List<EventTimePoint> points;
  final int selectedIndex;
  final Color strokeColor;
  final Color gridColor;
  final Color labelColor;
  final Color dotCenterColor;

  _RechartsAreaPainter({
    required this.points,
    required this.selectedIndex,
    required this.strokeColor,
    required this.gridColor,
    required this.labelColor,
    required this.dotCenterColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    if (points.isEmpty) return;
    const leftPad = 28.0;
    const rightPad = 10.0;
    const topPad = 10.0;
    const bottomPad = 24.0;

    final chartW = math.max(1.0, size.width - leftPad - rightPad);
    final chartH = math.max(1.0, size.height - topPad - bottomPad);

    int maxVal = 1;
    for (final p in points) {
      if (p.value > maxVal) maxVal = p.value;
    }
    final niceMax = ((maxVal + 3) ~/ 4) * 4;
    final yMax = math.max(4, niceMax);

    // Dashed horizontal CartesianGrid + Y-axis labels
    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    const steps = 4;
    for (int i = 0; i <= steps; i++) {
      final y = topPad + chartH * (i / steps);
      // Dashed line
      double x = leftPad;
      while (x < size.width - rightPad) {
        canvas.drawLine(
          Offset(x, y),
          Offset(math.min(x + 4, size.width - rightPad), y),
          gridPaint,
        );
        x += 8;
      }
      final tickVal = (yMax * (steps - i) / steps).round();
      final tp = TextPainter(
        text: TextSpan(
          text: '$tickVal',
          style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w600, color: labelColor),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(0, y - tp.height / 2));
    }

    // Compute coordinates
    final coords = <Offset>[];
    for (int i = 0; i < points.length; i++) {
      final x = points.length == 1
          ? leftPad + chartW / 2
          : leftPad + chartW * (i / (points.length - 1));
      final y = topPad + chartH * (1 - (points[i].value / yMax).clamp(0.0, 1.0));
      coords.add(Offset(x, y));
    }

    // Smooth monotone cubic curve (Recharts type="monotone")
    final linePath = Path()..moveTo(coords.first.dx, coords.first.dy);
    for (int i = 0; i < coords.length - 1; i++) {
      final p0 = coords[i];
      final p1 = coords[i + 1];
      final midX = (p0.dx + p1.dx) / 2;
      linePath.cubicTo(midX, p0.dy, midX, p1.dy, p1.dx, p1.dy);
    }

    // Area gradient fill
    final areaPath = Path.from(linePath)
      ..lineTo(coords.last.dx, topPad + chartH)
      ..lineTo(coords.first.dx, topPad + chartH)
      ..close();
    final areaPaint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [
          strokeColor.withValues(alpha: 0.34),
          strokeColor.withValues(alpha: 0.02),
        ],
      ).createShader(Rect.fromLTWH(leftPad, topPad, chartW, chartH));
    canvas.drawPath(areaPath, areaPaint);

    // Stroke curve
    final strokePaint = Paint()
      ..color = strokeColor
      ..strokeWidth = 2.4
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(linePath, strokePaint);

    // Active vertical cursor line
    if (selectedIndex >= 0 && selectedIndex < coords.length) {
      final sel = coords[selectedIndex];
      final cursorPaint = Paint()
        ..color = strokeColor.withValues(alpha: 0.38)
        ..strokeWidth = 1.2;
      canvas.drawLine(Offset(sel.dx, topPad), Offset(sel.dx, topPad + chartH), cursorPaint);
    }

    // Data point dots + X-axis labels
    for (int i = 0; i < coords.length; i++) {
      final c = coords[i];
      final isSel = i == selectedIndex;
      if (isSel) {
        canvas.drawCircle(c, 7.5, Paint()..color = strokeColor.withValues(alpha: 0.22));
      }
      canvas.drawCircle(c, isSel ? 4.5 : 3.0, Paint()..color = strokeColor);
      canvas.drawCircle(c, isSel ? 2.2 : 1.4, Paint()..color = dotCenterColor);

      final tp = TextPainter(
        text: TextSpan(
          text: points[i].label,
          style: TextStyle(
            fontSize: 9.5,
            fontWeight: isSel ? FontWeight.w800 : FontWeight.w600,
            color: isSel ? strokeColor : labelColor,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset((c.dx - tp.width / 2).clamp(leftPad - 4, size.width - tp.width), topPad + chartH + 7));
    }
  }

  @override
  bool shouldRepaint(covariant _RechartsAreaPainter old) =>
      old.selectedIndex != selectedIndex || old.points != points;
}

/// Recharts-styled rounded Bar Chart + Who & When Interaction Timeline
class VimsInteractionAnalyticsCard extends StatefulWidget {
  final String title;
  final List<EventTimePoint> bars;
  final List<InteractionLogItem> interactions;

  const VimsInteractionAnalyticsCard({
    super.key,
    required this.title,
    required this.bars,
    required this.interactions,
  });

  @override
  State<VimsInteractionAnalyticsCard> createState() => _VimsInteractionAnalyticsCardState();
}

class _VimsInteractionAnalyticsCardState extends State<VimsInteractionAnalyticsCard> {
  int _selectedBar = -1;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bars = widget.bars;
    int maxV = 1;
    for (final b in bars) {
      if (b.value > maxV) maxV = b.value;
    }
    final activeIdx = (_selectedBar >= 0 && _selectedBar < bars.length) ? _selectedBar : -1;
    final active = activeIdx >= 0 ? bars[activeIdx] : null;

    return VimsGlassCard(
      radius: 22,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                widget.title,
                style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
              ),
              if (active != null)
                Text(
                  '${active.label} · ${active.value}',
                  style: const TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.gold,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          SizedBox(
            height: 118,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: List.generate(bars.length, (i) {
                final b = bars[i];
                final isSel = i == activeIdx;
                final frac = (b.value / maxV).clamp(0.08, 1.0);
                return Expanded(
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () => setState(() => _selectedBar = i),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          Text(
                            '${b.value}',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: isSel ? FontWeight.w800 : FontWeight.w600,
                              color: isSel ? VimsColors.gold : VimsColors.mutedDark,
                            ),
                          ),
                          const SizedBox(height: 4),
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 240),
                            height: 14 + frac * 62,
                            decoration: BoxDecoration(
                              borderRadius: const BorderRadius.vertical(top: Radius.circular(8)),
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: isSel
                                    ? const [VimsColors.gold, VimsColors.bronze]
                                    : [
                                        VimsColors.tealLight,
                                        VimsColors.teal.withValues(alpha: 0.72),
                                      ],
                              ),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            b.label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: isSel ? FontWeight.w800 : FontWeight.w600,
                              color: isSel
                                  ? (isDark ? VimsColors.sand : VimsColors.navy)
                                  : VimsColors.mutedDark,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              }),
            ),
          ),
          if (widget.interactions.isNotEmpty) ...[
            const SizedBox(height: 14),
            Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.16)),
            const SizedBox(height: 12),
            const Text(
              'Interaction Timeline',
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...widget.interactions.take(5).map(
                  (item) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Row(
                      children: [
                        Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: item.accent,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                item.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              if (item.subtitle.isNotEmpty)
                                Text(
                                  item.subtitle,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: VimsColors.mutedDark,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              item.status,
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                                color: item.accent,
                              ),
                            ),
                            Text(
                              item.timeLabel,
                              style: const TextStyle(
                                fontSize: 10,
                                color: VimsColors.mutedDark,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
          ],
        ],
      ),
    );
  }
}
