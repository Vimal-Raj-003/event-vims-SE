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
  final List<int> _tabHistory = [];

  @override
  void initState() {
    super.initState();
    final urlSlug = detectInitialEventSlug();
    if (urlSlug != null && urlSlug.isNotEmpty) _activeSlug = urlSlug;
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    final s = await VimsApiService.loadSession();
    if (!mounted) return;
    if (s != null) {
      setState(() {
        _session = s;
        _portal = s.role;
      });
      if (s.role == 'attendee') {
        _loadAttendeeData();
        _wireLiveAlerts();
      }
    }
  }

  Future<void> _wireLiveAlerts() async {
    final base = await VimsApiService.getApiBase();
    connectLiveAlertsSocket(base, (title, body) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('🔔 $title: $body')),
      );
      _loadAttendeeData();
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
      setState(() {
        _profile = results[0] as AttendeeProfile;
        _history = results[1] as AttendeeHistory;
      });
    } catch (_) {
      // Session invalid or expired
      await VimsApiService.clearSession();
      if (mounted) setState(() => _session = null);
    } finally {
      if (mounted) setState(() => _loadingAttendee = false);
    }
  }

  void _selectAttendeeTab(int next) {
    if (next == _attendeeTab) return;
    setState(() {
      _tabHistory.add(_attendeeTab);
      _attendeeTab = next;
    });
  }

  void _goBack() {
    if (_tabHistory.isNotEmpty) {
      setState(() => _attendeeTab = _tabHistory.removeLast());
    } else if (_attendeeTab != 0) {
      setState(() => _attendeeTab = 0);
    }
  }

  Future<void> _logout() async {
    await VimsApiService.clearSession();
    if (!mounted) return;
    setState(() {
      _session = null;
      _profile = null;
      _history = null;
      _attendeeTab = 0;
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
                setState(() => _portal = 'attendee');
              },
            ),
            ListTile(
              leading: const Icon(Icons.event_available_rounded, color: VimsColors.gold),
              title: const Text('Organiser Portal', style: TextStyle(fontWeight: FontWeight.w700)),
              onTap: () {
                Navigator.pop(context);
                setState(() => _portal = 'organiser');
              },
            ),
            ListTile(
              leading: const Icon(Icons.shield_rounded, color: VimsColors.gold),
              title: const Text('Super Admin Portal', style: TextStyle(fontWeight: FontWeight.w700)),
              onTap: () {
                Navigator.pop(context);
                setState(() => _portal = 'super_admin');
              },
            ),
          ],
        ),
      ),
    );
  }

  void _openNotificationsSheet() {
    final alerts = _history?.liveAnnouncements ?? const [];
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('Notifications',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                IconButton(
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const Divider(),
            if (alerts.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 20),
                child: Center(
                  child: Text('You are all caught up — no notifications yet.',
                      style: TextStyle(color: VimsColors.mutedDark)),
                ),
              )
            else
              ...alerts.take(6).map(
                    (a) => ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.campaign_rounded, color: VimsColors.teal),
                      title: Text(a.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                      subtitle: Text(a.body, style: const TextStyle(fontSize: 12)),
                    ),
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
    final unreadCount = _history?.liveAnnouncements.length ?? 0;

    return VimsPhoneCanvas(
      child: Scaffold(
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
                    // Attendee top-right = Notifications Bell ONLY
                    IconButton(
                      onPressed: _openNotificationsSheet,
                      icon: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          const Icon(Icons.notifications_none_rounded, size: 23),
                          if (unreadCount > 0)
                            Positioned(
                              right: -3,
                              top: -3,
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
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
                      child: const Text('Portals', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                ],
              ),
            ),
          ),
        ),
        body: _buildBody(isAttendeeSignedIn, isDark),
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
        onOpenNotifications: _openNotificationsSheet,
      ),
      AttendeeConnectView(events: _history?.events ?? const []),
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
              LiquidNavItem(label: 'Connect', icon: Icons.person_add_alt_1_rounded),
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
