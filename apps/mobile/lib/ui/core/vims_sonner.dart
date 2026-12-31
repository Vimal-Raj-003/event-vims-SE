import 'dart:async';
import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'vims_theme.dart';

/// Semantic tones for Sonner-style stacked floating toast popups.
enum SonnerTone { success, error, warning, info, live }

class _SonnerEntry {
  final int id;
  final String? title;
  final String message;
  final SonnerTone tone;
  final Duration duration;
  final String? actionLabel;
  final VoidCallback? onAction;
  final IconData? icon;
  bool dismissing = false;

  _SonnerEntry({
    required this.id,
    this.title,
    required this.message,
    required this.tone,
    required this.duration,
    this.actionLabel,
    this.onAction,
    this.icon,
  });
}

/// Sonner-style stacked, spring-animated frosted-glass floating toast system.
///
/// Supports up to 3 stacked cards with depth scaling, swipe-to-dismiss,
/// auto-dismiss progress hairline, and automatic semantic tone detection.
class VimsSonner {
  static int _nextId = 1;
  static final List<_SonnerEntry> _entries = <_SonnerEntry>[];
  static final Map<int, Timer> _timers = <int, Timer>{};
  static final Map<int, Timer> _exitTimers = <int, Timer>{};
  static OverlayEntry? _overlayEntry;
  static OverlayState? _attachedOverlay;
  static VoidCallback? _hostRefresh;

  /// Shows a Sonner toast, auto-detecting [SonnerTone] from [message] when omitted.
  static void show(
    BuildContext context,
    String message, {
    String? title,
    SonnerTone? tone,
    Duration duration = const Duration(milliseconds: 3600),
    String? actionLabel,
    VoidCallback? onAction,
    IconData? icon,
  }) {
    final cleanMsg = message.trim();
    if (cleanMsg.isEmpty) return;

    final resolvedTone = tone ?? _inferTone(cleanMsg);
    final overlay = Overlay.maybeOf(context, rootOverlay: true);
    if (overlay == null) {
      final messenger = ScaffoldMessenger.maybeOf(context);
      messenger?.showSnackBar(SnackBar(content: Text(cleanMsg)));
      return;
    }

    // Re-attach overlay entry if Navigator/Overlay changed (e.g., tests or route root switch).
    if (_overlayEntry == null || _attachedOverlay != overlay || !_overlayEntry!.mounted) {
      _detachOverlay();
      _attachedOverlay = overlay;
      _overlayEntry = OverlayEntry(
        builder: (_) => _VimsSonnerOverlayHost(
          onBindRefresh: (fn) => _hostRefresh = fn,
        ),
      );
      overlay.insert(_overlayEntry!);
    }

    // Deduplicate identical consecutive message so rapid taps feel clean.
    _entries.removeWhere(
      (e) => !e.dismissing && e.message == cleanMsg && e.title == title,
    );

    final entry = _SonnerEntry(
      id: _nextId++,
      title: title,
      message: cleanMsg,
      tone: resolvedTone,
      duration: duration,
      actionLabel: actionLabel,
      onAction: onAction,
      icon: icon,
    );

    _entries.insert(0, entry);
    // Keep at most 3 visible stacked toasts (classic Sonner stack).
    while (_entries.length > 3) {
      final oldest = _entries.removeLast();
      _timers.remove(oldest.id)?.cancel();
    }

    _scheduleDismiss(entry);
    _hostRefresh?.call();
  }

  static void success(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    show(
      context,
      message,
      title: title,
      tone: SonnerTone.success,
      actionLabel: actionLabel,
      onAction: onAction,
    );
  }

  static void error(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    show(
      context,
      message,
      title: title,
      tone: SonnerTone.error,
      duration: const Duration(milliseconds: 4400),
      actionLabel: actionLabel,
      onAction: onAction,
    );
  }

  static void warning(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    show(
      context,
      message,
      title: title,
      tone: SonnerTone.warning,
      duration: const Duration(milliseconds: 4000),
      actionLabel: actionLabel,
      onAction: onAction,
    );
  }

  static void info(
    BuildContext context,
    String message, {
    String? title,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    show(
      context,
      message,
      title: title,
      tone: SonnerTone.info,
      actionLabel: actionLabel,
      onAction: onAction,
    );
  }

  static void live(
    BuildContext context, {
    required String title,
    required String message,
    String actionLabel = 'View',
    VoidCallback? onAction,
  }) {
    show(
      context,
      message.isNotEmpty ? message : title,
      title: title,
      tone: SonnerTone.live,
      duration: const Duration(milliseconds: 5200),
      actionLabel: onAction != null ? actionLabel : null,
      onAction: onAction,
    );
  }

  static void dismissAll({bool notify = true}) {
    for (final t in _timers.values) {
      t.cancel();
    }
    _timers.clear();
    for (final t in _exitTimers.values) {
      t.cancel();
    }
    _exitTimers.clear();
    _entries.clear();
    if (notify) _hostRefresh?.call();
  }

  static void _scheduleDismiss(_SonnerEntry entry) {
    _timers.remove(entry.id)?.cancel();
    _timers[entry.id] = Timer(entry.duration, () => _dismissById(entry.id));
  }

  static void _pauseDismiss(int id) {
    _timers.remove(id)?.cancel();
  }

  static void _resumeDismiss(_SonnerEntry entry) {
    _timers.remove(entry.id)?.cancel();
    _timers[entry.id] = Timer(
      const Duration(milliseconds: 1800),
      () => _dismissById(entry.id),
    );
  }

  static void _dismissById(int id) {
    _timers.remove(id)?.cancel();
    final idx = _entries.indexWhere((e) => e.id == id);
    if (idx < 0) return;
    _entries[idx].dismissing = true;
    _hostRefresh?.call();
    _exitTimers.remove(id)?.cancel();
    _exitTimers[id] = Timer(const Duration(milliseconds: 210), () {
      _exitTimers.remove(id);
      _entries.removeWhere((e) => e.id == id);
      _hostRefresh?.call();
    });
  }

  static void _detachOverlay() {
    try {
      _overlayEntry?.remove();
    } catch (_) {}
    _overlayEntry = null;
    _attachedOverlay = null;
    _hostRefresh = null;
  }

  static SonnerTone _inferTone(String text) {
    final lower = text.toLowerCase();
    const errorHints = [
      'failed',
      'error',
      'invalid',
      'could not',
      'unable',
      'denied',
      'required',
      'please enter',
      'cannot',
      'expired',
      'not found',
      'unreachable',
      'full',
      'missing',
      'select at least',
      'at least',
    ];
    for (final h in errorHints) {
      if (lower.contains(h)) return SonnerTone.error;
    }

    const warningHints = [
      'declined',
      'rejected',
      'withdrew',
      'deleted',
      'removed',
      'archived',
      'hidden',
      'paused',
      'blocked',
      'suspended',
      'warning',
      'no ',
    ];
    for (final h in warningHints) {
      if (lower.contains(h)) return SonnerTone.warning;
    }

    const successHints = [
      'connected',
      'saved',
      'downloaded',
      'copied',
      'exported',
      'approved',
      'registered',
      'updated',
      'enabled',
      'sent',
      'verified',
      'published',
      'created',
      'success',
      'welcome',
      'restored',
      'unblocked',
      'activated',
      'visible',
      'imported',
      'broadcast',
      'scheduled',
      'working',
    ];
    for (final h in successHints) {
      if (lower.contains(h)) return SonnerTone.success;
    }

    return SonnerTone.info;
  }
}

class _VimsSonnerOverlayHost extends StatefulWidget {
  final ValueChanged<VoidCallback?> onBindRefresh;

  const _VimsSonnerOverlayHost({required this.onBindRefresh});

  @override
  State<_VimsSonnerOverlayHost> createState() => _VimsSonnerOverlayHostState();
}

class _VimsSonnerOverlayHostState extends State<_VimsSonnerOverlayHost> {
  @override
  void initState() {
    super.initState();
    widget.onBindRefresh(_refresh);
  }

  @override
  void dispose() {
    widget.onBindRefresh(null);
    VimsSonner.dismissAll(notify: false);
    super.dispose();
  }

  void _refresh() {
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final items = VimsSonner._entries;
    if (items.isEmpty) return const SizedBox.shrink();

    final topPad = MediaQuery.paddingOf(context).top;
    final screenW = MediaQuery.sizeOf(context).width;
    final isDesktop = screenW > 500;

    // Render deepest cards first so index 0 sits cleanly on top.
    final ordered = <int>[];
    for (int i = items.length - 1; i >= 0; i--) {
      ordered.add(i);
    }

    return Positioned(
      top: topPad + (isDesktop ? 22 : 10),
      left: 0,
      right: 0,
      child: IgnorePointer(
        ignoring: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 432),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: SizedBox(
                height: 120,
                child: Stack(
                  clipBehavior: Clip.none,
                  alignment: Alignment.topCenter,
                  children: [
                    for (final stackIdx in ordered)
                      _SonnerToastCard(
                        key: ValueKey<int>(items[stackIdx].id),
                        entry: items[stackIdx],
                        stackIndex: stackIdx,
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SonnerToastCard extends StatefulWidget {
  final _SonnerEntry entry;
  final int stackIndex;

  const _SonnerToastCard({
    super.key,
    required this.entry,
    required this.stackIndex,
  });

  @override
  State<_SonnerToastCard> createState() => _SonnerToastCardState();
}

class _SonnerToastCardState extends State<_SonnerToastCard>
    with TickerProviderStateMixin {
  late final AnimationController _enterCtrl;
  late final AnimationController _progressCtrl;
  double _dragX = 0;
  double _dragY = 0;
  bool _dragging = false;

  @override
  void initState() {
    super.initState();
    _enterCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 320),
      reverseDuration: const Duration(milliseconds: 180),
    )..forward();

    _progressCtrl = AnimationController(
      vsync: this,
      duration: widget.entry.duration,
    )..forward();
  }

  @override
  void didUpdateWidget(covariant _SonnerToastCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.entry.dismissing && _enterCtrl.status != AnimationStatus.reverse) {
      _enterCtrl.reverse();
    }
  }

  @override
  void dispose() {
    _enterCtrl.dispose();
    _progressCtrl.dispose();
    super.dispose();
  }

  ({Color accent, IconData icon, String defaultTitle}) _toneStyle(SonnerTone tone, bool isDark) {
    switch (tone) {
      case SonnerTone.success:
        return (
          accent: VimsColors.emerald,
          icon: Icons.check_rounded,
          defaultTitle: 'Done',
        );
      case SonnerTone.error:
        return (
          accent: const Color(0xFFF43F5E),
          icon: Icons.priority_high_rounded,
          defaultTitle: 'Action Needed',
        );
      case SonnerTone.warning:
        return (
          accent: VimsColors.amber,
          icon: Icons.warning_amber_rounded,
          defaultTitle: 'Notice',
        );
      case SonnerTone.live:
        return (
          accent: isDark ? VimsColors.tealLight : VimsColors.teal,
          icon: Icons.notifications_active_rounded,
          defaultTitle: 'Live Alert',
        );
      case SonnerTone.info:
        return (
          accent: isDark ? VimsColors.gold : VimsColors.royal,
          icon: Icons.auto_awesome_rounded,
          defaultTitle: 'VIMS Events',
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final reducedMotion = MediaQuery.disableAnimationsOf(context);
    final style = _toneStyle(widget.entry.tone, isDark);
    final idx = widget.stackIndex.clamp(0, 2);
    final targetScale = idx == 0 ? 1.0 : (idx == 1 ? 0.94 : 0.88);
    final targetOffsetY = idx == 0 ? 0.0 : (idx == 1 ? 11.0 : 21.0);
    final targetOpacity = idx == 0 ? 1.0 : (idx == 1 ? 0.84 : 0.62);

    final curvedEnter = CurvedAnimation(
      parent: _enterCtrl,
      curve: reducedMotion ? Curves.linear : Curves.easeOutBack,
      reverseCurve: Curves.easeOutCubic,
    );

    final surfaceColor = isDark
        ? const Color(0xFF0E1D36).withValues(alpha: 0.92)
        : Colors.white.withValues(alpha: 0.95);
    final textPrimary = isDark ? VimsColors.cream : VimsColors.midnight;
    final textSecondary = isDark ? const Color(0xFFCBD5E1) : VimsColors.mutedLight;

    return AnimatedPositioned(
      duration: Duration(milliseconds: reducedMotion ? 0 : 260),
      curve: const Cubic(0.22, 1, 0.36, 1),
      top: targetOffsetY,
      left: 0,
      right: 0,
      child: AnimatedScale(
        duration: Duration(milliseconds: reducedMotion ? 0 : 260),
        curve: const Cubic(0.22, 1, 0.36, 1),
        scale: targetScale,
        alignment: Alignment.topCenter,
        child: AnimatedOpacity(
          duration: Duration(milliseconds: reducedMotion ? 0 : 220),
          opacity: targetOpacity,
          child: AnimatedBuilder(
            animation: curvedEnter,
            builder: (context, child) {
              final t = curvedEnter.value.clamp(0.0, 1.15);
              final fade = _enterCtrl.value.clamp(0.0, 1.0);
              final slideY = reducedMotion ? 0.0 : (1.0 - t) * -22.0;
              final enterScale = reducedMotion ? 1.0 : 0.92 + (0.08 * t);
              return Opacity(
                opacity: fade,
                child: Transform.translate(
                  offset: Offset(_dragX, slideY + _dragY),
                  child: Transform.scale(
                    scale: enterScale,
                    alignment: Alignment.topCenter,
                    child: child,
                  ),
                ),
              );
            },
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onPanStart: (_) {
                _dragging = true;
                _progressCtrl.stop();
                VimsSonner._pauseDismiss(widget.entry.id);
              },
              onPanUpdate: (d) {
                setState(() {
                  _dragX += d.delta.dx * 0.85;
                  // Allow swiping up freely; resist dragging downward.
                  _dragY = (_dragY + d.delta.dy).clamp(-70.0, 18.0);
                });
              },
              onPanEnd: (d) {
                _dragging = false;
                final vx = d.velocity.pixelsPerSecond.dx.abs();
                final vy = d.velocity.pixelsPerSecond.dy;
                if (_dragX.abs() > 75 || _dragY < -28 || vx > 600 || vy < -450) {
                  VimsSonner._dismissById(widget.entry.id);
                } else {
                  setState(() {
                    _dragX = 0;
                    _dragY = 0;
                  });
                  _progressCtrl.forward();
                  VimsSonner._resumeDismiss(widget.entry);
                }
              },
              onTap: widget.entry.onAction != null
                  ? () {
                      final cb = widget.entry.onAction;
                      VimsSonner._dismissById(widget.entry.id);
                      cb?.call();
                    }
                  : null,
              child: Material(
                color: Colors.transparent,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: BackdropFilter(
                    filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                    child: Container(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(18),
                        color: surfaceColor,
                        border: Border.all(
                          color: style.accent.withValues(alpha: isDark ? 0.44 : 0.36),
                          width: 1.15,
                        ),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: isDark ? 0.45 : 0.14),
                            blurRadius: 24,
                            offset: const Offset(0, 10),
                          ),
                          BoxShadow(
                            color: style.accent.withValues(alpha: isDark ? 0.14 : 0.08),
                            blurRadius: 16,
                            spreadRadius: -2,
                          ),
                        ],
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(12, 11, 10, 10),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.center,
                              children: [
                                // Glowing semantic badge
                                Container(
                                  width: 34,
                                  height: 34,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: style.accent.withValues(alpha: 0.16),
                                    border: Border.all(
                                      color: style.accent.withValues(alpha: 0.45),
                                    ),
                                  ),
                                  child: Icon(
                                    widget.entry.icon ?? style.icon,
                                    size: 18,
                                    color: style.accent,
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      if (widget.entry.title != null &&
                                          widget.entry.title!.trim().isNotEmpty) ...[
                                        Row(
                                          children: [
                                            if (widget.entry.tone == SonnerTone.live) ...[
                                              Container(
                                                width: 6.5,
                                                height: 6.5,
                                                margin: const EdgeInsets.only(right: 5),
                                                decoration: BoxDecoration(
                                                  shape: BoxShape.circle,
                                                  color: style.accent,
                                                ),
                                              ),
                                            ],
                                            Expanded(
                                              child: Text(
                                                widget.entry.title!,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                  fontSize: 12.5,
                                                  fontWeight: FontWeight.w800,
                                                  color: textPrimary,
                                                  letterSpacing: -0.1,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          widget.entry.message,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.w600,
                                            color: textSecondary,
                                            height: 1.25,
                                          ),
                                        ),
                                      ] else
                                        Text(
                                          widget.entry.message,
                                          maxLines: 3,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w700,
                                            color: textPrimary,
                                            height: 1.28,
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                                if (widget.entry.actionLabel != null &&
                                    widget.entry.onAction != null) ...[
                                  const SizedBox(width: 8),
                                  GestureDetector(
                                    onTap: () {
                                      final cb = widget.entry.onAction;
                                      VimsSonner._dismissById(widget.entry.id);
                                      cb?.call();
                                    },
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 10,
                                        vertical: 6,
                                      ),
                                      decoration: BoxDecoration(
                                        borderRadius: BorderRadius.circular(10),
                                        color: style.accent.withValues(alpha: 0.16),
                                        border: Border.all(
                                          color: style.accent.withValues(alpha: 0.42),
                                        ),
                                      ),
                                      child: Text(
                                        widget.entry.actionLabel!,
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w800,
                                          color: style.accent,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                                const SizedBox(width: 4),
                                InkWell(
                                  onTap: () => VimsSonner._dismissById(widget.entry.id),
                                  borderRadius: BorderRadius.circular(999),
                                  child: Padding(
                                    padding: const EdgeInsets.all(4),
                                    child: Icon(
                                      Icons.close_rounded,
                                      size: 16,
                                      color: textSecondary.withValues(alpha: 0.75),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          // Sleek auto-dismiss countdown progress hairline
                          if (idx == 0 && !_dragging)
                            AnimatedBuilder(
                              animation: _progressCtrl,
                              builder: (_, __) {
                                final remaining = (1.0 - _progressCtrl.value).clamp(0.0, 1.0);
                                return Align(
                                  alignment: Alignment.centerLeft,
                                  child: FractionallySizedBox(
                                    widthFactor: remaining,
                                    child: Container(
                                      height: 2.2,
                                      decoration: BoxDecoration(
                                        gradient: LinearGradient(
                                          colors: [
                                            style.accent.withValues(alpha: 0.5),
                                            style.accent,
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
