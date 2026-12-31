import 'dart:math' as math;
import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../data/models/vims_models.dart';
import 'flip_business_card.dart';
import 'vims_sonner.dart';
import 'vims_theme.dart';

/// Smooth 3D perspective flip flash card (Front ↔ Back) on tap.
class VimsFlipFlashCard extends StatefulWidget {
  final Widget front;
  final Widget back;
  final bool initialFlipped;
  final bool interactive;
  final ValueChanged<bool>? onFlipped;

  const VimsFlipFlashCard({
    super.key,
    required this.front,
    required this.back,
    this.initialFlipped = false,
    this.interactive = true,
    this.onFlipped,
  });

  @override
  State<VimsFlipFlashCard> createState() => _VimsFlipFlashCardState();
}

class _VimsFlipFlashCardState extends State<VimsFlipFlashCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  late final Animation<double> _anim;
  bool _isFlipped = false;

  @override
  void initState() {
    super.initState();
    _isFlipped = widget.initialFlipped;
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 520),
      value: _isFlipped ? 1.0 : 0.0,
    );
    _anim = CurvedAnimation(
      parent: _ctrl,
      curve: const Cubic(0.22, 1, 0.36, 1),
      reverseCurve: const Cubic(0.22, 1, 0.36, 1),
    );
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _toggle() {
    if (!widget.interactive) return;
    _isFlipped = !_isFlipped;
    if (_isFlipped) {
      _ctrl.forward();
    } else {
      _ctrl.reverse();
    }
    widget.onFlipped?.call(_isFlipped);
  }

  @override
  Widget build(BuildContext context) {
    final reduced = MediaQuery.disableAnimationsOf(context);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.interactive ? _toggle : null,
      child: AnimatedBuilder(
        animation: _anim,
        builder: (context, _) {
          final v = _anim.value;
          final showBack = v >= 0.5;
          if (reduced) {
            return showBack ? widget.back : widget.front;
          }
          final angle = v * math.pi;
          // Subtle tactile depth compression at the 90-degree midpoint.
          final liftScale = 1.0 - math.sin(v * math.pi) * 0.045;
          return Transform.scale(
            scale: liftScale,
            child: Transform(
              alignment: Alignment.center,
              transform: Matrix4.identity()
                ..setEntry(3, 2, 0.0014)
                ..rotateY(angle),
              child: showBack
                  ? Transform(
                      alignment: Alignment.center,
                      transform: Matrix4.identity()..rotateY(math.pi),
                      child: widget.back,
                    )
                  : widget.front,
            ),
          );
        },
      ),
    );
  }
}

/// Launches any Front/Back flash card inside a 3D spring pop-up spotlight modal.
Future<T?> showVimsFlashCardPopup<T>({
  required BuildContext context,
  required String badgeLabel,
  required Widget front,
  required Widget back,
  Color accentColor = VimsColors.gold,
  List<Widget> actions = const [],
}) {
  return showGeneralDialog<T>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'Close flash card',
    barrierColor: Colors.black.withValues(alpha: 0.64),
    transitionDuration: const Duration(milliseconds: 340),
    pageBuilder: (ctx, _, __) {
      return Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 408),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
            child: Material(
              color: Colors.transparent,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Top floating pill header
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: VimsColors.midnight.withValues(alpha: 0.86),
                          border: Border.all(
                            color: accentColor.withValues(alpha: 0.48),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.style_rounded, size: 13, color: accentColor),
                            const SizedBox(width: 6),
                            Text(
                              '$badgeLabel · TAP TO FLIP',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.7,
                                color: accentColor,
                              ),
                            ),
                          ],
                        ),
                      ),
                      GestureDetector(
                        onTap: () => Navigator.of(ctx).pop(),
                        child: Container(
                          width: 34,
                          height: 34,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: VimsColors.midnight.withValues(alpha: 0.86),
                            border: Border.all(
                              color: Colors.white.withValues(alpha: 0.22),
                            ),
                          ),
                          child: const Icon(
                            Icons.close_rounded,
                            size: 18,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),

                  // 3D Interactive Flash Card
                  VimsFlipFlashCard(front: front, back: back),

                  if (actions.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        for (int i = 0; i < actions.length; i++) ...[
                          if (i > 0) const SizedBox(width: 10),
                          Expanded(child: actions[i]),
                        ],
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
    },
    transitionBuilder: (ctx, anim, __, child) {
      final reduced = MediaQuery.disableAnimationsOf(ctx);
      final fade = CurvedAnimation(parent: anim, curve: Curves.easeOut);
      final scale = Tween<double>(begin: 0.80, end: 1.0).animate(
        CurvedAnimation(
          parent: anim,
          curve: Curves.easeOutBack,
          reverseCurve: Curves.easeInCubic,
        ),
      );
      final slideY = Tween<double>(begin: 44.0, end: 0.0).animate(
        CurvedAnimation(parent: anim, curve: const Cubic(0.22, 1, 0.36, 1)),
      );
      final tiltX = Tween<double>(begin: 0.20, end: 0.0).animate(
        CurvedAnimation(parent: anim, curve: const Cubic(0.22, 1, 0.36, 1)),
      );

      return Stack(
        children: [
          Positioned.fill(
            child: BackdropFilter(
              filter: ImageFilter.blur(
                sigmaX: 10 * fade.value,
                sigmaY: 10 * fade.value,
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
                      child: Transform.scale(
                        scale: scale.value,
                        alignment: Alignment.center,
                        child: Transform(
                          alignment: Alignment.center,
                          transform: Matrix4.identity()
                            ..setEntry(3, 2, 0.0012)
                            ..rotateX(tiltX.value),
                          child: c,
                        ),
                      ),
                    ),
                    child: child,
                  ),
          ),
        ],
      );
    },
  );
}

/// Executive Flash Card surface helper with luxury dark/gold or teal gradient.
class _FlashCardFace extends StatelessWidget {
  final Widget child;
  final List<Color> gradient;
  final Color accent;
  final double minHeight;

  const _FlashCardFace({
    required this.child,
    required this.gradient,
    required this.accent,
    this.minHeight = 250,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      constraints: BoxConstraints(minHeight: minHeight),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(26),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: gradient,
        ),
        border: Border.all(
          color: accent.withValues(alpha: 0.45),
          width: 1.25,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.46),
            blurRadius: 34,
            offset: const Offset(0, 18),
          ),
          BoxShadow(
            color: accent.withValues(alpha: 0.14),
            blurRadius: 20,
            spreadRadius: -4,
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(25),
        child: Stack(
          children: [
            Positioned(
              right: -38,
              top: -38,
              child: Container(
                width: 148,
                height: 148,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      accent.withValues(alpha: 0.22),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
            Positioned(
              left: 0,
              top: 24,
              bottom: 24,
              child: Container(
                width: 3.5,
                decoration: BoxDecoration(
                  borderRadius: const BorderRadius.horizontal(right: Radius.circular(4)),
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [accent, accent.withValues(alpha: 0.25)],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 20, 20, 18),
              child: child,
            ),
          ],
        ),
      ),
    );
  }
}

/// Pops up a 3D animated Member / Connection Flash Card.
/// Enforces pre-acceptance privacy: contact fields show ONLY when status == ACCEPTED.
Future<void> showConnectionFlashCardPopup(
  BuildContext context,
  ConnectionSummary c, {
  VoidCallback? onChat,
  VoidCallback? onOpenFullProfile,
  VoidCallback? onConnect,
  VoidCallback? onAccept,
  VoidCallback? onDecline,
  VoidCallback? onWithdraw,
}) {
  final isAccepted = c.status == 'ACCEPTED';
  final isPendingIncoming = c.status == 'PENDING' && c.isIncoming;
  final isPendingOutgoing = c.status == 'PENDING' && !c.isIncoming;
  final accent = isAccepted
      ? VimsColors.tealLight
      : isPendingIncoming
          ? VimsColors.amber
          : VimsColors.gold;

  final front = _FlashCardFace(
    accent: accent,
    gradient: const [Color(0xFF0C1D3B), Color(0xFF132C56), Color(0xFF081427)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(999),
                color: accent.withValues(alpha: 0.16),
                border: Border.all(color: accent.withValues(alpha: 0.44)),
              ),
              child: Text(
                isAccepted ? 'CONNECTED' : c.status,
                style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.7,
                  color: accent,
                ),
              ),
            ),
            Row(
              children: [
                Icon(Icons.touch_app_rounded, size: 13, color: VimsColors.sand.withValues(alpha: 0.78)),
                const SizedBox(width: 4),
                Text(
                  'Flip',
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    color: VimsColors.sand.withValues(alpha: 0.78),
                  ),
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: 22),
        Row(
          children: [
            Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: LinearGradient(
                  colors: isAccepted
                      ? [VimsColors.teal, VimsColors.tealLight]
                      : [VimsColors.sand, VimsColors.gold],
                ),
                boxShadow: [
                  BoxShadow(
                    color: accent.withValues(alpha: 0.30),
                    blurRadius: 16,
                  ),
                ],
              ),
              alignment: Alignment.center,
              child: Text(
                c.initials,
                style: const TextStyle(
                  color: VimsColors.midnight,
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    c.fullName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.3,
                    ),
                  ),
                  if (c.designation.isNotEmpty)
                    Text(
                      c.designation,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: VimsColors.sand,
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  if (c.company.isNotEmpty)
                    Text(
                      c.company,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: 0.72),
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),
        Container(
          height: 1,
          color: accent.withValues(alpha: 0.25),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Icon(Icons.event_available_rounded, size: 15, color: accent),
            const SizedBox(width: 7),
            Expanded(
              child: Text(
                c.eventName.isNotEmpty ? c.eventName : 'VIMS Networking Community',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: Color(0xFFD5DFEC),
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            Icon(Icons.flip_rounded, size: 15, color: accent.withValues(alpha: 0.85)),
          ],
        ),
      ],
    ),
  );

  final back = _FlashCardFace(
    accent: accent,
    gradient: const [Color(0xFF0A1628), Color(0xFF0D283A), Color(0xFF07111F)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              isAccepted ? 'CONTACT DETAILS' : 'PRIVACY PROTECTED',
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.0,
                color: accent,
              ),
            ),
            Icon(
              isAccepted ? Icons.verified_user_rounded : Icons.lock_outline_rounded,
              size: 16,
              color: accent,
            ),
          ],
        ),
        const SizedBox(height: 14),
        if (isAccepted) ...[
          if (c.phone.isNotEmpty)
            _copyableContactRow(context, Icons.phone_outlined, c.phone, 'Phone', accent),
          if (c.email.isNotEmpty)
            _copyableContactRow(context, Icons.mail_outline_rounded, c.email, 'Email', accent),
          if (c.city.isNotEmpty)
            _infoRow(Icons.location_on_outlined, c.city, accent),
          if (c.industry.isNotEmpty)
            _infoRow(Icons.business_center_outlined, c.industry, accent),
          if (c.phone.isEmpty && c.email.isEmpty && c.city.isEmpty)
            const Text(
              'Connected member. Open chat or full profile to collaborate.',
              style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 12.5),
            ),
        ] else ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              color: Colors.white.withValues(alpha: 0.05),
              border: Border.all(color: accent.withValues(alpha: 0.28)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  c.fullName,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  [c.designation, c.company].where((s) => s.isNotEmpty).join(' · '),
                  style: const TextStyle(color: VimsColors.sand, fontSize: 12),
                ),
                const SizedBox(height: 10),
                const Text(
                  'Phone, email, and direct chat remain private until both members connect.',
                  style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 11.5, height: 1.35),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        Text(
          'Tap card to flip back',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w700,
            color: Colors.white.withValues(alpha: 0.55),
          ),
        ),
      ],
    ),
  );

  final actions = <Widget>[];
  if (isAccepted) {
    if (onChat != null) {
      actions.add(
        ElevatedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onChat();
          },
          icon: const Icon(Icons.chat_bubble_outline_rounded, size: 16),
          label: const Text('Chat', style: TextStyle(fontWeight: FontWeight.w800)),
          style: ElevatedButton.styleFrom(
            backgroundColor: VimsColors.teal,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
    if (onOpenFullProfile != null) {
      actions.add(
        OutlinedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onOpenFullProfile();
          },
          icon: const Icon(Icons.badge_outlined, size: 16),
          label: const Text('Full Card', style: TextStyle(fontWeight: FontWeight.w800)),
          style: OutlinedButton.styleFrom(
            foregroundColor: VimsColors.sand,
            backgroundColor: VimsColors.midnight.withValues(alpha: 0.80),
            side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
  } else if (isPendingIncoming) {
    if (onAccept != null) {
      actions.add(
        ElevatedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onAccept();
          },
          icon: const Icon(Icons.check_rounded, size: 16),
          label: const Text('Accept', style: TextStyle(fontWeight: FontWeight.w800)),
          style: ElevatedButton.styleFrom(
            backgroundColor: VimsColors.teal,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
    if (onDecline != null) {
      actions.add(
        OutlinedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onDecline();
          },
          icon: const Icon(Icons.close_rounded, size: 16),
          label: const Text('Decline', style: TextStyle(fontWeight: FontWeight.w800)),
          style: OutlinedButton.styleFrom(
            foregroundColor: const Color(0xFFF43F5E),
            backgroundColor: VimsColors.midnight.withValues(alpha: 0.80),
            side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.50)),
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
  } else if (isPendingOutgoing && onWithdraw != null) {
    actions.add(
      OutlinedButton.icon(
        onPressed: () {
          Navigator.of(context).pop();
          onWithdraw();
        },
        icon: const Icon(Icons.undo_rounded, size: 16),
        label: const Text('Withdraw Request', style: TextStyle(fontWeight: FontWeight.w800)),
        style: OutlinedButton.styleFrom(
          foregroundColor: VimsColors.amber,
          backgroundColor: VimsColors.midnight.withValues(alpha: 0.80),
          side: BorderSide(color: VimsColors.amber.withValues(alpha: 0.50)),
          padding: const EdgeInsets.symmetric(vertical: 13),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
      ),
    );
  } else {
    if (onConnect != null) {
      actions.add(
        ElevatedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onConnect();
          },
          icon: const Icon(Icons.person_add_alt_1_rounded, size: 16),
          label: const Text('Connect', style: TextStyle(fontWeight: FontWeight.w800)),
          style: ElevatedButton.styleFrom(
            backgroundColor: VimsColors.teal,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
    if (onOpenFullProfile != null) {
      actions.add(
        OutlinedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onOpenFullProfile();
          },
          icon: const Icon(Icons.badge_outlined, size: 16),
          label: const Text('Full Card', style: TextStyle(fontWeight: FontWeight.w800)),
          style: OutlinedButton.styleFrom(
            foregroundColor: VimsColors.sand,
            backgroundColor: VimsColors.midnight.withValues(alpha: 0.80),
            side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      );
    }
  }

  return showVimsFlashCardPopup<void>(
    context: context,
    badgeLabel: 'MEMBER CARD',
    accentColor: accent,
    front: front,
    back: back,
    actions: actions,
  );
}

/// Pops up a 3D animated Event Flash Card.
Future<void> showEventFlashCardPopup(
  BuildContext context,
  HistoryEventItem event, {
  VoidCallback? onOpenCommunity,
}) {
  final accent = event.isLive ? VimsColors.tealLight : VimsColors.gold;
  final front = _FlashCardFace(
    accent: accent,
    gradient: event.isLive
        ? const [Color(0xFF0A1D38), Color(0xFF0D3342), Color(0xFF081427)]
        : const [Color(0xFF141D2E), Color(0xFF1F2B42), Color(0xFF0B1220)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(999),
                color: accent.withValues(alpha: 0.16),
                border: Border.all(color: accent.withValues(alpha: 0.45)),
              ),
              child: Text(
                event.isLive ? 'LIVE EVENT' : 'PAST EVENT',
                style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.7,
                  color: accent,
                ),
              ),
            ),
            Text(
              '${event.memberCount} members',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w800,
                color: accent,
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Text(
          event.name,
          style: const TextStyle(
            color: Colors.white,
            fontSize: 21,
            fontWeight: FontWeight.w800,
            height: 1.2,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Icon(Icons.location_on_outlined, size: 15, color: accent),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                event.venue.isNotEmpty ? event.venue : 'VIMS Networking Venue',
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12.5),
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'Tap card for community summary',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: Colors.white.withValues(alpha: 0.65),
              ),
            ),
            Icon(Icons.flip_rounded, size: 16, color: accent),
          ],
        ),
      ],
    ),
  );

  final back = _FlashCardFace(
    accent: accent,
    gradient: const [Color(0xFF0A1628), Color(0xFF13223B), Color(0xFF07111F)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          'EVENT COMMUNITY INSIGHTS',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.0,
            color: accent,
          ),
        ),
        const SizedBox(height: 14),
        _infoRow(Icons.groups_rounded, '${event.memberCount} verified professionals in directory', accent),
        _infoRow(
          Icons.shield_outlined,
          'Strict mutual-accept privacy enabled for all members',
          accent,
        ),
        _infoRow(
          Icons.qr_code_2_rounded,
          'Event code: ${event.slug}',
          accent,
        ),
        const SizedBox(height: 14),
        Text(
          'Tap card to flip back',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w700,
            color: Colors.white.withValues(alpha: 0.55),
          ),
        ),
      ],
    ),
  );

  return showVimsFlashCardPopup<void>(
    context: context,
    badgeLabel: 'EVENT FLASH CARD',
    accentColor: accent,
    front: front,
    back: back,
    actions: onOpenCommunity != null
        ? [
            ElevatedButton.icon(
              onPressed: () {
                Navigator.of(context).pop();
                onOpenCommunity();
              },
              icon: const Icon(Icons.groups_rounded, size: 17),
              label: const Text('Open Community', style: TextStyle(fontWeight: FontWeight.w800)),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.teal,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 13),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ]
        : const [],
  );
}

/// Pops up a 3D animated Live Announcement Flash Card.
Future<void> showAnnouncementFlashCardPopup(
  BuildContext context,
  LiveAnnouncement alert, {
  VoidCallback? onOpenNotifications,
}) {
  final front = _FlashCardFace(
    accent: VimsColors.tealLight,
    gradient: const [Color(0xFF0A1F33), Color(0xFF0E3546), Color(0xFF071320)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          children: [
            Container(
              width: 8,
              height: 8,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                color: VimsColors.tealLight,
              ),
            ),
            const SizedBox(width: 7),
            const Text(
              'LIVE ORGANISER UPDATE',
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                letterSpacing: 0.9,
                color: VimsColors.tealLight,
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Text(
          alert.title,
          style: const TextStyle(
            color: Colors.white,
            fontSize: 20,
            fontWeight: FontWeight.w800,
            height: 1.25,
          ),
        ),
        const SizedBox(height: 10),
        Text(
          alert.body,
          style: const TextStyle(
            color: Color(0xFFD5E3EE),
            fontSize: 13.5,
            height: 1.45,
          ),
        ),
        const SizedBox(height: 18),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'Tap to flip for details',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: Colors.white.withValues(alpha: 0.6),
              ),
            ),
            const Icon(Icons.flip_rounded, size: 16, color: VimsColors.tealLight),
          ],
        ),
      ],
    ),
  );

  final back = _FlashCardFace(
    accent: VimsColors.gold,
    gradient: const [Color(0xFF0C1D3B), Color(0xFF13223B), Color(0xFF081427)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        const Text(
          'BROADCAST METADATA',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.0,
            color: VimsColors.gold,
          ),
        ),
        const SizedBox(height: 14),
        _infoRow(Icons.campaign_rounded, alert.title, VimsColors.gold),
        if (alert.sentAt.isNotEmpty)
          _infoRow(Icons.schedule_rounded, 'Sent: ${alert.sentAt}', VimsColors.gold),
        _infoRow(
          Icons.notifications_active_outlined,
          'Real-time organiser alert synced to all checked-in attendees',
          VimsColors.tealLight,
        ),
        const SizedBox(height: 14),
        Text(
          'Tap card to flip back',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w700,
            color: Colors.white.withValues(alpha: 0.55),
          ),
        ),
      ],
    ),
  );

  return showVimsFlashCardPopup<void>(
    context: context,
    badgeLabel: 'LIVE ALERT',
    accentColor: VimsColors.tealLight,
    front: front,
    back: back,
    actions: onOpenNotifications != null
        ? [
            ElevatedButton.icon(
              onPressed: () {
                Navigator.of(context).pop();
                onOpenNotifications();
              },
              icon: const Icon(Icons.notifications_rounded, size: 17),
              label: const Text('All Notifications', style: TextStyle(fontWeight: FontWeight.w800)),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.teal,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 13),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ]
        : const [],
  );
}

/// Pops up the attendee's Executive Digital Business Card in a 3D spotlight modal.
Future<void> showBusinessFlashCardPopup(
  BuildContext context, {
  required AttendeeProfile profile,
  required CardFinish finish,
  required String qrPayload,
  VoidCallback? onDownload,
  VoidCallback? onShare,
}) {
  final isIvory = finish == CardFinish.ivory;
  final accent = isIvory ? VimsColors.bronze : VimsColors.gold;
  final backCard = _FlashCardFace(
    accent: accent,
    minHeight: 268,
    gradient: finish == CardFinish.obsidian
        ? const [Color(0xFF0A0E17), Color(0xFF151E2E), Color(0xFF05080F)]
        : const [Color(0xFF0C1D3B), Color(0xFF132C56), Color(0xFF081427)],
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'EXECUTIVE PROFILE DETAILS',
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.0,
                color: accent,
              ),
            ),
            Icon(Icons.verified_rounded, size: 16, color: accent),
          ],
        ),
        const SizedBox(height: 16),
        _infoRow(
          Icons.event_available_rounded,
          profile.eventName.isNotEmpty ? profile.eventName : 'VIMS Events',
          accent,
        ),
        if (profile.eventVenue.isNotEmpty)
          _infoRow(Icons.location_city_rounded, profile.eventVenue, accent),
        if (profile.industry.isNotEmpty)
          _infoRow(Icons.business_center_outlined, profile.industry, accent),
        if (profile.websiteUrl.isNotEmpty)
          _infoRow(Icons.language_rounded, profile.websiteUrl, accent),
        if (profile.linkedinUrl.isNotEmpty)
          _infoRow(Icons.link_rounded, profile.linkedinUrl, accent),
        _infoRow(
          Icons.auto_awesome_rounded,
          'Profile ${profile.completenessPercent}% complete',
          VimsColors.tealLight,
        ),
        const SizedBox(height: 12),
        Text(
          'Tap card to flip back to front',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w700,
            color: Colors.white.withValues(alpha: 0.58),
          ),
        ),
      ],
    ),
  );

  return showVimsFlashCardPopup<void>(
    context: context,
    badgeLabel: 'DIGITAL CARD',
    accentColor: VimsColors.gold,
    front: FlipBusinessCard(
      profile: profile,
      qrPayload: qrPayload,
      finish: finish,
      interactive: false,
    ),
    back: backCard,
    actions: [
      if (onDownload != null)
        OutlinedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onDownload();
          },
          icon: const Icon(Icons.download_rounded, size: 17),
          label: const Text('Download', style: TextStyle(fontWeight: FontWeight.w800)),
          style: OutlinedButton.styleFrom(
            foregroundColor: VimsColors.sand,
            backgroundColor: VimsColors.midnight.withValues(alpha: 0.82),
            side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
      if (onShare != null)
        ElevatedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            onShare();
          },
          icon: const Icon(Icons.ios_share_rounded, size: 17),
          label: const Text('Share Card', style: TextStyle(fontWeight: FontWeight.w800)),
          style: ElevatedButton.styleFrom(
            backgroundColor: VimsColors.teal,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
    ],
  );
}

Widget _copyableContactRow(
  BuildContext context,
  IconData icon,
  String value,
  String label,
  Color accent,
) {
  return Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: GestureDetector(
      onTap: () {
        Clipboard.setData(ClipboardData(text: value));
        VimsSonner.success(context, '$label copied to clipboard!');
      },
      child: Row(
        children: [
          Icon(icon, size: 16, color: accent),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 13,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          Icon(Icons.copy_rounded, size: 14, color: accent.withValues(alpha: 0.8)),
        ],
      ),
    ),
  );
}

Widget _infoRow(IconData icon, String text, Color accent) {
  return Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 1),
          child: Icon(icon, size: 16, color: accent),
        ),
        const SizedBox(width: 9),
        Expanded(
          child: Text(
            text,
            style: const TextStyle(
              color: Color(0xFFD5DFEC),
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              height: 1.35,
            ),
          ),
        ),
      ],
    ),
  );
}

/// Data model for a single interactive card inside [VimsFlashCardDeck].
class VimsFlashCardItem {
  final String id;
  final String tag;
  final String title;
  final String subtitle;
  final String metricValue;
  final String metricLabel;
  final String backHeadline;
  final String backBody;
  final String ctaLabel;
  final IconData icon;
  final Color accent;
  final List<Color> gradient;
  final VoidCallback? onAction;

  const VimsFlashCardItem({
    required this.id,
    required this.tag,
    required this.title,
    required this.subtitle,
    required this.metricValue,
    required this.metricLabel,
    required this.backHeadline,
    required this.backBody,
    required this.ctaLabel,
    required this.icon,
    required this.accent,
    required this.gradient,
    this.onAction,
  });
}

/// Interactive stacked, swipeable, 3D-flippable Flash Card Deck for Attendee Home.
/// Users can tap a card to flip 3D in place, swipe left/right to cycle with depth promotion,
/// or tap the expand button to pop the flash card up in full 3D spotlight.
class VimsFlashCardDeck extends StatefulWidget {
  final List<VimsFlashCardItem> items;
  final String headerTitle;

  const VimsFlashCardDeck({
    super.key,
    required this.items,
    this.headerTitle = 'QUICK NOTIFICATIONS',
  });

  @override
  State<VimsFlashCardDeck> createState() => _VimsFlashCardDeckState();
}

class _VimsFlashCardDeckState extends State<VimsFlashCardDeck> {
  int _activeIndex = 0;

  void _next() {
    if (widget.items.length <= 1) return;
    setState(() {
      _activeIndex = (_activeIndex + 1) % widget.items.length;
    });
  }

  void _prev() {
    if (widget.items.length <= 1) return;
    setState(() {
      _activeIndex = (_activeIndex - 1 + widget.items.length) % widget.items.length;
    });
  }

  void _popOutItem(VimsFlashCardItem item) {
    showVimsFlashCardPopup<void>(
      context: context,
      badgeLabel: item.tag,
      accentColor: item.accent,
      front: _buildFrontFace(item, expanded: true),
      back: _buildBackFace(item, expanded: true),
      actions: item.onAction != null
          ? [
              ElevatedButton.icon(
                onPressed: () {
                  Navigator.of(context).pop();
                  item.onAction!();
                },
                icon: Icon(item.icon, size: 17),
                label: Text(item.ctaLabel, style: const TextStyle(fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 13),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ]
          : const [],
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.items.isEmpty) return const SizedBox.shrink();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final count = widget.items.length;
    final safeIdx = _activeIndex % count;
    final visibleDepth = math.min(3, count);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 2, right: 2, bottom: 10),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Icon(
                    Icons.style_rounded,
                    size: 16,
                    color: isDark ? VimsColors.gold : VimsColors.bronze,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    widget.headerTitle,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.9,
                      color: isDark ? VimsColors.gold : VimsColors.bronze,
                    ),
                  ),
                ],
              ),
              Icon(
                Icons.flip_rounded,
                size: 16,
                color: isDark ? VimsColors.gold : VimsColors.bronze,
              ),
            ],
          ),
        ),
        SizedBox(
          height: 186,
          child: Stack(
            clipBehavior: Clip.none,
            alignment: Alignment.topCenter,
            children: [
              for (int depth = visibleDepth - 1; depth >= 0; depth--)
                _buildLayeredCard(
                  item: widget.items[(safeIdx + depth) % count],
                  depth: depth,
                ),
            ],
          ),
        ),
        if (count > 1) ...[
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  for (int i = 0; i < count; i++)
                    GestureDetector(
                      onTap: () => setState(() => _activeIndex = i),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 240),
                        curve: const Cubic(0.22, 1, 0.36, 1),
                        width: i == safeIdx ? 22 : 7,
                        height: 7,
                        margin: const EdgeInsets.only(right: 5),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: i == safeIdx
                              ? (isDark ? VimsColors.gold : VimsColors.navy)
                              : (isDark
                                  ? VimsColors.gold.withValues(alpha: 0.24)
                                  : VimsColors.sandBorder),
                        ),
                      ),
                    ),
                ],
              ),
              Row(
                children: [
                  _deckArrowBtn(
                    icon: Icons.chevron_left_rounded,
                    isDark: isDark,
                    onTap: _prev,
                  ),
                  const SizedBox(width: 6),
                  _deckArrowBtn(
                    icon: Icons.chevron_right_rounded,
                    isDark: isDark,
                    onTap: _next,
                  ),
                ],
              ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _deckArrowBtn({
    required IconData icon,
    required bool isDark,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: 30,
        height: 30,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: isDark ? VimsColors.slateCardTop : Colors.white,
          border: Border.all(
            color: isDark ? VimsColors.gold.withValues(alpha: 0.28) : VimsColors.sandBorder,
          ),
        ),
        child: Icon(
          icon,
          size: 18,
          color: isDark ? VimsColors.sand : VimsColors.navy,
        ),
      ),
    );
  }

  Widget _buildLayeredCard({
    required VimsFlashCardItem item,
    required int depth,
  }) {
    final isTop = depth == 0;
    final topOffset = depth * 11.0;
    final scale = 1.0 - (depth * 0.05);
    final opacity = isTop ? 1.0 : (depth == 1 ? 0.86 : 0.62);

    final cardCore = isTop
        ? VimsFlipFlashCard(
            key: ValueKey<String>('flip_${item.id}'),
            front: _buildFrontFace(item, expanded: false),
            back: _buildBackFace(item, expanded: false),
          )
        : IgnorePointer(
            child: _buildFrontFace(item, expanded: false),
          );

    return AnimatedPositioned(
      key: ValueKey<String>('deck_${item.id}'),
      duration: const Duration(milliseconds: 280),
      curve: const Cubic(0.22, 1, 0.36, 1),
      top: topOffset,
      left: 0,
      right: 0,
      child: AnimatedScale(
        duration: const Duration(milliseconds: 280),
        curve: const Cubic(0.22, 1, 0.36, 1),
        scale: scale,
        alignment: Alignment.topCenter,
        child: AnimatedOpacity(
          duration: const Duration(milliseconds: 240),
          opacity: opacity,
          child: cardCore,
        ),
      ),
    );
  }

  Widget _buildFrontFace(VimsFlashCardItem item, {required bool expanded}) {
    return Container(
      height: expanded ? 236 : 162,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: item.gradient,
        ),
        border: Border.all(
          color: item.accent.withValues(alpha: 0.42),
          width: 1.15,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.32),
            blurRadius: 24,
            offset: const Offset(0, 12),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(23),
        child: Stack(
          children: [
            Positioned(
              right: -26,
              top: -26,
              child: Container(
                width: 112,
                height: 112,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      item.accent.withValues(alpha: 0.24),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(18, expanded ? 20 : 14, 16, expanded ? 18 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: item.accent.withValues(alpha: 0.16),
                          border: Border.all(color: item.accent.withValues(alpha: 0.40)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(item.icon, size: 12, color: item.accent),
                            const SizedBox(width: 5),
                            Text(
                              item.tag,
                              style: TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.7,
                                color: item.accent,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (!expanded)
                        GestureDetector(
                          onTap: () => _popOutItem(item),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(999),
                              color: Colors.white.withValues(alpha: 0.10),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.open_in_full_rounded, size: 11, color: Colors.white),
                                SizedBox(width: 4),
                                Text(
                                  'Pop Up',
                                  style: TextStyle(
                                    color: Colors.white,
                                    fontSize: 9.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.title,
                              maxLines: expanded ? 2 : 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: expanded ? 20 : 16.5,
                                fontWeight: FontWeight.w800,
                                height: 1.2,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              item.subtitle,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Color(0xFFCBD5E1),
                                fontSize: 11.5,
                                height: 1.3,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            item.metricValue,
                            style: TextStyle(
                              color: item.accent,
                              fontSize: expanded ? 28 : 24,
                              fontWeight: FontWeight.w900,
                              height: 1,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            item.metricLabel,
                            style: TextStyle(
                              color: Colors.white.withValues(alpha: 0.72),
                              fontSize: 9.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: [
                      Icon(Icons.flip_rounded, size: 15, color: item.accent),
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

  Widget _buildBackFace(VimsFlashCardItem item, {required bool expanded}) {
    return Container(
      height: expanded ? 236 : 162,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF0A1628), Color(0xFF142744), Color(0xFF07111F)],
        ),
        border: Border.all(
          color: item.accent.withValues(alpha: 0.52),
          width: 1.25,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.36),
            blurRadius: 24,
            offset: const Offset(0, 12),
          ),
        ],
      ),
      child: Padding(
        padding: EdgeInsets.fromLTRB(18, expanded ? 20 : 14, 16, expanded ? 18 : 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  item.backHeadline.toUpperCase(),
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.9,
                    color: item.accent,
                  ),
                ),
                Icon(Icons.auto_awesome_rounded, size: 15, color: item.accent),
              ],
            ),
            Text(
              item.backBody,
              maxLines: expanded ? 4 : 3,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Color(0xFFE2E8F0),
                fontSize: 12.5,
                height: 1.4,
                fontWeight: FontWeight.w600,
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Icon(Icons.flip_rounded, size: 15, color: item.accent.withValues(alpha: 0.8)),
                if (item.onAction != null && !expanded)
                  GestureDetector(
                    onTap: item.onAction,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5.5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(10),
                        color: item.accent.withValues(alpha: 0.18),
                        border: Border.all(color: item.accent.withValues(alpha: 0.52)),
                      ),
                      child: Text(
                        item.ctaLabel,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: item.accent,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
