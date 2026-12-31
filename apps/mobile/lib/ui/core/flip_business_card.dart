import 'dart:math' as math;
import 'dart:typed_data';
import 'package:flutter/material.dart';
import '../../data/models/vims_models.dart';
import 'vims_theme.dart';

/// Executive 3-Finish (Navy, Ivory, Obsidian) Digital Business Card.
/// Clean Front (Zero QR, Zero share icon, Zero "Flip to share" text).
/// Supports optional uploaded profile photo and smooth 3D half-flip flash-card animation.
class FlipBusinessCard extends StatefulWidget {
  final AttendeeProfile profile;
  final String qrPayload;
  final CardFinish finish;
  final Uint8List? avatarBytes;
  final bool interactive;
  final bool halfFlipOnTap;
  final VoidCallback? onTapCard;

  const FlipBusinessCard({
    super.key,
    required this.profile,
    this.qrPayload = '',
    required this.finish,
    this.avatarBytes,
    this.interactive = true,
    this.halfFlipOnTap = true,
    this.onTapCard,
  });

  @override
  State<FlipBusinessCard> createState() => _FlipBusinessCardState();
}

class _FlipBusinessCardState extends State<FlipBusinessCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _flipCtrl;

  @override
  void initState() {
    super.initState();
    _flipCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 520),
    );
  }

  @override
  void dispose() {
    _flipCtrl.dispose();
    super.dispose();
  }

  Future<void> _handleTap() async {
    if (!widget.interactive) return;
    if (widget.halfFlipOnTap && !_flipCtrl.isAnimating) {
      await _flipCtrl.forward(from: 0.0);
      if (!mounted) return;
    }
    widget.onTapCard?.call();
  }

  @override
  Widget build(BuildContext context) {
    final front = _FlipBusinessCardFront(
      profile: widget.profile,
      finish: widget.finish,
      avatarBytes: widget.avatarBytes,
    );

    if (!widget.interactive) {
      return front;
    }

    final reduced = MediaQuery.disableAnimationsOf(context);

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _handleTap,
      child: AnimatedBuilder(
        animation: _flipCtrl,
        builder: (context, child) {
          if (reduced || !widget.halfFlipOnTap) return child!;
          // Smooth 3D flash-card half-flip (~42 deg peek tilt and spring return)
          final wave = math.sin(_flipCtrl.value * math.pi);
          final angle = wave * 0.74;
          final liftScale = 1.0 - (wave * 0.025);
          return Transform.scale(
            scale: liftScale,
            child: Transform(
              alignment: Alignment.center,
              transform: Matrix4.identity()
                ..setEntry(3, 2, 0.0014)
                ..rotateY(angle),
              child: child,
            ),
          );
        },
        child: front,
      ),
    );
  }
}

BoxDecoration _cardSurfaceDecoration(CardFinish finish) {
  switch (finish) {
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

class _FlipBusinessCardFront extends StatelessWidget {
  final AttendeeProfile profile;
  final CardFinish finish;
  final Uint8List? avatarBytes;

  const _FlipBusinessCardFront({
    required this.profile,
    required this.finish,
    this.avatarBytes,
  });

  @override
  Widget build(BuildContext context) {
    final isIvory = finish == CardFinish.ivory;
    final primaryText = isIvory ? VimsColors.midnight : Colors.white;
    final secondaryText = isIvory ? VimsColors.royal : VimsColors.sand;
    final mutedText = isIvory
        ? VimsColors.navy.withValues(alpha: 0.78)
        : const Color(0xFFD5DFEC);
    final accentText = isIvory ? VimsColors.bronze : VimsColors.gold;
    final p = profile;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 280),
      curve: const Cubic(0.22, 1, 0.36, 1),
      constraints: const BoxConstraints(minHeight: 256),
      decoration: _cardSurfaceDecoration(finish),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(23),
        child: Stack(
          children: [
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
              padding: const EdgeInsets.fromLTRB(22, 20, 20, 20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            const VimsLogoBadge(size: 28),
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

                  Row(
                    children: [
                      Container(
                        width: 54,
                        height: 54,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: avatarBytes == null
                              ? LinearGradient(
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                  colors: isIvory
                                      ? [VimsColors.navy, const Color(0xFF1B3B7A)]
                                      : [VimsColors.sand, VimsColors.gold],
                                )
                              : null,
                          border: Border.all(
                            color: accentText.withValues(alpha: 0.45),
                            width: 1.5,
                          ),
                          boxShadow: [
                            BoxShadow(
                              color: Colors.black.withValues(alpha: 0.22),
                              blurRadius: 10,
                              offset: const Offset(0, 4),
                            ),
                          ],
                        ),
                        clipBehavior: Clip.antiAlias,
                        alignment: Alignment.center,
                        child: avatarBytes != null
                            ? Image.memory(
                                avatarBytes!,
                                width: 54,
                                height: 54,
                                fit: BoxFit.cover,
                              )
                            : Text(
                                p.initials,
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 17,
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

                  if (p.phone.isNotEmpty)
                    _contactLine(Icons.phone_outlined, p.phone, accentText, mutedText),
                  if (p.email.isNotEmpty)
                    _contactLine(Icons.mail_outline_rounded, p.email, accentText, mutedText),
                  if (p.city.isNotEmpty)
                    _contactLine(Icons.location_on_outlined, p.city, accentText, mutedText),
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
}
