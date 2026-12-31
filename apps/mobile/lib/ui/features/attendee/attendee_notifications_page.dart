import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_flash_cards.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';

/// Instagram-style Full-Page Notifications & Live Mobile Push Activity Feed
class AttendeeNotificationsPage extends StatefulWidget {
  final AttendeeProfile? profile;
  final AttendeeHistory? history;
  final VoidCallback onBackHome;
  final Future<void> Function() onRefreshAll;
  final VoidCallback onOpenConnected;

  const AttendeeNotificationsPage({
    super.key,
    required this.profile,
    required this.history,
    required this.onBackHome,
    required this.onRefreshAll,
    required this.onOpenConnected,
  });

  @override
  State<AttendeeNotificationsPage> createState() => _AttendeeNotificationsPageState();
}

class _AttendeeNotificationsPageState extends State<AttendeeNotificationsPage> {
  bool _loading = false;
  List<ConnectionSummary> _connections = [];
  List<LiveAnnouncement> _announcements = [];
  final Set<String> _processingIds = <String>{};
  final Set<String> _clearedIds = <String>{};
  bool _hideOldAccepted = false;

  String get _clearedStorageKey {
    final em = (widget.profile?.email ?? 'default').trim().toLowerCase();
    return 'vims_cleared_notifs_$em';
  }

  String _alertKey(LiveAnnouncement a) =>
      a.id.isNotEmpty ? a.id : '${a.title}|${a.sentAt}|${a.body}';

  @override
  void initState() {
    super.initState();
    _announcements = widget.history?.liveAnnouncements ?? const [];
    _connections = widget.history?.connections ?? const [];
    _loadClearedIds();
    _refreshFeed();
  }

  Future<void> _loadClearedIds() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getStringList(_clearedStorageKey) ?? const <String>[];
      final hideAcc = prefs.getBool('${_clearedStorageKey}_acc') ?? false;
      if (!mounted) return;
      setState(() {
        _clearedIds
          ..clear()
          ..addAll(saved);
        _hideOldAccepted = hideAcc;
      });
    } catch (_) {}
  }

  Future<void> _persistCleared() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setStringList(_clearedStorageKey, _clearedIds.toList());
      await prefs.setBool('${_clearedStorageKey}_acc', _hideOldAccepted);
    } catch (_) {}
  }

  Future<void> _clearAllNotifications() async {
    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Clear Old Notifications?',
      message: 'This clears all old event updates and connection activity from your feed. Pending requests will stay visible.',
      confirmLabel: 'Clear All',
      accentColor: VimsColors.teal,
      icon: Icons.cleaning_services_rounded,
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      for (final a in _announcements) {
        _clearedIds.add(_alertKey(a));
      }
      _hideOldAccepted = true;
    });
    await _persistCleared();
    if (!mounted) return;
    VimsSonner.success(context, 'Notifications cleared!');
  }

  Future<void> _dismissSingleAnnouncement(LiveAnnouncement a) async {
    setState(() => _clearedIds.add(_alertKey(a)));
    await _persistCleared();
    if (!mounted) return;
    VimsSonner.info(context, 'Notification cleared');
  }

  @override
  void didUpdateWidget(covariant AttendeeNotificationsPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.history != oldWidget.history && widget.history != null) {
      _announcements = widget.history!.liveAnnouncements;
    }
  }

  Future<void> _refreshFeed() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        VimsApiService.listConnections(),
        VimsApiService.getNotifications(),
      ]);
      if (!mounted) return;
      final conns = results[0] as List<ConnectionSummary>;
      final rawAlerts = results[1] as List<Map<String, dynamic>>;
      final alerts = rawAlerts
          .map(
            (a) => LiveAnnouncement(
              id: (a['id'] ?? '').toString(),
              title: (a['title'] ?? '').toString(),
              body: (a['body'] ?? '').toString(),
              sentAt: (a['createdAt'] ?? a['sentAt'] ?? '').toString(),
            ),
          )
          .toList();
      setState(() {
        _connections = conns;
        if (alerts.isNotEmpty) {
          _announcements = alerts;
        } else if (widget.history != null) {
          _announcements = widget.history!.liveAnnouncements;
        }
      });
      await widget.onRefreshAll();
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _respondRequest(ConnectionSummary c, String action) async {
    if (_processingIds.contains(c.id)) return;
    if (action == 'decline') {
      final confirmed = await showVimsConfirmPopup(
        context: context,
        title: 'Decline Connection Request?',
        message:
            'Decline the connection request from ${c.fullName}? Your contact details will remain private.',
        confirmLabel: 'Decline',
        accentColor: VimsColors.rose,
        icon: Icons.person_remove_outlined,
      );
      if (confirmed != true) return;
    }

    setState(() => _processingIds.add(c.id));
    try {
      await VimsApiService.respondConnection(c.id, action);
      if (!mounted) return;
      VimsSonner.show(
        context,
        action == 'accept'
            ? 'Connected with ${c.fullName}!'
            : 'Declined connection request from ${c.fullName}.',
        tone: action == 'accept' ? SonnerTone.success : SonnerTone.warning,
      );
      await _refreshFeed();
    } catch (e) {
      if (!mounted) return;
      VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _processingIds.remove(c.id));
    }
  }

  String _relativeTime(String iso) {
    if (iso.trim().isEmpty) return 'Live';
    final dt = DateTime.tryParse(iso);
    if (dt == null) return 'Live';
    final diff = DateTime.now().difference(dt.toLocal());
    if (diff.inSeconds < 60) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    if (diff.inDays < 7) return '${diff.inDays}d ago';
    return '${dt.day}/${dt.month}';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final incomingRequests =
        _connections.where((c) => c.status == 'PENDING' && c.isIncoming).toList();
    final visibleAnnouncements =
        _announcements.where((a) => !_clearedIds.contains(_alertKey(a))).toList();
    final recentAccepted = _hideOldAccepted
        ? const <ConnectionSummary>[]
        : _connections.where((c) => c.status == 'ACCEPTED').take(8).toList();
    final hasClearable = visibleAnnouncements.isNotEmpty || recentAccepted.isNotEmpty;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) widget.onBackHome();
      },
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: PreferredSize(
          preferredSize: const Size.fromHeight(56),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            decoration: BoxDecoration(
              color: isDark
                  ? VimsColors.midnight.withValues(alpha: 0.94)
                  : VimsColors.cream.withValues(alpha: 0.96),
              border: Border(
                bottom: BorderSide(
                  color: isDark
                      ? VimsColors.gold.withValues(alpha: 0.16)
                      : VimsColors.sandBorder,
                ),
              ),
            ),
            child: SafeArea(
              bottom: false,
              child: Row(
                children: [
                  IconButton(
                    onPressed: widget.onBackHome,
                    tooltip: 'Back to Home',
                    icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
                  ),
                  const SizedBox(width: 4),
                  const Expanded(
                    child: Text(
                      'Notifications',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                    ),
                  ),
                  if (hasClearable)
                    TextButton.icon(
                      onPressed: _clearAllNotifications,
                      icon: const Icon(Icons.delete_sweep_rounded, size: 17),
                      label: const Text(
                        'Clear',
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                      ),
                      style: TextButton.styleFrom(
                        foregroundColor: VimsColors.gold,
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                      ),
                    ),
                  if (_loading)
                    const Padding(
                      padding: EdgeInsets.only(right: 14),
                      child: SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: VimsColors.gold,
                        ),
                      ),
                    )
                  else
                    IconButton(
                      onPressed: _refreshFeed,
                      tooltip: 'Refresh',
                      icon: const Icon(Icons.refresh_rounded, size: 21),
                    ),
                ],
              ),
            ),
          ),
        ),
        body: RefreshIndicator(
          onRefresh: _refreshFeed,
          color: VimsColors.gold,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
            children: [
              // ── Section 1: Requests (Accept / Decline directly here) ──
              if (incomingRequests.isNotEmpty) ...[
                _sectionHeader('Requests', '${incomingRequests.length}'),
                const SizedBox(height: 8),
                ...incomingRequests.map((c) => _buildRequestRow(c, isDark)),
                const SizedBox(height: 18),
              ],

              // ── Section 2: Event Updates ──
              _sectionHeader(
                'Event Updates',
                visibleAnnouncements.isEmpty ? '' : '${visibleAnnouncements.length}',
              ),
              const SizedBox(height: 8),
              if (visibleAnnouncements.isEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(18),
                    color: isDark ? Colors.white.withValues(alpha: 0.03) : Colors.white,
                    border: Border.all(
                      color: isDark
                          ? VimsColors.gold.withValues(alpha: 0.14)
                          : VimsColors.sandBorder,
                    ),
                  ),
                  child: const Row(
                    children: [
                      Icon(Icons.notifications_none_rounded,
                          color: VimsColors.mutedDark, size: 22),
                      SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'All caught up — no updates right now.',
                          style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                        ),
                      ),
                    ],
                  ),
                )
              else
                ...visibleAnnouncements.asMap().entries.map(
                      (entry) => _buildAnnouncementRow(entry.value, entry.key == 0, isDark),
                    ),

              // ── Section 3: Connected ──
              if (recentAccepted.isNotEmpty) ...[
                const SizedBox(height: 14),
                _sectionHeader('Connected', ''),
                const SizedBox(height: 8),
                ...recentAccepted.map((c) => _buildAcceptedActivityRow(c, isDark)),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _sectionHeader(String title, String trailing) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
        ),
        if (trailing.isNotEmpty)
          Text(
            trailing,
            style: const TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: VimsColors.tealLight,
            ),
          ),
      ],
    );
  }

  Widget _buildRequestRow(ConnectionSummary c, bool isDark) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
        border: Border.all(
          color: VimsColors.amber.withValues(alpha: 0.35),
        ),
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 22,
            backgroundColor: VimsColors.navy,
            child: Text(
              c.initials,
              style: const TextStyle(
                color: VimsColors.sand,
                fontSize: 12.5,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                RichText(
                  text: TextSpan(
                    style: TextStyle(
                      fontSize: 13,
                      color: isDark ? VimsColors.cream : VimsColors.midnight,
                    ),
                    children: [
                      TextSpan(
                        text: c.fullName,
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      const TextSpan(text: ' wants to connect with you'),
                    ],
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  [c.designation, c.company].where((s) => s.isNotEmpty).join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              ElevatedButton(
                onPressed: _processingIds.contains(c.id) ? null : () => _respondRequest(c, 'accept'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  minimumSize: Size.zero,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                child: const Text('Accept', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 6),
              OutlinedButton(
                onPressed: _processingIds.contains(c.id) ? null : () => _respondRequest(c, 'decline'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFFF43F5E),
                  side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.45)),
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 8),
                  minimumSize: Size.zero,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                child: const Text('Decline', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildAnnouncementRow(LiveAnnouncement a, bool isLatest, bool isDark) {
    return VimsPressScale(
      onTap: () => showAnnouncementFlashCardPopup(context, a),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          color: isDark
              ? (isLatest ? VimsColors.teal.withValues(alpha: 0.10) : Colors.white.withValues(alpha: 0.04))
              : (isLatest ? VimsColors.teal.withValues(alpha: 0.07) : Colors.white),
          border: Border.all(
            color: isLatest
                ? VimsColors.teal.withValues(alpha: 0.40)
                : (isDark ? VimsColors.gold.withValues(alpha: 0.14) : VimsColors.sandBorder),
          ),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: VimsColors.teal.withValues(alpha: 0.18),
                  ),
                  child: const Icon(Icons.campaign_rounded, color: VimsColors.tealLight, size: 21),
                ),
                if (isLatest)
                  Positioned(
                    right: 0,
                    top: 0,
                    child: Container(
                      width: 10,
                      height: 10,
                      decoration: BoxDecoration(
                        color: VimsColors.tealLight,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: isDark ? VimsColors.midnight : Colors.white,
                          width: 1.5,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          a.title,
                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        _relativeTime(a.sentAt),
                        style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark),
                      ),
                      const SizedBox(width: 4),
                      GestureDetector(
                        onTap: () => _dismissSingleAnnouncement(a),
                        child: const Padding(
                          padding: EdgeInsets.all(2),
                          child: Icon(Icons.close_rounded, size: 15, color: VimsColors.mutedDark),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    a.body,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: isDark ? Colors.white.withValues(alpha: 0.80) : VimsColors.mutedLight,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildAcceptedActivityRow(ConnectionSummary c, bool isDark) {
    return VimsPressScale(
      onTap: () => showConnectionFlashCardPopup(
        context,
        c,
        onOpenFullProfile: widget.onOpenConnected,
      ),
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          color: isDark ? Colors.white.withValues(alpha: 0.03) : Colors.white,
          border: Border.all(
            color: isDark ? VimsColors.gold.withValues(alpha: 0.12) : VimsColors.sandBorder,
          ),
        ),
        child: Row(
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                CircleAvatar(
                  radius: 20,
                  backgroundColor: VimsColors.navy,
                  child: Text(
                    c.initials,
                    style: const TextStyle(
                      color: VimsColors.sand,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                Positioned(
                  right: -2,
                  bottom: -2,
                  child: Container(
                    width: 15,
                    height: 15,
                    decoration: BoxDecoration(
                      color: VimsColors.emerald,
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: isDark ? VimsColors.midnight : Colors.white,
                        width: 1.5,
                      ),
                    ),
                    child: const Icon(Icons.check, size: 9, color: Colors.white),
                  ),
                ),
              ],
            ),
            const SizedBox(width: 11),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  RichText(
                    text: TextSpan(
                      style: TextStyle(
                        fontSize: 12.5,
                        color: isDark ? VimsColors.cream : VimsColors.midnight,
                      ),
                      children: [
                        const TextSpan(text: 'Connected with '),
                        TextSpan(
                          text: c.fullName,
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    [c.designation, c.company, c.eventName].where((s) => s.isNotEmpty).join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, size: 18, color: VimsColors.mutedDark),
          ],
        ),
      ),
    );
  }
}
