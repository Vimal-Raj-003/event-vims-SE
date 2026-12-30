import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../data/models/vims_models.dart';
import 'vims_theme.dart';

/// Executive 3-Finish (Navy, Ivory, Obsidian) 3D Flip Digital Business Card
/// Front = Clean, executive business card (ZERO QR)
/// Back (tap to flip) = Scannable QR code
class FlipBusinessCard extends StatefulWidget {
  final AttendeeProfile profile;
  final String qrPayload;
  final CardFinish finish;

  const FlipBusinessCard({
    super.key,
    required this.profile,
    required this.qrPayload,
    required this.finish,
  });

  @override
  State<FlipBusinessCard> createState() => _FlipBusinessCardState();
}

class _FlipBusinessCardState extends State<FlipBusinessCard>
    with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;
  bool _flipped = false;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 620),
    );
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _toggleFlip() {
    setState(() => _flipped = !_flipped);
    if (_flipped) {
      _ctrl.forward();
    } else {
      _ctrl.reverse();
    }
  }

  BoxDecoration _surfaceDecoration() {
    switch (widget.finish) {
      case CardFinish.ivory:
        return BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFFFDFBF7), Color(0xFFF4EFE3), Color(0xFFE9DFCA)],
          ),
          border: Border.all(color: const Color(0xFFC9B794), width: 1.2),
          boxShadow: [
            BoxShadow(
              color: VimsColors.midnight.withValues(alpha: 0.18),
              blurRadius: 30,
              offset: const Offset(0, 14),
            ),
          ],
        );
      case CardFinish.obsidian:
        return BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0A0E17), Color(0xFF151E2E), Color(0xFF05080F)],
          ),
          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.50), width: 1.2),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.58),
              blurRadius: 32,
              offset: const Offset(0, 16),
            ),
          ],
        );
      case CardFinish.navy:
        return BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0C1D3B), Color(0xFF132C56), Color(0xFF081427)],
          ),
          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.42), width: 1.2),
          boxShadow: [
            BoxShadow(
              color: VimsColors.midnight.withValues(alpha: 0.52),
              blurRadius: 32,
              offset: const Offset(0, 16),
            ),
          ],
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isIvory = widget.finish == CardFinish.ivory;
    final primaryText = isIvory ? VimsColors.midnight : Colors.white;
    final secondaryText = isIvory ? VimsColors.royal : VimsColors.sand;
    final mutedText = isIvory
        ? VimsColors.navy.withValues(alpha: 0.78)
        : const Color(0xFFD5DFEC);
    final accentText = isIvory ? VimsColors.bronze : VimsColors.gold;

    return GestureDetector(
      onTap: _toggleFlip,
      child: AnimatedBuilder(
        animation: _ctrl,
        builder: (context, _) {
          final angle = CurvedAnimation(
            parent: _ctrl,
            curve: Curves.easeInOutCubic,
          ).value * math.pi;
          final showBack = angle > math.pi / 2;

          return Transform(
            alignment: Alignment.center,
            transform: Matrix4.identity()
              ..setEntry(3, 2, 0.0012)
              ..rotateY(angle),
            child: showBack
                ? Transform(
                    alignment: Alignment.center,
                    transform: Matrix4.identity()..rotateY(math.pi),
                    child: _buildBack(primaryText, secondaryText, accentText),
                  )
                : _buildFront(primaryText, secondaryText, mutedText, accentText, isIvory),
          );
        },
      ),
    );
  }

  Widget _buildFront(
    Color primaryText,
    Color secondaryText,
    Color mutedText,
    Color accentText,
    bool isIvory,
  ) {
    final p = widget.profile;
    return Container(
      constraints: const BoxConstraints(minHeight: 268),
      decoration: _surfaceDecoration(),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(23),
        child: Stack(
          children: [
            // Subtle executive metallic corner glow
            Positioned(
              right: -36,
              top: -36,
              child: Container(
                width: 140,
                height: 140,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      accentText.withValues(alpha: isIvory ? 0.14 : 0.16),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
            // Left vertical gold hairline accent bar
            Positioned(
              left: 0,
              top: 22,
              bottom: 22,
              child: Container(
                width: 3.5,
                decoration: BoxDecoration(
                  borderRadius: const BorderRadius.horizontal(right: Radius.circular(4)),
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      accentText.withValues(alpha: 0.95),
                      accentText.withValues(alpha: 0.30),
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 20, 20, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  // Top Header: Company / Brand + Industry Pill
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(7),
                              child: Image.asset('assets/logo.png', width: 26, height: 26),
                            ),
                            const SizedBox(width: 9),
                            Flexible(
                              child: Text(
                                (p.company.isNotEmpty ? p.company : 'VIMS EVENTS').toUpperCase(),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.3,
                                  color: accentText,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (p.industry.isNotEmpty) ...[
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: isIvory
                                ? VimsColors.navy.withValues(alpha: 0.08)
                                : VimsColors.gold.withValues(alpha: 0.14),
                            border: Border.all(
                              color: isIvory
                                  ? VimsColors.navy.withValues(alpha: 0.16)
                                  : VimsColors.gold.withValues(alpha: 0.34),
                            ),
                          ),
                          child: Text(
                            p.industry,
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: secondaryText,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 22),

                  // Identity Block: Executive Monogram + Name + Role & Company
                  Row(
                    children: [
                      Container(
                        width: 50,
                        height: 50,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: isIvory
                                ? [VimsColors.navy, const Color(0xFF1B3B7A)]
                                : [VimsColors.sand, VimsColors.gold],
                          ),
                          boxShadow: [
                            BoxShadow(
                              color: Colors.black.withValues(alpha: 0.22),
                              blurRadius: 10,
                              offset: const Offset(0, 4),
                            ),
                          ],
                        ),
                        alignment: Alignment.center,
                        child: Text(
                          p.initials,
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 16.5,
                            letterSpacing: 0.5,
                            color: isIvory ? VimsColors.sand : VimsColors.midnight,
                          ),
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              p.fullName.isNotEmpty ? p.fullName : 'Business Member',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 21,
                                fontWeight: FontWeight.w800,
                                letterSpacing: -0.3,
                                color: primaryText,
                              ),
                            ),
                            const SizedBox(height: 3),
                            if (p.designation.isNotEmpty)
                              Text(
                                p.designation,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                  color: secondaryText,
                                ),
                              ),
                            if (p.company.isNotEmpty)
                              Text(
                                p.company,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w600,
                                  color: mutedText.withValues(alpha: 0.85),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),

                  // Crisp Hairline Divider
                  Container(
                    height: 1,
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        colors: [
                          accentText.withValues(alpha: isIvory ? 0.35 : 0.42),
                          accentText.withValues(alpha: 0.05),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 13),

                  // Structured Professional Contact Info (Clean Vector Icons, Zero QR)
                  if (p.phone.isNotEmpty)
                    _contactLine(Icons.phone_outlined, p.phone, accentText, mutedText),
                  if (p.email.isNotEmpty)
                    _contactLine(Icons.mail_outline_rounded, p.email, accentText, mutedText),
                  const SizedBox(height: 4),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      if (p.city.isNotEmpty)
                        Expanded(
                          child: Row(
                            children: [
                              Icon(Icons.location_on_outlined, size: 13.5, color: accentText),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  p.city,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w600,
                                    color: mutedText,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        )
                      else
                        const Spacer(),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: accentText.withValues(alpha: isIvory ? 0.10 : 0.12),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.flip_rounded, size: 12, color: accentText),
                            const SizedBox(width: 4),
                            Text(
                              'Flip for QR',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                                color: accentText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _contactLine(IconData icon, String value, Color iconColor, Color textColor) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 5.5),
      child: Row(
        children: [
          Icon(icon, size: 13.5, color: iconColor),
          const SizedBox(width: 7),
          Expanded(
            child: Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: textColor,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBack(Color primaryText, Color secondaryText, Color accentText) {
    final p = widget.profile;
    return Container(
      constraints: const BoxConstraints(minHeight: 268),
      padding: const EdgeInsets.all(20),
      decoration: _surfaceDecoration(),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            padding: const EdgeInsets.all(11),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.22),
                  blurRadius: 16,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: QrImageView(
              data: widget.qrPayload,
              version: QrVersions.auto,
              size: 150,
              eyeStyle: const QrEyeStyle(
                eyeShape: QrEyeShape.square,
                color: VimsColors.navy,
              ),
              dataModuleStyle: const QrDataModuleStyle(
                dataModuleShape: QrDataModuleShape.square,
                color: VimsColors.navy,
              ),
            ),
          ),
          const SizedBox(height: 14),
          Text(
            p.fullName.isNotEmpty ? p.fullName : 'Business Card',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: primaryText,
            ),
          ),
          if (p.designation.isNotEmpty || p.company.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                [p.designation, p.company].where((s) => s.isNotEmpty).join(' · '),
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: secondaryText,
                ),
              ),
            ),
          const SizedBox(height: 8),
          Text(
            'Scan to Connect · Tap card to flip back ↻',
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              color: accentText,
            ),
          ),
        ],
      ),
    );
  }
}
