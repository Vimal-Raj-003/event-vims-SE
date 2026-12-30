import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../core/vims_theme.dart';
import 'event_checkin_view.dart';

class AttendeeHomeView extends StatelessWidget {
  final AttendeeProfile? profile;
  final AttendeeHistory? history;
  final bool loading;
  final VoidCallback onRefresh;
  final VoidCallback onGoConnect;
  final VoidCallback onGoConnected;
  final VoidCallback onGoScan;
  final VoidCallback onGoProfile;
  final VoidCallback onOpenNotifications;

  const AttendeeHomeView({
    super.key,
    required this.profile,
    required this.history,
    required this.loading,
    required this.onRefresh,
    required this.onGoConnect,
    required this.onGoConnected,
    required this.onGoScan,
    required this.onGoProfile,
    required this.onOpenNotifications,
  });

  @override
  Widget build(BuildContext context) {
    if (loading && profile == null) {
      return const Center(child: CircularProgressIndicator(color: VimsColors.gold));
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final pct = profile?.completenessPercent ?? 85;
    final totalConns = history?.totalConnections ?? 0;
    final totalShares = history?.totalCardShares ?? 0;
    final totalViews = history?.totalProfileViews ?? 0;
    final totalScans = history?.totalQrScans ?? 0;
    final score = (pct * 0.4 + math.min(60, totalConns * 4 + totalShares * 1.5))
        .round()
        .clamp(25, 100);

    final pastEvents = (history?.events ?? const []).where((e) => !e.isLive).toList();
    final alerts = history?.liveAnnouncements ?? const [];
    final conns = history?.connections ?? const [];

    return RefreshIndicator(
      onRefresh: () async => onRefresh(),
      color: VimsColors.gold,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
        children: [
          // Live Event Hero with Circular Networking Score Ring
          Container(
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
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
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
                          if (history?.isReturningUser == true)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                              decoration: BoxDecoration(
                                color: VimsColors.gold.withValues(alpha: 0.20),
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(color: VimsColors.gold.withValues(alpha: 0.38)),
                              ),
                              child: Text(
                                '${history!.totalEvents} Events Attended',
                                style: const TextStyle(
                                  fontSize: 9.5,
                                  fontWeight: FontWeight.w800,
                                  color: VimsColors.sand,
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        profile?.eventName ?? 'VIMS TechSummit 2026',
                        style: const TextStyle(
                          fontSize: 19,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                          height: 1.2,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Hi, ${profile?.firstName ?? 'Member'} · Profile $pct%',
                        style: const TextStyle(fontSize: 12, color: Color(0xFFCBD5E1)),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                SizedBox(
                  width: 64,
                  height: 64,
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
                      Text(
                        '$score',
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // Live Updates
          VimsGlassCard(
            radius: 22,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.circle, size: 7, color: VimsColors.teal),
                        const SizedBox(width: 6),
                        Text(
                          'LIVE UPDATES',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.8,
                            color: isDark ? VimsColors.tealLight : VimsColors.teal,
                          ),
                        ),
                      ],
                    ),
                    GestureDetector(
                      onTap: onOpenNotifications,
                      child: const Text(
                        'All →',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                          color: VimsColors.mutedDark,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (alerts.isEmpty)
                  const Text(
                    'No organiser announcements yet.',
                    style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                  )
                else
                  ...alerts.take(2).map(
                        (a) => Container(
                          width: double.infinity,
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(14),
                            color: isDark
                                ? Colors.white.withValues(alpha: 0.04)
                                : VimsColors.cream,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                a.title,
                                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                a.body,
                                style: TextStyle(
                                  fontSize: 11.5,
                                  color: isDark ? VimsColors.mutedDark : VimsColors.mutedLight,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // 2x2 Signature Tall Metric Cards
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 1.48,
            children: [
              _metricCard(
                context,
                label: 'CONNECTIONS',
                value: '$totalConns',
                cta: history?.isReturningUser == true ? 'All Events →' : 'View →',
                icon: Icons.groups_rounded,
                iconTint: isDark ? VimsColors.tealLight : VimsColors.teal,
                onTap: onGoConnected,
              ),
              _metricCard(
                context,
                label: 'CARD SHARES',
                value: '$totalShares',
                cta: 'Share →',
                icon: Icons.share_rounded,
                iconTint: isDark ? VimsColors.gold : VimsColors.bronze,
                onTap: onGoProfile,
              ),
              _metricCard(
                context,
                label: 'PROFILE VIEWS',
                value: '$totalViews',
                cta: '$pct%',
                icon: Icons.visibility_rounded,
                iconTint: isDark ? VimsColors.sand : VimsColors.navy,
                onTap: onGoProfile,
              ),
              _metricCard(
                context,
                label: 'QR SCANS',
                value: '$totalScans',
                cta: 'Scan →',
                icon: Icons.qr_code_scanner_rounded,
                iconTint: isDark ? VimsColors.tealLight : VimsColors.teal,
                onTap: onGoScan,
              ),
            ],
          ),
          const SizedBox(height: 14),

          // Previous Events
          if (pastEvents.isNotEmpty) ...[
            VimsGlassCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Previous Events (${pastEvents.length})',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                      ),
                      GestureDetector(
                        onTap: onGoConnect,
                        child: Text(
                          'People to Connect →',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: isDark ? VimsColors.tealLight : VimsColors.teal,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  ...pastEvents.take(3).map(
                        (e) => GestureDetector(
                          onTap: onGoConnect,
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(16),
                              color: isDark
                                  ? Colors.white.withValues(alpha: 0.04)
                                  : VimsColors.cream,
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        e.name,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                      Text(
                                        e.venue,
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
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(999),
                                    color: VimsColors.gold.withValues(alpha: 0.16),
                                  ),
                                  child: Text(
                                    '${e.memberCount} members',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w800,
                                      color: isDark ? VimsColors.gold : VimsColors.bronze,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],

          // Recent Connections
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'Your Connections (${conns.length})',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                    ),
                    GestureDetector(
                      onTap: onGoConnected,
                      child: Text(
                        'See All →',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: isDark ? VimsColors.tealLight : VimsColors.teal,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (conns.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 10),
                    child: Center(
                      child: Text(
                        'No connections yet',
                        style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                      ),
                    ),
                  )
                else
                  ...conns.take(4).map(
                        (c) => GestureDetector(
                          onTap: onGoConnected,
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(16),
                              color: isDark
                                  ? Colors.white.withValues(alpha: 0.04)
                                  : VimsColors.cream,
                            ),
                            child: Row(
                              children: [
                                CircleAvatar(
                                  radius: 20,
                                  backgroundColor: VimsColors.navy,
                                  child: Text(
                                    c.initials,
                                    style: const TextStyle(
                                      color: VimsColors.sand,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        c.fullName,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 13,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                      Text(
                                        [c.designation, c.company]
                                            .where((s) => s.isNotEmpty)
                                            .join(' · '),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 11.5,
                                          color: VimsColors.mutedDark,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(999),
                                    color: c.isLiveEvent
                                        ? VimsColors.emerald.withValues(alpha: 0.16)
                                        : VimsColors.gold.withValues(alpha: 0.20),
                                  ),
                                  child: Text(
                                    c.isLiveEvent ? 'Live' : 'Past',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w800,
                                      color: c.isLiveEvent
                                          ? (isDark ? const Color(0xFF6EE7B7) : const Color(0xFF047857))
                                          : (isDark ? VimsColors.gold : VimsColors.bronze),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // Compact Get the App -> Play Store button
          VimsGlassCard(
            radius: 18,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            onTap: () => openExternalUrl(kPlayStoreAppUrl),
            child: const Row(
              children: [
                Icon(Icons.shop_rounded, color: VimsColors.tealLight, size: 22),
                SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Install VIMS Events App',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                      ),
                      Text(
                        'Download on Google Play Store',
                        style: TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                      ),
                    ],
                  ),
                ),
                Icon(Icons.open_in_new_rounded, size: 17, color: VimsColors.gold),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _metricCard(
    BuildContext context, {
    required String label,
    required String value,
    required String cta,
    required IconData icon,
    required Color iconTint,
    required VoidCallback onTap,
  }) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return VimsGlassCard(
      radius: 20,
      padding: const EdgeInsets.all(14),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.6,
                    color: isDark ? VimsColors.gold : VimsColors.bronze,
                  ),
                ),
              ),
              Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(
                  color: iconTint.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(9),
                ),
                child: Icon(icon, size: 15, color: iconTint),
              ),
            ],
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                value,
                style: const TextStyle(
                  fontSize: 28,
                  fontWeight: FontWeight.w800,
                  height: 1,
                ),
              ),
              Text(
                cta,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: isDark ? VimsColors.tealLight : VimsColors.teal,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
