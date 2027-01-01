import 'dart:async';
import 'package:flutter/material.dart';

import 'data/models/vims_models.dart';
import 'data/services/browser_helper.dart';
import 'data/services/vims_api_service.dart';
import 'ui/core/liquid_nav_bar.dart';
import 'ui/core/vims_pages.dart';
import 'ui/core/vims_popups.dart';
import 'ui/core/vims_sonner.dart';
import 'ui/core/vims_theme.dart';
import 'ui/features/admin/admin_live_logins_page.dart';
import 'ui/features/admin/admin_portal_view.dart';
import 'ui/features/auth/app_entry_login_view.dart';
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
  String _themeModePref = 'dark'; // 'dark' | 'light' | 'system'

  @override
  void initState() {
    super.initState();
    VimsApiService.loadThemeMode().then((v) {
      if (mounted) setState(() => _themeModePref = v);
    });
  }

  ThemeMode get _resolvedThemeMode {
    if (_themeModePref == 'light') return ThemeMode.light;
    if (_themeModePref == 'system') return ThemeMode.system;
    return ThemeMode.dark;
  }

  void _setThemeMode(String mode) {
    final clean = (mode == 'light' || mode == 'system') ? mode : 'dark';
    setState(() => _themeModePref = clean);
    VimsApiService.saveThemeMode(clean);
  }

  void _setDark(bool v) => _setThemeMode(v ? 'dark' : 'light');

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'VConnect',
      debugShowCheckedModeBanner: false,
      themeMode: _resolvedThemeMode,
      theme: buildVimsLightTheme(),
      darkTheme: buildVimsDarkTheme(),
      home: _VimsRootShell(
        isDark: _themeModePref != 'light',
        themeModePref: _themeModePref,
        onToggleDark: _setDark,
        onSetThemeMode: _setThemeMode,
      ),
    );
  }
}

class _VimsRootShell extends StatefulWidget {
  final bool isDark;
  final String themeModePref;
  final ValueChanged<bool> onToggleDark;
  final ValueChanged<String> onSetThemeMode;

  const _VimsRootShell({
    required this.isDark,
    required this.themeModePref,
    required this.onToggleDark,
    required this.onSetThemeMode,
  });

  @override
  State<_VimsRootShell> createState() => _VimsRootShellState();
}

class _VimsRootShellState extends State<_VimsRootShell> {
  // portal: attendee | organiser | super_admin
  String _portal = 'attendee';
  String _activeSlug = 'techsummit-2026-demo';
  bool _showEventCheckIn = false;
  bool _showLoginsDirect = false;
  bool _switchingRole = false;
  bool _hasOrganiserAccount = false;
  bool _hasAttendeeAccount = false;

  VimsUserSession? _session;
  AttendeeProfile? _profile;
  AttendeeHistory? _history;
  bool _loadingAttendee = false;
  int _attendeeTab = 0; // 0: Home, 1: Connect, 2: QR/Scan, 3: Connected, 4: Profile
  int _eventsSubTab = 0; // 0: My Communities, 1: Discover Events
  bool _showNotificationsPage = false;
  int _seenAlertCount = 0;
  final List<int> _tabHistory = [];

  final _homeScrollCtrl = ScrollController();
  final _eventsScrollCtrl = ScrollController();
  final _connectedScrollCtrl = ScrollController();
  final _profileScrollCtrl = ScrollController();

  Timer? _livePollTimer;

  @override
  void initState() {
    super.initState();
    final urlSlug = detectInitialEventSlug();
    if (urlSlug != null && urlSlug.isNotEmpty) {
      _activeSlug = urlSlug;
      _showEventCheckIn = true;
    }
    final urlPortal = detectInitialPortal();
    if (urlPortal == 'logins') {
      _portal = 'super_admin';
      _showLoginsDirect = true;
    } else if (urlPortal != null) {
      _portal = urlPortal;
    }
    if (detectInitialOpenTarget() == 'notifications') {
      _showNotificationsPage = true;
    }
    listenServiceWorkerOpenNotifications(() {
      if (!mounted) return;
      if (_session?.role == 'attendee') {
        setState(() => _showNotificationsPage = true);
      }
    });
    listenNativeDeepLinks((slug) {
      if (!mounted || slug.isEmpty) return;
      setState(() {
        _portal = 'attendee';
        _activeSlug = slug;
        _showNotificationsPage = false;
        _showLoginsDirect = false;
        _showEventCheckIn = true;
      });
    });
    _restoreSession();
  }

  @override
  void dispose() {
    _livePollTimer?.cancel();
    _homeScrollCtrl.dispose();
    _eventsScrollCtrl.dispose();
    _connectedScrollCtrl.dispose();
    _profileScrollCtrl.dispose();
    disconnectLiveAlertsSocket();
    super.dispose();
  }

  void _scrollAttendeeTabToTop(int tabIdx) {
    final ctrl = tabIdx == 0
        ? _homeScrollCtrl
        : tabIdx == 1
            ? _eventsScrollCtrl
            : tabIdx == 3
                ? _connectedScrollCtrl
                : tabIdx == 4
                    ? _profileScrollCtrl
                    : null;
    if (ctrl != null && ctrl.hasClients && ctrl.offset > 0) {
      ctrl.animateTo(
        0,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOutCubic,
      );
    }
  }

  Future<void> _restoreSession() async {
    final s = await VimsApiService.loadSession();
    if (!mounted) return;
    final forcedPortal = detectInitialPortal();
    if (s != null) {
      setState(() {
        _session = s;
        _portal = _showEventCheckIn
            ? 'attendee'
            : (forcedPortal == 'logins' ? 'super_admin' : (forcedPortal ?? s.role));
      });
      if (s.role == 'attendee' && _portal == 'attendee' && !_showEventCheckIn) {
        _loadAttendeeData();
        _wireLiveAlerts();
        _startLivePoll();
      }
      _syncRoleCapabilities();
    }
  }

  Future<void> _syncRoleCapabilities() async {
    if (_session == null) {
      if (mounted) {
        setState(() {
          _hasOrganiserAccount = false;
          _hasAttendeeAccount = false;
        });
      }
      return;
    }
    final me = await VimsApiService.getUnifiedMe();
    if (!mounted) return;
    if (me == null) {
      setState(() {
        _hasOrganiserAccount = _session?.role == 'organiser';
        _hasAttendeeAccount = _session?.role == 'attendee';
      });
      return;
    }
    final caps = (me['capabilities'] as Map?) ?? const {};
    final orgId = (me['organiserId'] ?? '').toString().trim();
    final attId = (me['attendeeId'] ?? '').toString().trim();
    final defaultPortal = (me['defaultPortal'] ?? '').toString().toUpperCase();
    setState(() {
      _hasOrganiserAccount = caps['organiser'] == true || orgId.isNotEmpty;
      _hasAttendeeAccount =
          attId.isNotEmpty || defaultPortal == 'ATTENDEE' || _session?.role == 'attendee';
    });
  }

  void _showInAppBanner(String title, String body) {
    if (!mounted) return;
    VimsSonner.live(
      context,
      title: title,
      message: body,
      actionLabel: 'View',
      onAction: _openNotificationsPage,
    );
  }

  Future<void> _wireLiveAlerts() async {
    final token = _session?.token.trim() ?? '';
    if (token.isEmpty) {
      disconnectLiveAlertsSocket();
      return;
    }
    final base = await VimsApiService.getApiBase();
    connectLiveAlertsSocket(base, token, (title, body, type) {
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
          showLocalMobileNotification(latest.title, latest.body);
        } else if (nextIncoming > prevIncoming) {
          final latestReq = nextHistory.connections
              .firstWhere((c) => c.status == 'PENDING' && c.isIncoming);
          _showInAppBanner(
            'Connection Request',
            '${latestReq.fullName} wants to connect.',
          );
          showLocalMobileNotification(
            'Connection Request',
            '${latestReq.fullName} wants to connect.',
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
      // Silently register OS/Push notifications automatically (never shows raw push errors)
      final pushSt = await getMobilePushStatus();
      if (pushSt == 'prompt' || pushSt == 'subscribed' || pushSt == 'granted_unsubscribed') {
        enableMobilePush(
          userId: prof.id,
          email: prof.email,
          eventId: prof.eventId,
          role: 'attendee',
        );
      }
    } catch (_) {
      disconnectLiveAlertsSocket();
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
      WidgetsBinding.instance.addPostFrameCallback((_) => _scrollAttendeeTabToTop(next));
      return;
    }
    if (next == _attendeeTab) {
      _scrollAttendeeTabToTop(next);
      return;
    }
    setState(() {
      _tabHistory.add(_attendeeTab);
      _attendeeTab = next;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollAttendeeTabToTop(next));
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
    VimsSonner.dismissAll();
    setState(() {
      _seenAlertCount = totalAlerts;
      _showNotificationsPage = true;
    });
  }

  void _closeNotificationsToHome() {
    setState(() {
      _showNotificationsPage = false;
      _attendeeTab = 0;
      _tabHistory.clear();
    });
  }

  Future<bool> _confirmAttendeeLoginOnce() async {
    final emailCtrl = TextEditingController(text: _session?.email ?? '');
    final passCtrl = TextEditingController();
    bool obscure = true;
    bool verifying = false;
    String? err;

    final verified = await showVimsGlassDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => VimsPopupSurface(
          borderTint: VimsColors.teal,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Attendee Login',
                style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 6),
              const Text(
                'Log in with your email and password to switch into Attendee Portal.',
                style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
              ),
              const SizedBox(height: 12),
              if (err != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Text(
                    err!,
                    style: const TextStyle(
                      color: Color(0xFFF43F5E),
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              TextField(
                controller: emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Email',
                  prefixIcon: Icon(Icons.mail_outline_rounded, size: 19),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: passCtrl,
                obscureText: obscure,
                autofocus: true,
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: const Icon(Icons.lock_outline_rounded, size: 19),
                  suffixIcon: IconButton(
                    onPressed: () => setDlgState(() => obscure = !obscure),
                    icon: Icon(
                      obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                      size: 19,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: verifying ? null : () => Navigator.of(ctx).pop(false),
                      child: const Text('Cancel'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: verifying
                          ? null
                          : () async {
                              final em = emailCtrl.text.trim();
                              final pw = passCtrl.text;
                              if (em.isEmpty || pw.isEmpty) {
                                setDlgState(() => err = 'Enter your email and password.');
                                return;
                              }
                              setDlgState(() {
                                verifying = true;
                                err = null;
                              });
                              try {
                                await VimsApiService.unifiedLogin(em, pw);
                                if (ctx.mounted) Navigator.of(ctx).pop(true);
                              } catch (e) {
                                setDlgState(() {
                                  verifying = false;
                                  err = e.toString().replaceFirst('Exception: ', '');
                                });
                              }
                            },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.teal,
                        foregroundColor: Colors.white,
                      ),
                      child: Text(
                        verifying ? 'Verifying…' : 'Login & Switch',
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    emailCtrl.dispose();
    passCtrl.dispose();
    return verified == true;
  }

  Future<void> _switchRoleMode(String targetPortal) async {
    if (_switchingRole) return;
    final goingOrganiser = targetPortal == 'organiser';
    if (!goingOrganiser) {
      final loggedIn = await _confirmAttendeeLoginOnce();
      if (!loggedIn || !mounted) return;
    } else {
      final confirmed = await showVimsConfirmPopup(
        context: context,
        title: _hasOrganiserAccount ? 'Switch to Organiser Portal?' : 'Want to host an event?',
        message: _hasOrganiserAccount
            ? 'Open Organiser Studio using your same email (${_session?.email ?? ''})?'
            : 'Activate Organiser mode using your same email (${_session?.email ?? ''}) to host & manage events?',
        confirmLabel: _hasOrganiserAccount ? 'Switch to Organiser' : 'Continue',
        accentColor: VimsColors.gold,
        confirmTextColor: VimsColors.midnight,
        icon: Icons.event_available_rounded,
      );
      if (confirmed != true || !mounted) return;
    }
    setState(() => _switchingRole = true);
    try {
      var res = await VimsApiService.switchPortalMode(portal: targetPortal);
      if (!mounted) return;

      if (targetPortal == 'organiser' && res['needsOrganiserSetup'] == true) {
        final orgCtrl = TextEditingController();
        final sameEmail = (res['email'] ?? _session?.email ?? '').toString();
        final orgName = await showVimsGlassDialog<String>(
          context: context,
          builder: (ctx) => VimsPopupSurface(
            borderTint: VimsColors.gold,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Activate Organiser Mode',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 6),
                Text(
                  'Uses your same email ($sameEmail). Enter your organisation name to start hosting events.',
                  style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: orgCtrl,
                  autofocus: true,
                  decoration: const InputDecoration(
                    labelText: 'Organisation / Company Name',
                    hintText: 'e.g. VIMS Tech Events',
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => Navigator.of(ctx).pop(),
                        child: const Text('Cancel'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () {
                          final v = orgCtrl.text.trim();
                          if (v.length < 2) return;
                          Navigator.of(ctx).pop(v);
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.gold,
                          foregroundColor: VimsColors.midnight,
                        ),
                        child: const Text('Switch Mode',
                            style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
        orgCtrl.dispose();
        if (orgName == null || orgName.trim().length < 2 || !mounted) return;
        res = await VimsApiService.switchPortalMode(
          portal: 'organiser',
          organisation: orgName.trim(),
        );
        if (!mounted) return;
      }

      final token = (res['accessToken'] ?? '').toString();
      if (token.isEmpty) {
        throw Exception('Could not switch profile mode.');
      }
      final user = (res['user'] as Map?) ?? const {};
      final nextSession = VimsUserSession(
        token: token,
        role: targetPortal,
        email: (user['email'] ?? _session?.email ?? '').toString(),
        name: (user['name'] ?? _session?.name ?? '').toString(),
        eventId: user['eventId']?.toString(),
      );
      await VimsApiService.saveSession(nextSession);
      if (!mounted) return;
      setState(() {
        _session = nextSession;
        _portal = targetPortal;
        _showNotificationsPage = false;
        _attendeeTab = 0;
        if (targetPortal == 'organiser') _hasOrganiserAccount = true;
        if (targetPortal == 'attendee') _hasAttendeeAccount = true;
      });
      _syncRoleCapabilities();
      if (targetPortal == 'attendee') {
        _loadAttendeeData();
        _wireLiveAlerts();
        _startLivePoll();
        VimsSonner.success(context, 'Switched to Attendee Mode');
      } else {
        _livePollTimer?.cancel();
        disconnectLiveAlertsSocket();
        VimsSonner.success(context, 'Switched to Organiser Mode');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _switchingRole = false);
    }
  }

  Future<void> _logout() async {
    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Sign Out?',
      message: 'Are you sure you want to sign out of VConnect? You will be taken back to the start screen.',
      confirmLabel: 'Sign Out',
      cancelLabel: 'Cancel',
      accentColor: VimsColors.rose,
      icon: Icons.logout_rounded,
    );
    if (confirmed != true || !mounted) return;

    _livePollTimer?.cancel();
    disconnectLiveAlertsSocket();
    await VimsApiService.clearSession();
    resetBrowserUrlToRoot();
    if (!mounted) return;
    Navigator.of(context).popUntil((route) => route.isFirst);
    setState(() {
      _session = null;
      _profile = null;
      _history = null;
      _portal = 'attendee';
      _activeSlug = 'techsummit-2026-demo';
      _showEventCheckIn = false;
      _showLoginsDirect = false;
      _switchingRole = false;
      _hasOrganiserAccount = false;
      _hasAttendeeAccount = false;
      _attendeeTab = 0;
      _eventsSubTab = 0;
      _showNotificationsPage = false;
      _seenAlertCount = 0;
      _tabHistory.clear();
    });
  }

  void _openPortalSwitcher() {
    pushVimsPage(
      context,
      VimsAccountPage(
        name: _session?.name ?? '',
        email: _session?.email ?? '',
        roleLabel: _portal == 'organiser'
            ? 'Organiser Studio'
            : _portal == 'super_admin'
                ? 'Super Admin'
                : 'Attendee App',
        badgeColor: _portal == 'super_admin'
            ? VimsColors.rose
            : _portal == 'organiser'
                ? VimsColors.gold
                : VimsColors.teal,
        currentPortal: _portal,
        onToggleDark: widget.onToggleDark,
        onSelectPortal: (next) {
          setState(() {
            _portal = next;
            _showNotificationsPage = false;
          });
        },
        onLogout: _session != null ? _logout : null,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final isAttendeeSignedIn =
        _portal == 'attendee' && _session?.role == 'attendee' && !_showEventCheckIn;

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
          isDark: isDark,
          onToggleDark: widget.onToggleDark,
          onLoggedIn: (s) {
            setState(() => _session = s);
            _syncRoleCapabilities();
          },
          onLogout: _logout,
          onSwitchPortal: _openPortalSwitcher,
          hasAttendeeAccount: _hasAttendeeAccount,
          onSwitchToAttendee: () => _switchRoleMode('attendee'),
          onSelectPortal: (next) => setState(() {
            _portal = next;
            _showNotificationsPage = false;
          }),
        ),
      );
    }
    if (_portal == 'super_admin') {
      if (_showLoginsDirect && _session?.role == 'super_admin') {
        return VimsPhoneCanvas(
          child: AdminLiveLoginsPage(
            onBack: () => setState(() => _showLoginsDirect = false),
          ),
        );
      }
      return VimsPhoneCanvas(
        child: AdminPortalView(
          session: _session,
          isDark: isDark,
          onToggleDark: widget.onToggleDark,
          onLoggedIn: (s) => setState(() => _session = s),
          onLogout: _logout,
          onSwitchPortal: _openPortalSwitcher,
          onSelectPortal: (next) => setState(() {
            _portal = next;
            _showNotificationsPage = false;
          }),
        ),
      );
    }

    // ── Instagram-style Full-Page Notifications View (with ← Back to Home) ──
    if (isAttendeeSignedIn && _showNotificationsPage) {
      return VimsPhoneCanvas(
        child: AttendeeNotificationsPage(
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
                          }
                        },
                        child: Row(
                          children: [
                            const VimsLogoBadge(size: 32),
                            const SizedBox(width: 9),
                            RichText(
                              text: TextSpan(
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w800,
                                  color: isDark ? VimsColors.cream : VimsColors.midnight,
                                ),
                                children: [
                                  const TextSpan(text: 'V'),
                                  TextSpan(
                                    text: 'Connect',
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
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          VimsThemeToggleButton(
                            isDark: isDark,
                            onToggleDark: widget.onToggleDark,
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
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
            body: _buildBody(isAttendeeSignedIn, isDark),
          ),
        ],
      ),
    );
  }

  Widget _buildBody(bool isAttendeeSignedIn, bool isDark) {
    if (_portal == 'organiser') {
      return OrganiserPortalView(
        session: _session,
        isDark: isDark,
        onToggleDark: widget.onToggleDark,
        onLoggedIn: (s) => setState(() => _session = s),
        onLogout: _logout,
        onSwitchPortal: _openPortalSwitcher,
      );
    }
    if (_portal == 'super_admin') {
      return AdminPortalView(
        session: _session,
        isDark: isDark,
        onToggleDark: widget.onToggleDark,
        onLoggedIn: (s) => setState(() => _session = s),
        onLogout: _logout,
        onSwitchPortal: _openPortalSwitcher,
      );
    }

    if (!isAttendeeSignedIn) {
      if (!_showEventCheckIn) {
        return AppEntryLoginView(
          onAuthenticated: (s) {
            setState(() {
              _session = s;
              _portal = s.role;
              _attendeeTab = 0;
            });
            _syncRoleCapabilities();
            if (s.role == 'attendee') {
              _loadAttendeeData();
              _wireLiveAlerts();
              _startLivePoll();
            }
          },
          onOpenOrganiserPortal: () => setState(() {
            _portal = 'organiser';
            _showNotificationsPage = false;
          }),
          onOpenAdminPortal: () => setState(() {
            _portal = 'super_admin';
            _showNotificationsPage = false;
          }),
          onOpenEventCheckIn: () => setState(() => _showEventCheckIn = true),
        );
      }
      return EventCheckInView(
        key: ValueKey(_activeSlug),
        initialSlug: _activeSlug,
        initialEmail: _session?.role == 'attendee' ? _session?.email : null,
        onAuthenticated: (s) {
          setState(() {
            _session = s;
            _showEventCheckIn = false;
            _attendeeTab = 0;
          });
          VimsSonner.success(context, 'Welcome to VConnect!');
          _syncRoleCapabilities();
          _loadAttendeeData();
          _wireLiveAlerts();
          _startLivePoll();
        },
        onSelectEventSlug: (slug) {
          setState(() {
            _activeSlug = slug;
            _showEventCheckIn = true;
          });
        },
        onSwitchPortal: _openPortalSwitcher,
      );
    }

    final pages = [
      AttendeeHomeView(
        profile: _profile,
        history: _history,
        loading: _loadingAttendee,
        scrollController: _homeScrollCtrl,
        onRefresh: _loadAttendeeData,
        onGoConnect: () {
          setState(() => _eventsSubTab = 0);
          _selectAttendeeTab(1);
        },
        onGoDiscover: () {
          setState(() => _eventsSubTab = 1);
          _selectAttendeeTab(1);
        },
        onGoScan: () => _selectAttendeeTab(2),
        onGoConnected: () => _selectAttendeeTab(3),
        onGoProfile: () => _selectAttendeeTab(4),
        onOpenNotifications: _openNotificationsPage,
      ),
      AttendeeConnectView(
        events: _history?.events ?? const [],
        connections: _history?.connections ?? const [],
        initialSubTab: _eventsSubTab,
        scrollController: _eventsScrollCtrl,
        onGoScan: () => _selectAttendeeTab(2),
        onEventRegistered: _loadAttendeeData,
      ),
      AttendeeScanView(
        onOpenEventSlug: (slug) async {
          setState(() {
            _activeSlug = slug;
            _showEventCheckIn = true;
          });
        },
      ),
      AttendeeConnectedView(
        events: _history?.events ?? const [],
        scrollController: _connectedScrollCtrl,
        onConnectionsChanged: _loadAttendeeData,
        onGoEvents: () {
          setState(() => _eventsSubTab = 0);
          _selectAttendeeTab(1);
        },
        onGoDiscover: () {
          setState(() => _eventsSubTab = 1);
          _selectAttendeeTab(1);
        },
        onGoScan: () => _selectAttendeeTab(2),
      ),
      AttendeeProfileView(
        profile: _profile,
        isDark: widget.isDark,
        themeModePref: widget.themeModePref,
        scrollController: _profileScrollCtrl,
        onToggleDark: widget.onToggleDark,
        onSetThemeMode: widget.onSetThemeMode,
        onSwitchPortal: _openPortalSwitcher,
        hasOrganiserAccount: _hasOrganiserAccount,
        onSwitchToOrganiser: () => _switchRoleMode('organiser'),
        onWantToHostEvent: () => _switchRoleMode('organiser'),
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

        // Floating Back Button (hidden on Home and Profile so Settings rows stay unobstructed)
        if (_attendeeTab != 0 && _attendeeTab != 4)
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
            items: [
              const LiquidNavItem(label: 'Home', icon: Icons.home_rounded),
              const LiquidNavItem(label: 'Events', icon: Icons.groups_rounded),
              const LiquidNavItem(
                label: 'Scan QR',
                icon: Icons.qr_code_2_rounded,
                isAnimatedScan: true,
              ),
              LiquidNavItem(
                label: 'Connected',
                icon: Icons.people_alt_rounded,
                badge: (_history?.connections ?? const [])
                    .where((c) => c.status == 'PENDING' && c.isIncoming)
                    .length,
              ),
              const LiquidNavItem(label: 'Profile', icon: Icons.person_rounded),
            ],
          ),
        ),
      ],
    );
  }
}
