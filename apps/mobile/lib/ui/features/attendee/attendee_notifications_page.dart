import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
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
  String _pushStatus = 'checking'; // checking | subscribed | prompt | denied | ios_needs_pwa | unsupported
  bool _enablingPush = false;
  bool _sendingTest = false;
  bool _loading = false;
  List<ConnectionSummary> _connections = [];
  List<LiveAnnouncement> _announcements = [];

  @override
  void initState() {
    super.initState();
    _announcements = widget.history?.liveAnnouncements ?? const [];
    _connections = widget.history?.connections ?? const [];
    _checkPushStatus();
    _refreshFeed();
  }

  @override
  void didUpdateWidget(covariant AttendeeNotificationsPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.history != oldWidget.history && widget.history != null) {
      _announcements = widget.history!.liveAnnouncements;
    }
  }

  Future<void> _checkPushStatus() async {
    final s = await getMobilePushStatus();
    if (mounted) setState(() => _pushStatus = s);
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

  Future<void> _handleEnablePush() async {
    if (_enablingPush) return;
    setState(() => _enablingPush = true);
    try {
      final res = await enableMobilePush(
        userId: widget.profile?.id ?? '',
        email: widget.profile?.email ?? '',
        eventId: widget.profile?.eventId ?? '',
        role: 'attendee',
      );
      if (!mounted) return;
      final status = (res['status'] ?? _pushStatus).toString();
      setState(() => _pushStatus = status);
      final msg = (res['message'] ?? 'Updated notification settings').toString();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    } finally {
      if (mounted) setState(() => _enablingPush = false);
    }
  }

  Future<void> _handleTestPush({int delaySeconds = 5}) async {
    if (_sendingTest) return;
    setState(() => _sendingTest = true);
    try {
      final res = await sendTestMobilePush(
        delaySeconds: delaySeconds,
        email: widget.profile?.email ?? '',
      );
      if (!mounted) return;
      final msg = (res['message'] ??
              (res['ok'] == true
                  ? 'Test notification sent!'
                  : 'Enable Mobile Alerts first to receive push notifications.'))
          .toString();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    } finally {
      if (mounted) setState(() => _sendingTest = false);
    }
  }

  Future<void> _respondRequest(ConnectionSummary c, String action) async {
    try {
      await VimsApiService.respondConnection(c.id, action);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            action == 'accept'
                ? 'Connected with ${c.fullName}!'
                : 'Removed request from ${c.fullName}',
          ),
        ),
      );
      await _refreshFeed();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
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
    final recentAccepted =
        _connections.where((c) => c.status == 'ACCEPTED').take(8).toList();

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
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 36),
            children: [
              // ── Real Mobile Push Notifications Control Banner ──
              _buildMobilePushCard(isDark),
              const SizedBox(height: 18),

              // ── Section 1: Connection Requests (Instagram Follow Requests style) ──
              if (incomingRequests.isNotEmpty) ...[
                _sectionHeader('Connection Requests', '${incomingRequests.length} pending'),
                const SizedBox(height: 8),
                ...incomingRequests.map((c) => _buildRequestRow(c, isDark)),
                const SizedBox(height: 18),
              ],

              // ── Section 2: Today / Live Event Updates ──
              _sectionHeader(
                'Live Event Updates',
                _announcements.isEmpty ? '' : '${_announcements.length}',
              ),
              const SizedBox(height: 8),
              if (_announcements.isEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 22, horizontal: 16),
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
                      Icon(Icons.notifications_paused_outlined,
                          color: VimsColors.mutedDark, size: 22),
                      SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'No live organiser updates yet. New alerts will pop up here and on your phone automatically.',
                          style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                        ),
                      ),
                    ],
                  ),
                )
              else
                ..._announcements.asMap().entries.map(
                      (entry) => _buildAnnouncementRow(entry.value, entry.key == 0, isDark),
                    ),

              // ── Section 3: Recent Connections Activity ──
              if (recentAccepted.isNotEmpty) ...[
                const SizedBox(height: 20),
                _sectionHeader('Recent Connections', 'Earlier'),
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

  Widget _buildMobilePushCard(bool isDark) {
    final isSubscribed = _pushStatus == 'subscribed';
    final isIosNeedsPwa = _pushStatus == 'ios_needs_pwa';
    final isDenied = _pushStatus == 'denied';

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: isSubscribed
              ? [
                  VimsColors.teal.withValues(alpha: isDark ? 0.22 : 0.12),
                  VimsColors.navy.withValues(alpha: isDark ? 0.65 : 0.08),
                ]
              : [
                  VimsColors.navy.withValues(alpha: isDark ? 0.85 : 0.08),
                  VimsColors.slateCardTop.withValues(alpha: isDark ? 0.90 : 0.04),
                ],
        ),
        border: Border.all(
          color: isSubscribed
              ? VimsColors.emerald.withValues(alpha: 0.45)
              : VimsColors.gold.withValues(alpha: 0.28),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: isSubscribed
                      ? VimsColors.emerald.withValues(alpha: 0.20)
                      : VimsColors.gold.withValues(alpha: 0.18),
                ),
                child: Icon(
                  isSubscribed
                      ? Icons.notifications_active_rounded
                      : Icons.notification_add_rounded,
                  color: isSubscribed ? VimsColors.emerald : VimsColors.gold,
                  size: 20,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isSubscribed
                          ? 'Live Mobile Push Active ✓'
                          : isIosNeedsPwa
                              ? 'Add to Home Screen for iPhone Alerts'
                              : isDenied
                                  ? 'Notifications Blocked in Browser'
                                  : 'Enable Live Mobile Alerts',
                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isSubscribed
                          ? 'You will receive real mobile alerts even when outside the app or screen is locked.'
                          : isIosNeedsPwa
                              ? 'In Safari tap Share → Add to Home Screen, open VIMS Events from Home Screen, then enable.'
                              : isDenied
                                  ? 'Open browser Site Settings → Notifications → Allow for this site.'
                                  : 'Get instant alerts on your phone for organiser updates, requests & messages — in app or out.',
                      style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              if (!isSubscribed)
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: _enablingPush ? null : _handleEnablePush,
                    icon: const Icon(Icons.notifications_active_outlined, size: 16),
                    label: Text(
                      _enablingPush ? 'Enabling…' : 'Enable Mobile Alerts',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                )
              else ...[
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _sendingTest ? null : () => _handleTestPush(delaySeconds: 0),
                    icon: const Icon(Icons.bolt_rounded, size: 16),
                    label: const Text(
                      'Test Now',
                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                      side: BorderSide(color: VimsColors.teal.withValues(alpha: 0.55)),
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: _sendingTest ? null : () => _handleTestPush(delaySeconds: 5),
                    icon: const Icon(Icons.phone_android_rounded, size: 16),
                    label: Text(
                      _sendingTest ? 'Sending…' : 'Background Test (5s)',
                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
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
          ElevatedButton(
            onPressed: () => _respondRequest(c, 'accept'),
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.teal,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              minimumSize: Size.zero,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            child: const Text('Confirm', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
          ),
        ],
      ),
    );
  }

  Widget _buildAnnouncementRow(LiveAnnouncement a, bool isLatest, bool isDark) {
    return Container(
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
    );
  }

  Widget _buildAcceptedActivityRow(ConnectionSummary c, bool isDark) {
    return InkWell(
      onTap: widget.onOpenConnected,
      borderRadius: BorderRadius.circular(16),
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
