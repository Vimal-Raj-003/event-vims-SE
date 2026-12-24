import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

class VimsLogo extends StatelessWidget {
  final double size;
  final Color color;
  final Color? gradientEnd;

  const VimsLogo({
    super.key,
    this.size = 36,
    this.color = VimsColors.primary,
    this.gradientEnd,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [color, gradientEnd ?? color],
        ),
        borderRadius: BorderRadius.circular(size * 0.28),
        boxShadow: [
          BoxShadow(
            color: color.withValues(alpha: 0.28),
            blurRadius: 10,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      alignment: Alignment.center,
      child: Text(
        'V',
        style: TextStyle(
          color: Colors.white,
          fontSize: size * 0.45,
          fontWeight: FontWeight.w900,
          letterSpacing: -0.5,
        ),
      ),
    );
  }
}

class StatusPill extends StatelessWidget {
  final String label;
  final Color color;
  final bool showDot;

  const StatusPill({
    super.key,
    required this.label,
    required this.color,
    this.showDot = false,
  });

  factory StatusPill.forStatus(String status) {
    final s = status.toUpperCase();
    switch (s) {
      case 'PUBLISHED':
      case 'ACTIVE':
      case 'LIVE':
      case 'ACCEPTED':
      case 'RESOLVED':
      case 'APPROVED':
      case 'COMPLETED':
        return StatusPill(
          label: s == 'PUBLISHED' ? 'Live' : _titleCase(s),
          color: VimsColors.success,
          showDot: s == 'PUBLISHED' || s == 'LIVE',
        );
      case 'DRAFT':
      case 'PENDING':
      case 'UPCOMING':
      case 'IN_PROGRESS':
      case 'MEDIUM':
        return StatusPill(
          label: _titleCase(s),
          color: VimsColors.warning,
        );
      case 'SUSPENDED':
      case 'DELETED':
      case 'DECLINED':
      case 'REJECTED':
      case 'URGENT':
      case 'HIGH':
      case 'CANCELLED':
        return StatusPill(
          label: _titleCase(s),
          color: VimsColors.danger,
        );
      default:
        return StatusPill(
          label: _titleCase(s),
          color: VimsColors.lightMuted,
        );
    }
  }

  static String _titleCase(String s) {
    return s
        .replaceAll('_', ' ')
        .toLowerCase()
        .split(' ')
        .map((w) => w.isEmpty ? w : '${w[0].toUpperCase()}${w.substring(1)}')
        .join(' ');
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.28)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (showDot) ...[
            Container(
              width: 6,
              height: 6,
              decoration: BoxDecoration(color: color, shape: BoxShape.circle),
            ),
            const SizedBox(width: 6),
          ],
          Text(
            label,
            style: TextStyle(
              color: color,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}
