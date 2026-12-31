import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_event_charts.dart';
import '../../core/vims_flash_cards.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_theme.dart';

class AttendeeHomeView extends StatefulWidget {
  final AttendeeProfile? profile;
  final AttendeeHistory? history;
  final bool loading;
  final VoidCallback onRefresh;
  final VoidCallback onGoConnect;
  final VoidCallback? onGoDiscover;
  final VoidCallback onGoConnected;
  final VoidCallback onGoScan;
  final VoidCallback onGoProfile;
  final VoidCallback onOpenNotifications;

  final ScrollController? scrollController;

  const AttendeeHomeView({
    super.key,
    required this.profile,
    required this.history,
    required this.loading,
    required this.onRefresh,
    required this.onGoConnect,
    this.onGoDiscover,
    required this.onGoConnected,
    required this.onGoScan,
    required this.onGoProfile,
    required this.onOpenNotifications,
    this.scrollController,
  });

  @override
  State<AttendeeHomeView> createState() => _AttendeeHomeViewState();
}

class _AttendeeHomeViewState extends State<AttendeeHomeView> {
  List<ConnectionSummary> _allConns = [];
  List<Map<String, dynamic>> _notifications = [];
  final Set<String> _clearedNotifIds = <String>{};

  String _alertKey(LiveAnnouncement a) =>
      a.id.isNotEmpty ? a.id : '${a.title}|${a.sentAt}|${a.body}';

  @override
  void initState() {
    super.initState();
    _loadAnalyticsFeeds();
  }

  @override
  void didUpdateWidget(covariant AttendeeHomeView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.history != widget.history) {
      _loadAnalyticsFeeds();
    }
  }

  Future<void> _loadAnalyticsFeeds() async {
    try {
      final results = await Future.wait([
        VimsApiService.listConnections().catchError((_) => <ConnectionSummary>[]),
        VimsApiService.getNotifications().catchError((_) => <Map<String, dynamic>>[]),
      ]);
      final prefs = await SharedPreferences.getInstance();
      final em = (widget.profile?.email ?? 'default').trim().toLowerCase();
      final cleared = prefs.getStringList('vims_cleared_notifs_$em') ?? const <String>[];
      if (!mounted) return;
      setState(() {
        _allConns = results[0] as List<ConnectionSummary>;
        _notifications = results[1] as List<Map<String, dynamic>>;
        _clearedNotifIds
          ..clear()
          ..addAll(cleared);
      });
    } catch (_) {}
  }

  String _formatTime(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return 'Today';
    final h12 = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
    final mm = dt.minute.toString().padLeft(2, '0');
    final ap = dt.hour >= 12 ? 'PM' : 'AM';
    return '$h12:$mm $ap';
  }

  List<EventTimePoint> _buildCrowdActivityPoints() {
    final liveEvent = (widget.history?.events ?? const []).where((e) => e.isLive).firstOrNull;
    final totalMembers = math.max(1, liveEvent?.memberCount ?? 1);
    final slots = ['9 AM', '10 AM', '11 AM', '12 PM', '2 PM', '4 PM', '6 PM'];
    final bucketCounts = List<int>.filled(slots.length, 0);

    // Count real timestamped activity from announcements + notifications into time buckets
    final allTimestamps = <DateTime>[];
    for (final a in (widget.history?.liveAnnouncements ?? const [])) {
      final dt = DateTime.tryParse(a.sentAt)?.toLocal();
      if (dt != null) allTimestamps.add(dt);
    }
    for (final n in _notifications) {
      final raw = (n['createdAt'] ?? n['sentAt'] ?? '').toString();
      final dt = DateTime.tryParse(raw)?.toLocal();
      if (dt != null) allTimestamps.add(dt);
    }

    for (final dt in allTimestamps) {
      final h = dt.hour;
      int idx;
      if (h < 10) {
        idx = 0;
      } else if (h < 11) {
        idx = 1;
      } else if (h < 12) {
        idx = 2;
      } else if (h < 14) {
        idx = 3;
      } else if (h < 16) {
        idx = 4;
      } else if (h < 18) {
        idx = 5;
      } else {
        idx = 6;
      }
      bucketCounts[idx] += 1;
    }

    // Weight distribution across event members so the crowd join curve reflects actual event size + real activity
    final weights = [0.10, 0.24, 0.22, 0.16, 0.14, 0.09, 0.05];
    return List.generate(slots.length, (i) {
      final estimatedJoins = math.max(0, (totalMembers * weights[i]).round());
      final val = estimatedJoins + bucketCounts[i];
      return EventTimePoint(
        label: slots[i],
        value: val,
        detail: val == 1 ? '1 active' : '$val active',
      );
    });
  }

  List<EventTimePoint> _buildInteractionBars() {
    final conns = _allConns.isNotEmpty ? _allConns : (widget.history?.connections ?? const []);
    final accepted = conns.where((c) => c.status == 'ACCEPTED').length;
    final incoming = conns.where((c) => c.status == 'PENDING' && c.isIncoming).length;
    final sent = conns.where((c) => c.status == 'PENDING' && !c.isIncoming).length;
    final updates = (widget.history?.liveAnnouncements.length ?? 0);
    return [
      EventTimePoint(label: 'Connected', value: accepted),
      EventTimePoint(label: 'Requests', value: incoming),
      EventTimePoint(label: 'Sent', value: sent),
      EventTimePoint(label: 'Updates', value: updates),
    ];
  }

  List<InteractionLogItem> _buildInteractionTimeline() {
    final out = <InteractionLogItem>[];
    final conns = _allConns.isNotEmpty ? _allConns : (widget.history?.connections ?? const []);

    // Match notification timestamps to people where available
    for (final n in _notifications.take(4)) {
      final title = (n['title'] ?? '').toString().trim();
      final body = (n['body'] ?? '').toString().trim();
      if (title.isEmpty && body.isEmpty) continue;
      final t = _formatTime((n['createdAt'] ?? n['sentAt'] ?? '').toString());
      final isConn = title.toLowerCase().contains('connect') || body.toLowerCase().contains('connect');
      out.add(InteractionLogItem(
        name: title.isNotEmpty ? title : 'Event Activity',
        subtitle: body,
        status: isConn ? 'Interaction' : 'Event',
        timeLabel: t,
        accent: isConn ? VimsColors.tealLight : VimsColors.gold,
      ));
    }

    for (final c in conns.take(5)) {
      if (out.length >= 6) break;
      final sub = [c.designation, c.company].where((s) => s.isNotEmpty).join(' · ');
      final isAccepted = c.status == 'ACCEPTED';
      final isReq = c.status == 'PENDING' && c.isIncoming;
      out.add(InteractionLogItem(
        name: c.fullName,
        subtitle: sub,
        status: isAccepted ? 'Connected' : (isReq ? 'Requested you' : 'Sent'),
        timeLabel: c.isLiveEvent ? 'Live Event' : 'Past Event',
        accent: isAccepted
            ? VimsColors.emerald
            : (isReq ? VimsColors.amber : VimsColors.tealLight),
      ));
    }

    return out;
  }

  void _openScorePopup(int score, int pct, int totalConns, int totalShares) {
    final totalViews = widget.history?.totalProfileViews ?? 0;
    final totalScans = widget.history?.totalQrScans ?? 0;
    showVimsFlashCardPopup<void>(
      context: context,
      badgeLabel: 'NETWORKING SCORE',
      accentColor: VimsColors.gold,
      front: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(22),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0C1D3B), Color(0xFF132C56), Color(0xFF081427)],
          ),
          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.48), width: 1.25),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 96,
              height: 96,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  CircularProgressIndicator(
                    value: score / 100,
                    strokeWidth: 6.5,
                    backgroundColor: VimsColors.sand.withValues(alpha: 0.20),
                    valueColor: const AlwaysStoppedAnimation(VimsColors.gold),
                    strokeCap: StrokeCap.round,
                  ),
                  Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        '$score',
                        style: const TextStyle(
                          fontSize: 28,
                          fontWeight: FontWeight.w900,
                          color: Colors.white,
                          height: 1,
                        ),
                      ),
                      const Text(
                        'OF 100',
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.8,
                          color: VimsColors.gold,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Text(
              widget.profile?.eventName ?? 'VIMS Events',
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 17,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Profile $pct% · $totalConns connections · $totalShares shares',
              textAlign: TextAlign.center,
              style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
            ),
            const SizedBox(height: 12),
            Text(
              'Tap card to see full breakdown',
              style: TextStyle(
                color: VimsColors.gold.withValues(alpha: 0.85),
                fontSize: 11,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
      ),
      back: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(22),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF0A1628), Color(0xFF0D283A), Color(0xFF07111F)],
          ),
          border: Border.all(color: VimsColors.tealLight.withValues(alpha: 0.45), width: 1.25),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'SCORE BREAKDOWN',
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.0,
                color: VimsColors.tealLight,
              ),
            ),
            const SizedBox(height: 14),
            _scoreMetricLine('Profile Completeness', '$pct%', VimsColors.gold),
            _scoreMetricLine('Accepted Connections', '$totalConns', VimsColors.emerald),
            _scoreMetricLine('Business Card Shares', '$totalShares', VimsColors.tealLight),
            _scoreMetricLine('Profile Views', '$totalViews', VimsColors.sand),
            _scoreMetricLine('QR Scans', '$totalScans', VimsColors.amber),
            const SizedBox(height: 10),
            Text(
              'Connect with members & share your card to reach 100!',
              style: TextStyle(
                fontSize: 11.5,
                color: Colors.white.withValues(alpha: 0.72),
              ),
            ),
          ],
        ),
      ),
      actions: [
        OutlinedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            widget.onGoConnect();
          },
          icon: const Icon(Icons.groups_rounded, size: 16),
          label: const Text('Meet Members', style: TextStyle(fontWeight: FontWeight.w800)),
          style: OutlinedButton.styleFrom(
            foregroundColor: VimsColors.sand,
            backgroundColor: VimsColors.midnight.withValues(alpha: 0.85),
            side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
        ),
        ElevatedButton.icon(
          onPressed: () {
            Navigator.of(context).pop();
            widget.onGoProfile();
          },
          icon: const Icon(Icons.badge_outlined, size: 16),
          label: const Text('My Card', style: TextStyle(fontWeight: FontWeight.w800)),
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

  Widget _scoreMetricLine(String label, String val, Color tint) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 9),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(color: Color(0xFFD5DFEC), fontSize: 12.5, fontWeight: FontWeight.w600)),
          Text(val, style: TextStyle(color: tint, fontSize: 13.5, fontWeight: FontWeight.w800)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.loading && widget.profile == null) {
      return const Center(child: CircularProgressIndicator(color: VimsColors.gold));
    }
    final pct = widget.profile?.completenessPercent ?? 85;
    final totalConns = widget.history?.totalConnections ?? 0;
    final totalShares = widget.history?.totalCardShares ?? 0;
    final score = (pct * 0.4 + math.min(60, totalConns * 4 + totalShares * 1.5))
        .round()
        .clamp(25, 100);

    final alerts = (widget.history?.liveAnnouncements ?? const [])
        .where((a) => !_clearedNotifIds.contains(_alertKey(a)))
        .toList();
    final conns = _allConns.isNotEmpty ? _allConns : (widget.history?.connections ?? const []);
    final incomingReqs = conns.where((c) => c.status == 'PENDING' && c.isIncoming).toList();

    // Quick Notifications Deck — real alerts & pending requests only (no redundant page shortcuts)
    final quickNotifItems = <VimsFlashCardItem>[
      for (final req in incomingReqs.take(3))
        VimsFlashCardItem(
          id: 'req_${req.id}',
          tag: 'REQUEST',
          title: req.fullName,
          subtitle: [req.designation, req.company].where((s) => s.isNotEmpty).join(' · '),
          metricValue: '1',
          metricLabel: 'NEW',
          backHeadline: 'Connection Request',
          backBody: '${req.fullName} wants to connect with you at ${req.eventName}.',
          ctaLabel: 'Open',
          icon: Icons.person_add_alt_1_rounded,
          accent: VimsColors.amber,
          gradient: const [Color(0xFF141E34), Color(0xFF1D2C4D), Color(0xFF0B1324)],
          onAction: widget.onOpenNotifications,
        ),
      for (final a in alerts.take(4))
        VimsFlashCardItem(
          id: 'alert_${a.id}',
          tag: 'UPDATE',
          title: a.title,
          subtitle: a.body,
          metricValue: _formatTime(a.sentAt),
          metricLabel: 'TIME',
          backHeadline: a.title,
          backBody: a.body,
          ctaLabel: 'All',
          icon: Icons.notifications_active_rounded,
          accent: VimsColors.tealLight,
          gradient: const [Color(0xFF092234), Color(0xFF0E3B46), Color(0xFF071622)],
          onAction: widget.onOpenNotifications,
        ),
      if (incomingReqs.isEmpty && alerts.isEmpty)
        VimsFlashCardItem(
          id: 'empty_notif',
          tag: 'LIVE',
          title: widget.profile?.eventName ?? 'VIMS Events',
          subtitle: 'All caught up — new alerts appear here.',
          metricValue: '0',
          metricLabel: 'NEW',
          backHeadline: 'Quick Notifications',
          backBody: 'Live event announcements and connection requests show up right here.',
          ctaLabel: 'Notifications',
          icon: Icons.notifications_none_rounded,
          accent: VimsColors.gold,
          gradient: const [Color(0xFF0C1D3B), Color(0xFF14315E), Color(0xFF091426)],
          onAction: widget.onOpenNotifications,
        ),
    ];

    final crowdPoints = _buildCrowdActivityPoints();
    EventTimePoint peakPoint = crowdPoints.first;
    for (final pt in crowdPoints) {
      if (pt.value > peakPoint.value) peakPoint = pt;
    }

    return RefreshIndicator(
      onRefresh: () async {
        widget.onRefresh();
        await _loadAnalyticsFeeds();
      },
      color: VimsColors.gold,
      child: ListView(
        controller: widget.scrollController,
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 150),
        children: [
          // Live Event Hero
          VimsPopIn(
            delayMs: 0,
            child: Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(26),
                gradient: const LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
                ),
                border: Border.all(color: VimsColors.sand.withValues(alpha: 0.24)),
                boxShadow: [
                  BoxShadow(
                    color: VimsColors.midnight.withValues(alpha: 0.35),
                    blurRadius: 28,
                    offset: const Offset(0, 12),
                  ),
                ],
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.10),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: const Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.circle, size: 7, color: Color(0xFF34D399)),
                              SizedBox(width: 5),
                              Text(
                                'LIVE EVENT',
                                style: TextStyle(
                                  fontSize: 9.5,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 0.7,
                                  color: VimsColors.sand,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          widget.profile?.eventName ?? 'VIMS TechSummit 2026',
                          style: const TextStyle(
                            fontSize: 19,
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                            height: 1.2,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Hi, ${widget.profile?.firstName ?? 'Member'}',
                          style: const TextStyle(fontSize: 12, color: Color(0xFFCBD5E1)),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  VimsPressScale(
                    onTap: () => _openScorePopup(score, pct, totalConns, totalShares),
                    child: SizedBox(
                      width: 62,
                      height: 62,
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          CircularProgressIndicator(
                            value: score / 100,
                            strokeWidth: 4.5,
                            backgroundColor: VimsColors.sand.withValues(alpha: 0.20),
                            valueColor: const AlwaysStoppedAnimation(VimsColors.gold),
                            strokeCap: StrokeCap.round,
                          ),
                          Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                '$score',
                                style: const TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w800,
                                  color: Colors.white,
                                  height: 1.0,
                                ),
                              ),
                              const Text(
                                'TAP',
                                style: TextStyle(
                                  fontSize: 7.5,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 0.6,
                                  color: VimsColors.gold,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),

          // Quick Notifications (Tap to Flip · No Swipe)
          VimsPopIn(
            delayMs: 45,
            child: VimsFlashCardDeck(
              items: quickNotifItems,
              headerTitle: 'QUICK NOTIFICATIONS',
            ),
          ),
          const SizedBox(height: 16),

          // Event Analytics Chart 1: Peak Crowd & Joins by Time (Recharts-style Area Chart)
          VimsPopIn(
            delayMs: 90,
            child: VimsAreaAnalyticsChart(
              title: 'Event Activity by Time',
              peakBadge: 'Peak · ${peakPoint.label}',
              points: crowdPoints,
              strokeColor: VimsColors.tealLight,
            ),
          ),
          const SizedBox(height: 14),

          // Event Analytics Chart 2: Interactions Breakdown + Who & When Timeline
          VimsPopIn(
            delayMs: 135,
            child: VimsInteractionAnalyticsCard(
              title: 'Networking Interactions',
              bars: _buildInteractionBars(),
              interactions: _buildInteractionTimeline(),
            ),
          ),
        ],
      ),
    );
  }
}
