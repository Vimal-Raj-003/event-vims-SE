import 'dart:async';
import 'package:flutter/material.dart';

import 'data/models/vims_models.dart';
import 'data/services/browser_helper.dart';
import 'data/services/vims_api_service.dart';
import 'ui/core/liquid_nav_bar.dart';
import 'ui/core/vims_theme.dart';
import 'ui/features/admin/admin_portal_view.dart';
import 'ui/features/attendee/attendee_connect_view.dart';
import 'ui/features/attendee/attendee_connected_view.dart';
import 'ui/features/attendee/attendee_home_view.dart';
import 'ui/features/attendee/attendee_notifications_page.dart';
import 'ui/features/attendee/attendee_profile_view.dart';
import 'ui/features/attendee/attendee_scan_view.dart';
import 'ui/features/attendee/event_checkin_view.dart';
import 'ui/features/organiser/organiser_portal_view.dart';

void main() {
  runApp(const VimsEventsFlutterApp());
}

class VimsEventsFlutterApp extends StatefulWidget {
  const VimsEventsFlutterApp({super.key});

  @override
  State<VimsEventsFlutterApp> createState() => _VimsEventsFlutterAppState();
}

class _VimsEventsFlutterAppState extends State<VimsEventsFlutterApp> {
  bool _isDark = true;

  @override
  void initState() {
    super.initState();
    VimsApiService.loadDarkMode().then((v) {
      if (mounted) setState(() => _isDark = v);
    });
  }

  void _setDark(bool v) {
    setState(() => _isDark = v);
    VimsApiService.saveDarkMode(v);
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'VIMS Events',
      debugShowCheckedModeBanner: false,
      themeMode: _isDark ? ThemeMode.dark : ThemeMode.light,
      theme: buildVimsLightTheme(),
      darkTheme: buildVimsDarkTheme(),
      home: _VimsRootShell(
        isDark: _isDark,
        onToggleDark: _setDark,
      ),
    );
  }
}

class _VimsRootShell extends StatefulWidget {
  final bool isDark;
  final ValueChanged<bool> onToggleDark;

  const _VimsRootShell({required this.isDark, required this.onToggleDark});

  @override
  State<_VimsRootShell> createState() => _VimsRootShellState();
}

class _VimsRootShellState extends State<_VimsRootShell> {
  // portal: attendee | organiser | super_admin
  String _portal = 'attendee';
  String _activeSlug = 'techsummit-2026-demo';

  VimsUserSession? _session;
  AttendeeProfile? _profile;
  AttendeeHistory? _history;
  bool _loadingAttendee = false;
  int _attendeeTab = 0; // 0: Home, 1: Connect, 2: QR/Scan, 3: Connected, 4: Profile
  bool _showNotificationsPage = false;
  int _seenAlertCount = 0;
  final List<int> _tabHistory = [];

  // Floating in-app live notification banner
  String? _bannerTitle;
  String? _bannerBody;
  Timer? _bannerTimer;
  Timer? _livePollTimer;

  @override
  void initState() {
    super.initState();
    final urlSlug = detectInitialEventSlug();
    if (urlSlug != null && urlSlug.isNotEmpty) _activeSlug = urlSlug;
    final urlPortal = detectInitialPortal();
    if (urlPortal != null) _portal = urlPortal;
    if (detectInitialOpenTarget() == 'notifications') {
      _showNotificationsPage = true;
    }
    listenServiceWorkerOpenNotifications(() {
      if (!mounted) return;
      if (_session?.role == 'attendee') {
        setState(() => _showNotificationsPage = true);
      }
    });
    _restoreSession();
  }

  @override
  void dispose() {
    _bannerTimer?.cancel();
    _livePollTimer?.cancel();
    super.dispose();
  }

  Future<void> _restoreSession() async {
    final s = await VimsApiService.loadSession();
    if (!mounted) return;
    final forcedPortal = detectInitialPortal();
    if (s != null) {
      setState(() {
        _session = s;
        _portal = forcedPortal ?? s.role;
      });
      if (s.role == 'attendee' && _portal == 'attendee') {
        _loadAttendeeData();
        _wireLiveAlerts();
        _startLivePoll();
      }
    }
  }

  void _showInAppBanner(String title, String body) {
    _bannerTimer?.cancel();
    setState(() {
      _bannerTitle = title;
      _bannerBody = body;
    });
    _bannerTimer = Timer(const Duration(seconds: 5), () {
      if (mounted) {
        setState(() {
          _bannerTitle = null;
          _bannerBody = null;
        });
      }
    });
  }

  Future<void> _wireLiveAlerts() async {
    final base = await VimsApiService.getApiBase();
    connectLiveAlertsSocket(base, (title, body, type) {
      if (!mounted) return;
      _showInAppBanner(title, body);
      _loadAttendeeData();
    });
  }

  void _startLivePoll() {
    _livePollTimer?.cancel();
    _livePollTimer = Timer.periodic(const Duration(seconds: 12), (_) async {
      if (!mounted || _session?.role != 'attendee' || _portal != 'attendee') return;
      try {
        final prevAlertCount = _history?.liveAnnouncements.length ?? 0;
        final prevIncoming = (_history?.connections ?? const [])
            .where((c) => c.status == 'PENDING' && c.isIncoming)
            .length;
        final nextHistory = await VimsApiService.getMyHistory();
        if (!mounted) return;
        final nextAlertCount = nextHistory.liveAnnouncements.length;
        final nextIncoming = nextHistory.connections
            .where((c) => c.status == 'PENDING' && c.isIncoming)
            .length;

        setState(() => _history = nextHistory);

        if (nextAlertCount > prevAlertCount && nextHistory.liveAnnouncements.isNotEmpty) {
          final latest = nextHistory.liveAnnouncements.first;
          _showInAppBanner(latest.title, latest.body);
        } else if (nextIncoming > prevIncoming) {
          final latestReq = nextHistory.connections
              .firstWhere((c) => c.status == 'PENDING' && c.isIncoming);
          _showInAppBanner(
            'New Connection Request',
            '${latestReq.fullName} wants to connect with you!',
          );
        }
      } catch (_) {}
    });
  }

  Future<void> _loadAttendeeData() async {
    setState(() => _loadingAttendee = true);
    try {
      final results = await Future.wait([
        VimsApiService.getMe(),
        VimsApiService.getMyHistory(),
      ]);
      if (!mounted) return;
      final prof = results[0] as AttendeeProfile;
      final hist = results[1] as AttendeeHistory;
      setState(() {
        _profile = prof;
        _history = hist;
      });
      // If user already granted browser notifications earlier, silently refresh push subscription metadata
      final pushSt = await getMobilePushStatus();
      if (pushSt == 'subscribed' || pushSt == 'granted_unsubscribed') {
        enableMobilePush(
          userId: prof.id,
          email: prof.email,
          eventId: prof.eventId,
          role: 'attendee',
        );
      }
    } catch (_) {
      await VimsApiService.clearSession();
      if (mounted) setState(() => _session = null);
    } finally {
      if (mounted) setState(() => _loadingAttendee = false);
    }
  }

  void _selectAttendeeTab(int next) {
    if (_showNotificationsPage) {
      setState(() {
        _showNotificationsPage = false;
        _attendeeTab = next;
      });
      return;
    }
    if (next == _attendeeTab) return;
    setState(() {
      _tabHistory.add(_attendeeTab);
      _attendeeTab = next;
    });
  }

  void _goBack() {
    if (_showNotificationsPage) {
      setState(() {
        _showNotificationsPage = false;
        _attendeeTab = 0;
      });
      return;
    }
    if (_tabHistory.isNotEmpty) {
      setState(() => _attendeeTab = _tabHistory.removeLast());
    } else if (_attendeeTab != 0) {
      setState(() => _attendeeTab = 0);
    }
  }

  void _openNotificationsPage() {
    final totalAlerts = _history?.liveAnnouncements.length ?? 0;
    setState(() {
      _seenAlertCount = totalAlerts;
      _showNotificationsPage = true;
      _bannerTitle = null;
      _bannerBody = null;
    });
  }

  void _closeNotificationsToHome() {
    setState(() {
      _showNotificationsPage = false;
      _attendeeTab = 0;
      _tabHistory.clear();
    });
  }

  Future<void> _logout() async {
    _livePollTimer?.cancel();
    await VimsApiService.clearSession();
    if (!mounted) return;
    setState(() {
      _session = null;
      _profile = null;
      _history = null;
      _attendeeTab = 0;
      _showNotificationsPage = false;
    });
  }

  void _openPortalSwitcher() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Switch Portal',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            const SizedBox(height: 12),
            ListTile(
              leading: const Icon(Icons.qr_code_2_rounded, color: VimsColors.teal),
              title: const Text('Attendee Portal', style: TextStyle(fontWeight: FontWeight.w700)),
              onTap: () {
                Navigator.pop(context);
                setState(() {
                  _portal = 'attendee';
                  _showNotificationsPage = false;
                });
              },
            ),
            ListTile(
              leading: const Icon(Icons.event_available_rounded, color: VimsColors.gold),
              title: const Text('Organiser Portal', style: TextStyle(fontWeight: FontWeight.w700)),
              onTap: () {
                Navigator.pop(context);
                setState(() {
                  _portal = 'organiser';
                  _showNotificationsPage = false;
                });
              },
            ),
            ListTile(
              leading: const Icon(Icons.shield_rounded, color: VimsColors.gold),
              title: const Text('Super Admin Portal', style: TextStyle(fontWeight: FontWeight.w700)),
              onTap: () {
                Navigator.pop(context);
                setState(() {
                  _portal = 'super_admin';
                  _showNotificationsPage = false;
                });
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final isAttendeeSignedIn = _portal == 'attendee' && _session?.role == 'attendee';

    final totalAlerts = _history?.liveAnnouncements.length ?? 0;
    final pendingIncoming = (_history?.connections ?? const [])
        .where((c) => c.status == 'PENDING' && c.isIncoming)
        .length;
    final unreadCount = (totalAlerts > _seenAlertCount ? totalAlerts - _seenAlertCount : 0) +
        pendingIncoming;

    // Organiser & Super Admin portals render their own authentic branded AppBar + Bell + Profile Avatar
    if (_portal == 'organiser') {
      return VimsPhoneCanvas(
        child: OrganiserPortalView(
          session: _session,
          onLoggedIn: (s) => setState(() => _session = s),
          onLogout: _logout,
          onSwitchPortal: _openPortalSwitcher,
        ),
      );
    }
    if (_portal == 'super_admin') {
      return VimsPhoneCanvas(
        child: AdminPortalView(
          session: _session,
          onLoggedIn: (s) => setState(() => _session = s),
          onLogout: _logout,
          onSwitchPortal: _openPortalSwitcher,
        ),
      );
    }

    // ── Instagram-style Full-Page Notifications View (with ← Back to Home) ──
    if (isAttendeeSignedIn && _showNotificationsPage) {
      return VimsPhoneCanvas(
        child: Stack(
          children: [
            AttendeeNotificationsPage(
              profile: _profile,
              history: _history,
              onBackHome: _closeNotificationsToHome,
              onRefreshAll: _loadAttendeeData,
              onOpenConnected: () {
                setState(() {
                  _showNotificationsPage = false;
                  _attendeeTab = 3;
                });
              },
            ),
            if (_bannerTitle != null) _buildLiveBanner(isDark),
          ],
        ),
      );
    }

    return VimsPhoneCanvas(
      child: Stack(
        children: [
          Scaffold(
            backgroundColor: Colors.transparent,
            appBar: PreferredSize(
              preferredSize: const Size.fromHeight(56),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                decoration: BoxDecoration(
                  color: isDark
                      ? VimsColors.midnight.withValues(alpha: 0.90)
                      : VimsColors.cream.withValues(alpha: 0.92),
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
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      GestureDetector(
                        onTap: () {
                          if (isAttendeeSignedIn) {
                            _selectAttendeeTab(0);
                          } else {
                            _openPortalSwitcher();
                          }
                        },
                        child: Row(
                          children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(9),
                              child: Image.asset('assets/logo.png', width: 32, height: 32),
                            ),
                            const SizedBox(width: 9),
                            RichText(
                              text: TextSpan(
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w800,
                                  color: isDark ? VimsColors.cream : VimsColors.midnight,
                                ),
                                children: [
                                  const TextSpan(text: 'VIMS '),
                                  TextSpan(
                                    text: 'Events',
                                    style: TextStyle(
                                      color: isDark ? VimsColors.tealLight : VimsColors.teal,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 6),
                            Container(
                              width: 6,
                              height: 6,
                              decoration: const BoxDecoration(
                                shape: BoxShape.circle,
                                color: Color(0xFF0F766E),
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (isAttendeeSignedIn)
                        IconButton(
                          onPressed: _openNotificationsPage,
                          tooltip: 'Notifications',
                          icon: Stack(
                            clipBehavior: Clip.none,
                            children: [
                              const Icon(Icons.notifications_none_rounded, size: 23),
                              if (unreadCount > 0)
                                Positioned(
                                  right: -3,
                                  top: -3,
                                  child: Container(
                                    padding:
                                        const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                                    decoration: BoxDecoration(
                                      color: VimsColors.rose,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      unreadCount > 9 ? '9+' : '$unreadCount',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 9,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        )
                      else
                        TextButton(
                          onPressed: _openPortalSwitcher,
                          child: const Text('Portals',
                              style: TextStyle(fontWeight: FontWeight.w800)),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            body: _buildBody(isAttendeeSignedIn, isDark),
          ),
          if (_bannerTitle != null) _buildLiveBanner(isDark),
        ],
      ),
    );
  }

  Widget _buildLiveBanner(bool isDark) {
    return Positioned(
      left: 12,
      right: 12,
      top: 10,
      child: SafeArea(
        bottom: false,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: _openNotificationsPage,
            borderRadius: BorderRadius.circular(18),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                color: isDark ? const Color(0xFF0E2439) : VimsColors.navy,
                border: Border.all(color: VimsColors.tealLight.withValues(alpha: 0.45)),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.35),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                  ),
                ],
              ),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: VimsColors.teal.withValues(alpha: 0.25),
                    ),
                    child: const Icon(
                      Icons.notifications_active_rounded,
                      color: VimsColors.tealLight,
                      size: 18,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          _bannerTitle ?? 'Live Notification',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if ((_bannerBody ?? '').isNotEmpty)
                          Text(
                            _bannerBody!,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: Colors.white.withValues(alpha: 0.80),
                              fontSize: 11.5,
                            ),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => setState(() {
                      _bannerTitle = null;
                      _bannerBody = null;
                    }),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                    icon: const Icon(Icons.close_rounded, color: Colors.white70, size: 18),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildBody(bool isAttendeeSignedIn, bool isDark) {
    if (_portal == 'organiser') {
      return OrganiserPortalView(
        session: _session,
        onLoggedIn: (s) => setState(() => _session = s),
        onLogout: _logout,
        onSwitchPortal: _openPortalSwitcher,
      );
    }
    if (_portal == 'super_admin') {
      return AdminPortalView(
        session: _session,
        onLoggedIn: (s) => setState(() => _session = s),
        onLogout: _logout,
        onSwitchPortal: _openPortalSwitcher,
      );
    }

    if (!isAttendeeSignedIn) {
      return EventCheckInView(
        initialSlug: _activeSlug,
        onAuthenticated: (s) {
          setState(() {
            _session = s;
            _attendeeTab = 0;
          });
          _loadAttendeeData();
          _wireLiveAlerts();
          _startLivePoll();
        },
        onSwitchPortal: _openPortalSwitcher,
      );
    }

    final pages = [
      AttendeeHomeView(
        profile: _profile,
        history: _history,
        loading: _loadingAttendee,
        onRefresh: _loadAttendeeData,
        onGoConnect: () => _selectAttendeeTab(1),
        onGoScan: () => _selectAttendeeTab(2),
        onGoConnected: () => _selectAttendeeTab(3),
        onGoProfile: () => _selectAttendeeTab(4),
        onOpenNotifications: _openNotificationsPage,
      ),
      AttendeeConnectView(
        events: _history?.events ?? const [],
        connections: _history?.connections ?? const [],
        onGoScan: () => _selectAttendeeTab(2),
      ),
      AttendeeScanView(
        onOpenEventSlug: (slug) async {
          await _logout();
          setState(() => _activeSlug = slug);
        },
      ),
      const AttendeeConnectedView(),
      AttendeeProfileView(
        profile: _profile,
        isDark: widget.isDark,
        onToggleDark: widget.onToggleDark,
        onProfileUpdated: _loadAttendeeData,
        onLogout: _logout,
      ),
    ];

    return Stack(
      children: [
        Positioned.fill(
          child: IndexedStack(
            index: _attendeeTab,
            children: pages,
          ),
        ),

        // Floating Back Button (exact original bottom-24 left-4)
        if (_attendeeTab != 0)
          Positioned(
            left: 16,
            bottom: 98,
            child: GestureDetector(
              onTap: _goBack,
              child: Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: isDark
                      ? const Color(0xFF14223A).withValues(alpha: 0.92)
                      : Colors.white.withValues(alpha: 0.92),
                  border: Border.all(
                    color: isDark
                        ? VimsColors.gold.withValues(alpha: 0.25)
                        : VimsColors.sandBorder,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.22),
                      blurRadius: 12,
                      offset: const Offset(0, 4),
                    ),
                  ],
                ),
                child: const Icon(Icons.chevron_left_rounded, size: 24),
              ),
            ),
          ),

        // Curved-Dip Midnight Navy LiquidNavBar
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: VimsLiquidNavBar(
            activeIndex: _attendeeTab,
            onTap: _selectAttendeeTab,
            items: const [
              LiquidNavItem(label: 'Home', icon: Icons.home_rounded),
              LiquidNavItem(label: 'Events', icon: Icons.groups_rounded),
              LiquidNavItem(label: 'Scan QR', icon: Icons.qr_code_2_rounded, isAnimatedScan: true),
              LiquidNavItem(label: 'Connected', icon: Icons.people_alt_rounded),
              LiquidNavItem(label: 'Profile', icon: Icons.person_rounded),
            ],
          ),
        ),
      ],
    );
  }
}
