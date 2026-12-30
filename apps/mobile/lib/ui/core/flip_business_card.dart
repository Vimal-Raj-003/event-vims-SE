import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../data/models/vims_models.dart';
import 'vims_theme.dart';

/// Signature 3-Finish (Navy, Ivory, Obsidian) 3D Flip Digital Business Card
/// Front = Clean business card with VIMS logo & NO QR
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
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFFFBF9F4), Color(0xFFF4EFE4), Color(0xFFEAE2D0)],
          ),
          border: Border.all(color: const Color(0xFFC8B99B)),
          boxShadow: [
            BoxShadow(
              color: VimsColors.midnight.withValues(alpha: 0.16),
              blurRadius: 28,
              offset: const Offset(0, 14),
            ),
          ],
        );
      case CardFinish.obsidian:
        return BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF060911), Color(0xFF121926), Color(0xFF05080F)],
          ),
          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.45)),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.55),
              blurRadius: 32,
              offset: const Offset(0, 16),
            ),
          ],
        );
      case CardFinish.navy:
        return BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF081222)],
          ),
          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.38)),
          boxShadow: [
            BoxShadow(
              color: VimsColors.midnight.withValues(alpha: 0.48),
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
        ? VimsColors.navy.withValues(alpha: 0.72)
        : const Color(0xFFCBD5E1);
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
                    child: _buildBack(primaryText, accentText),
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
      constraints: const BoxConstraints(minHeight: 248),
      padding: const EdgeInsets.all(20),
      decoration: _surfaceDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: Image.asset('assets/logo.png', width: 28, height: 28),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    'VIMS EVENTS',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.1,
                      color: secondaryText,
                    ),
                  ),
                ],
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(999),
                  color: isIvory
                      ? VimsColors.navy.withValues(alpha: 0.08)
                      : VimsColors.gold.withValues(alpha: 0.16),
                  border: Border.all(
                    color: isIvory
                        ? VimsColors.navy.withValues(alpha: 0.15)
                        : VimsColors.gold.withValues(alpha: 0.35),
                  ),
                ),
                child: Text(
                  p.industry.isNotEmpty ? p.industry : 'Business',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: secondaryText,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              CircleAvatar(
                radius: 23,
                backgroundColor: isIvory ? VimsColors.navy : VimsColors.sand,
                child: Text(
                  p.initials,
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 15,
                    color: isIvory ? VimsColors.sand : VimsColors.midnight,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      p.fullName.isNotEmpty ? p.fullName : 'Attendee',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                        color: primaryText,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [p.designation, p.company].where((s) => s.isNotEmpty).join(' · '),
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: secondaryText,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Divider(
            color: isIvory
                ? VimsColors.navy.withValues(alpha: 0.12)
                : VimsColors.gold.withValues(alpha: 0.22),
            height: 1,
          ),
          const SizedBox(height: 12),
          if (p.phone.isNotEmpty)
            Text('📞 ${p.phone}', style: TextStyle(fontSize: 12, color: mutedText)),
          if (p.email.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 3),
              child: Text('✉ ${p.email}', style: TextStyle(fontSize: 12, color: mutedText)),
            ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                p.city.isNotEmpty ? '📍 ${p.city}' : '',
                style: TextStyle(fontSize: 11.5, color: mutedText),
              ),
              Text(
                'Tap to flip for QR ↻',
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                  color: accentText,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildBack(Color primaryText, Color accentText) {
    final p = widget.profile;
    return Container(
      constraints: const BoxConstraints(minHeight: 248),
      padding: const EdgeInsets.all(20),
      decoration: _surfaceDecoration(),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
            ),
            child: QrImageView(
              data: widget.qrPayload,
              version: QrVersions.auto,
              size: 146,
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
          const SizedBox(height: 12),
          Text(
            [p.fullName, p.company].where((s) => s.isNotEmpty).join(' · '),
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w800,
              color: primaryText,
            ),
          ),
          const SizedBox(height: 3),
          Text(
            'Scan to Connect · Tap to flip back ↻',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: accentText,
            ),
          ),
        ],
      ),
    );
  }
}
