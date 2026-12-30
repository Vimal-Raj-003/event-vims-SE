import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/liquid_nav_bar.dart';
import '../../core/vims_theme.dart';

/// Full-featured Super Admin Portal matching the original VIMS Admin SUPER UI:
/// Top Bar: VIMS Admin + SUPER badge | Bell (live pending count -> full-page Notifications) + VS Avatar
/// Bottom 5 Tabs: Home (Overview) | Organisers | Approvals | Events | Audit
class AdminPortalView extends StatefulWidget {
  final VimsUserSession? session;
  final ValueChanged<VimsUserSession> onLoggedIn;
  final VoidCallback onLogout;
  final VoidCallback onSwitchPortal;

  const AdminPortalView({
    super.key,
    required this.session,
    required this.onLoggedIn,
    required this.onLogout,
    required this.onSwitchPortal,
  });

  @override
  State<AdminPortalView> createState() => _AdminPortalViewState();
}

class _AdminPortalViewState extends State<AdminPortalView> {
  int _tab = 0; // 0: Home/Overview, 1: Organisers, 2: Approvals, 3: Events, 4: Audit
  bool _showNotificationsPage = false;
  bool _busy = false;
  bool _refreshing = false;
  String? _error;
  bool _obscurePass = true;
  Timer? _autoRefreshTimer;

  final _emailCtrl = TextEditingController(text: 'admin@vims.events');
  final _passCtrl = TextEditingController(text: 'Admin@2026');
  final _orgSearchCtrl = TextEditingController();
  String _orgSearch = '';
  String _eventFilter = 'ALL'; // ALL | PENDING | LIVE | REJECTED

  Map<String, dynamic>? _overview;
  List<Map<String, dynamic>> _events = [];
  List<Map<String, dynamic>> _organisers = [];
  List<Map<String, dynamic>> _audits = [];

  @override
  void initState() {
    super.initState();
    if (widget.session?.role == 'super_admin') {
      _loadAll();
      _startAutoRefresh();
    }
  }

  @override
  void dispose() {
    _autoRefreshTimer?.cancel();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _orgSearchCtrl.dispose();
    super.dispose();
  }

  void _startAutoRefresh() {
    _autoRefreshTimer?.cancel();
    _autoRefreshTimer = Timer.periodic(const Duration(seconds: 12), (_) {
      if (mounted && widget.session?.role == 'super_admin') {
        _loadAll(silent: true);
      }
    });
  }

  Future<void> _login() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.superAdminLogin(_emailCtrl.text.trim(), _passCtrl.text);
      final s = VimsUserSession(
        token: (res['accessToken'] ?? '').toString(),
        role: 'super_admin',
        email: _emailCtrl.text.trim(),
        name: 'Super Admin',
      );
      await VimsApiService.saveSession(s);
      widget.onLoggedIn(s);
      await _loadAll();
      _startAutoRefresh();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadAll({bool silent = false}) async {
    if (!silent) setState(() => _refreshing = true);
    try {
      final results = await Future.wait([
        VimsApiService.getAdminOverview(),
        VimsApiService.getAdminEvents(),
        VimsApiService.getAdminOrganisers(),
        VimsApiService.getAdminAuditLogs(),
      ]);
      if (!mounted) return;
      setState(() {
        _overview = results[0] as Map<String, dynamic>;
        _events = results[1] as List<Map<String, dynamic>>;
        _organisers = results[2] as List<Map<String, dynamic>>;
        _audits = results[3] as List<Map<String, dynamic>>;
      });
    } catch (_) {
    } finally {
      if (mounted && !silent) setState(() => _refreshing = false);
    }
  }

  Future<void> _approveAndShowQr(Map<String, dynamic> ev) async {
    try {
      await VimsApiService.reviewAdminEvent(ev['id'].toString(), 'approve');
      await _loadAll(silent: true);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Approved "${ev['name']}" — Event is LIVE!')),
      );
      _showEventQrSheet(ev);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    }
  }

  Future<void> _rejectEvent(Map<String, dynamic> ev) async {
    final reasonCtrl = TextEditingController();
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Decline Event Request'),
        content: TextField(
          controller: reasonCtrl,
          decoration: const InputDecoration(hintText: 'Reason (optional)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: ElevatedButton.styleFrom(backgroundColor: VimsColors.rose, foregroundColor: Colors.white),
            child: const Text('Reject'),
          ),
        ],
      ),
    );
    if (confirm != true) return;
    try {
      await VimsApiService.reviewAdminEvent(
        ev['id'].toString(),
        'reject',
        reason: reasonCtrl.text.trim(),
      );
      await _loadAll(silent: true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Rejected "${ev['name']}".')),
        );
      }
    } catch (_) {}
  }

  void _showEventQrSheet(Map<String, dynamic> ev) {
    final slug = (ev['slug'] ?? '').toString();
    final url = '${detectWebOrigin()}/?portal=attendee&event=$slug';
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text((ev['name'] ?? 'Event QR').toString(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                ),
                IconButton(onPressed: () => Navigator.pop(ctx), icon: const Icon(Icons.close_rounded)),
              ],
            ),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20)),
              child: QrImageView(data: url, size: 190),
            ),
            const SizedBox(height: 12),
            Text('${ev['organiserName'] ?? ''} · ${ev['venue'] ?? ''}',
                style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: url));
                  Navigator.pop(ctx);
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Live Event QR link copied!')),
                  );
                },
                icon: const Icon(Icons.copy_rounded, size: 16),
                label: const Text('Copy Event Check-In Link', style: TextStyle(fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 13),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _openAdminProfileSheet() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const CircleAvatar(
                  radius: 24,
                  backgroundColor: VimsColors.rose,
                  child: Text('VS', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                ),
                const SizedBox(width: 12),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('VIMS Super Admin', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                    Text(widget.session?.email ?? 'admin@vims.events',
                        style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: () {
                Navigator.pop(ctx);
                widget.onSwitchPortal();
              },
              icon: const Icon(Icons.swap_horiz_rounded),
              label: const Text('Switch Portal', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
            const SizedBox(height: 8),
            ElevatedButton.icon(
              onPressed: () {
                Navigator.pop(ctx);
                widget.onLogout();
              },
              icon: const Icon(Icons.logout_rounded),
              label: const Text('Sign Out', style: TextStyle(fontWeight: FontWeight.w800)),
              style: ElevatedButton.styleFrom(backgroundColor: VimsColors.rose, foregroundColor: Colors.white),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (widget.session?.role != 'super_admin') {
      return Scaffold(
        backgroundColor: Colors.transparent,
        appBar: _buildAdminHeader(isDark, signedIn: false, pendingCount: 0),
        body: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 20, 16, 40),
          child: VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Super Admin Access',
                    style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text('Platform Governance · Approvals · Organisers · Audit Log',
                    style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                const SizedBox(height: 14),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(_error!,
                        style: const TextStyle(color: Color(0xFFF43F5E), fontWeight: FontWeight.w700)),
                  ),
                TextField(controller: _emailCtrl, decoration: const InputDecoration(labelText: 'Admin Email')),
                const SizedBox(height: 10),
                TextField(
                  controller: _passCtrl,
                  obscureText: _obscurePass,
                  decoration: InputDecoration(
                    labelText: 'Password',
                    suffixIcon: IconButton(
                      onPressed: () => setState(() => _obscurePass = !_obscurePass),
                      icon: Icon(_obscurePass ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 20),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: _busy ? null : _login,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.gold,
                    foregroundColor: VimsColors.midnight,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(_busy ? 'Signing in…' : 'Access Platform Console →',
                      style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
                TextButton(onPressed: widget.onSwitchPortal, child: const Text('Switch Portal →')),
              ],
            ),
          ),
        ),
      );
    }

    final stats = (_overview?['stats'] as Map?) ?? const {};
    final pendingEvents = _events.where((e) => (e['status'] ?? '') == 'PENDING_APPROVAL').toList();
    final liveCount = _events.where((e) => (e['status'] ?? '') == 'PUBLISHED').length;

    // Full-page Instagram-style Admin Notifications (with ← Back to Overview)
    if (_showNotificationsPage) {
      return PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) setState(() => _showNotificationsPage = false);
        },
        child: Scaffold(
          backgroundColor: Colors.transparent,
          appBar: PreferredSize(
            preferredSize: const Size.fromHeight(56),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              decoration: BoxDecoration(
                color: isDark ? VimsColors.midnight.withValues(alpha: 0.94) : VimsColors.cream,
                border: Border(bottom: BorderSide(color: VimsColors.gold.withValues(alpha: 0.16))),
              ),
              child: SafeArea(
                bottom: false,
                child: Row(
                  children: [
                    IconButton(
                      onPressed: () => setState(() {
                        _showNotificationsPage = false;
                        _tab = 0;
                      }),
                      icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
                    ),
                    const Expanded(
                      child: Text('Admin Notifications',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    ),
                    IconButton(onPressed: _loadAll, icon: const Icon(Icons.refresh_rounded, size: 20)),
                  ],
                ),
              ),
            ),
          ),
          body: RefreshIndicator(
            onRefresh: _loadAll,
            color: VimsColors.gold,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 36),
              children: [
                if (pendingEvents.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 40),
                    child: Center(
                      child: Text('All caught up — no pending event requests right now.',
                          style: TextStyle(color: VimsColors.mutedDark)),
                    ),
                  )
                else
                  ...pendingEvents.map((e) => _buildPendingRequestCard(e, isDark)),
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: _buildAdminHeader(isDark, signedIn: true, pendingCount: pendingEvents.length),
      body: Stack(
        children: [
          Positioned.fill(
            child: RefreshIndicator(
              onRefresh: _loadAll,
              color: VimsColors.gold,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
                children: [
                  if (_tab == 0) _buildOverviewTab(stats, pendingEvents, liveCount, isDark),
                  if (_tab == 1) _buildOrganisersTab(isDark),
                  if (_tab == 2) _buildApprovalsTab(pendingEvents, isDark),
                  if (_tab == 3) _buildAllEventsTab(isDark),
                  if (_tab == 4) _buildAuditTab(isDark),
                ],
              ),
            ),
          ),
          if (_tab != 0)
            Positioned(
              left: 16,
              bottom: 98,
              child: GestureDetector(
                onTap: () => setState(() => _tab = 0),
                child: Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: isDark
                        ? const Color(0xFF14223A).withValues(alpha: 0.92)
                        : Colors.white.withValues(alpha: 0.92),
                    border: Border.all(color: VimsColors.gold.withValues(alpha: 0.28)),
                  ),
                  child: const Icon(Icons.chevron_left_rounded, size: 24),
                ),
              ),
            ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: VimsLiquidNavBar(
              activeIndex: _tab,
              onTap: (i) => setState(() => _tab = i),
              items: const [
                LiquidNavItem(label: 'Home', icon: Icons.home_rounded),
                LiquidNavItem(label: 'Organisers', icon: Icons.groups_rounded),
                LiquidNavItem(label: 'Approvals', icon: Icons.verified_rounded),
                LiquidNavItem(label: 'Events', icon: Icons.event_note_rounded),
                LiquidNavItem(label: 'Audit', icon: Icons.receipt_long_rounded),
              ],
            ),
          ),
        ],
      ),
    );
  }

  PreferredSizeWidget _buildAdminHeader(
    bool isDark, {
    required bool signedIn,
    required int pendingCount,
  }) {
    return PreferredSize(
      preferredSize: const Size.fromHeight(56),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          color: isDark ? VimsColors.midnight.withValues(alpha: 0.94) : VimsColors.cream,
          border: Border(bottom: BorderSide(color: VimsColors.gold.withValues(alpha: 0.16))),
        ),
        child: SafeArea(
          bottom: false,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              GestureDetector(
                onTap: () => signedIn ? setState(() => _tab = 0) : widget.onSwitchPortal(),
                child: Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(9),
                      child: Image.asset('assets/logo.png', width: 30, height: 30),
                    ),
                    const SizedBox(width: 8),
                    RichText(
                      text: TextSpan(
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: isDark ? VimsColors.cream : VimsColors.midnight,
                        ),
                        children: const [
                          TextSpan(text: 'VIMS '),
                          TextSpan(text: 'Admin', style: TextStyle(color: Color(0xFFF43F5E))),
                        ],
                      ),
                    ),
                    const SizedBox(width: 7),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: VimsColors.rose.withValues(alpha: 0.20),
                        border: Border.all(color: VimsColors.rose.withValues(alpha: 0.50)),
                      ),
                      child: const Text(
                        'SUPER',
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.6,
                          color: Color(0xFFFB7185),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              if (signedIn)
                Row(
                  children: [
                    IconButton(
                      onPressed: () => setState(() => _showNotificationsPage = true),
                      tooltip: 'Pending Approvals',
                      icon: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          const Icon(Icons.notifications_none_rounded, size: 22),
                          if (pendingCount > 0)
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
                                  '$pendingCount',
                                  style: const TextStyle(
                                      color: Colors.white, fontSize: 9, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    GestureDetector(
                      onTap: _openAdminProfileSheet,
                      child: const CircleAvatar(
                        radius: 16,
                        backgroundColor: VimsColors.rose,
                        child: Text('VS',
                            style: TextStyle(
                                color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                )
              else
                TextButton(
                  onPressed: widget.onSwitchPortal,
                  child: const Text('Portals', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
            ],
          ),
        ),
      ),
    );
  }

  // ── TAB 0: PLATFORM GOVERNANCE OVERVIEW (MATCHING SCREENSHOT 4!) ──
  Widget _buildOverviewTab(
    Map stats,
    List<Map<String, dynamic>> pendingEvents,
    int liveCount,
    bool isDark,
  ) {
    final activeOrgs = _organisers.where((o) => (o['status'] ?? 'ACTIVE') == 'ACTIVE').length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Hero Banner
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(999),
                      color: VimsColors.emerald.withValues(alpha: 0.14),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.circle, size: 7, color: VimsColors.emerald),
                        SizedBox(width: 5),
                        Text('SUPER ADMIN CONSOLE',
                            style: TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.7,
                                color: VimsColors.sand)),
                      ],
                    ),
                  ),
                  OutlinedButton(
                    onPressed: _loadAll,
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                      minimumSize: Size.zero,
                    ),
                    child: Text(_refreshing ? '…' : 'Refresh',
                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              const Text('Platform Governance',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              const Text('Accept event requests to create events & share live QR instantly.',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 4 Governance KPIs (Exact match to Screenshot 4!)
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.65,
          children: [
            _kpi('PENDING', '${pendingEvents.length}', VimsColors.amber,
                subtitle: 'Awaiting approval', onTap: () => setState(() => _tab = 2)),
            _kpi('LIVE EVENTS', '$liveCount', VimsColors.tealLight,
                subtitle: 'of ${stats['totalEvents'] ?? _events.length} total',
                onTap: () => setState(() => _tab = 3)),
            _kpi('ORGANISERS', '${stats['totalOrganisers'] ?? _organisers.length}', Colors.white,
                subtitle: '$activeOrgs active', onTap: () => setState(() => _tab = 1)),
            _kpi('ATTENDEES', '${stats['totalAttendees'] ?? 0}', Colors.white,
                subtitle: '${stats['totalConnections'] ?? 0} links'),
          ],
        ),
        const SizedBox(height: 12),

        // Quick Action Buttons Row
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                onPressed: () => setState(() => _tab = 2),
                icon: const Icon(Icons.verified_rounded, size: 16),
                label: Text('Approvals (${pendingEvents.length})',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => setState(() => _tab = 1),
                icon: const Icon(Icons.groups_rounded, size: 16),
                label: const Text('Organisers', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),

        // Live Event Requests Section
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Event Requests', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                Text('Accept to create event & generate QR',
                    style: TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
              ],
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(999),
                color: VimsColors.amber.withValues(alpha: 0.16),
              ),
              child: Text('${pendingEvents.length} Pending',
                  style: const TextStyle(
                      fontSize: 10.5, fontWeight: FontWeight.w800, color: VimsColors.amber)),
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (pendingEvents.isEmpty)
          const VimsGlassCard(
            child: Center(
              child: Text('No pending requests right now',
                  style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark)),
            ),
          )
        else
          ...pendingEvents.take(3).map((e) => _buildPendingRequestCard(e, isDark)),

        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text('Platform Events', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
            TextButton(
              onPressed: () => setState(() => _tab = 3),
              child: const Text('View All →', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
            ),
          ],
        ),
        ..._events.take(4).map((e) => _buildPlatformEventRow(e, isDark)),
      ],
    );
  }

  Widget _buildPendingRequestCard(Map<String, dynamic> e, bool isDark) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(18),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
        border: Border.all(color: VimsColors.amber.withValues(alpha: 0.40)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(999),
                  color: VimsColors.amber.withValues(alpha: 0.18),
                ),
                child: const Text('Pending Approval',
                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: VimsColors.amber)),
              ),
              const SizedBox(width: 8),
              Text('${e['attendeeCount'] ?? 0} attendees',
                  style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
            ],
          ),
          const SizedBox(height: 8),
          Text((e['name'] ?? '').toString(),
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          Text('${e['organiserName'] ?? ''} · ${e['organisation'] ?? ''}',
              style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          Text((e['venue'] ?? '').toString(),
              style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: ElevatedButton(
                  onPressed: () => _approveAndShowQr(e),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: const Text('Accept & Generate QR',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton(
                  onPressed: () => _rejectEvent(e),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFF43F5E),
                    side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.45)),
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: const Text('Reject', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPlatformEventRow(Map<String, dynamic> e, bool isDark) {
    final status = (e['status'] ?? '').toString();
    final isLive = status == 'PUBLISHED';
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
        border: Border.all(color: VimsColors.gold.withValues(alpha: 0.16)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text((e['name'] ?? '').toString(),
                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                Text('${e['organiserName'] ?? ''} · ${e['venue'] ?? ''}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                const SizedBox(height: 3),
                Text('$status · ${e['attendeeCount'] ?? 0} attendees',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      color: isLive ? VimsColors.emerald : VimsColors.amber,
                    )),
              ],
            ),
          ),
          if (isLive)
            IconButton(
              onPressed: () => _showEventQrSheet(e),
              icon: const Icon(Icons.qr_code_2_rounded, color: VimsColors.gold),
              tooltip: 'Show Event QR',
            )
          else if (status == 'PENDING_APPROVAL')
            ElevatedButton(
              onPressed: () => _approveAndShowQr(e),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.teal,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                minimumSize: Size.zero,
              ),
              child: const Text('Accept', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
            ),
        ],
      ),
    );
  }

  // ── TAB 1: ORGANISERS DIRECTORY ──
  Widget _buildOrganisersTab(bool isDark) {
    final q = _orgSearch.trim().toLowerCase();
    final list = _organisers.where((o) {
      if (q.isEmpty) return true;
      return (o['name'] ?? '').toString().toLowerCase().contains(q) ||
          (o['organisation'] ?? '').toString().toLowerCase().contains(q) ||
          (o['email'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Organisers (${list.length})',
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          TextField(
            controller: _orgSearchCtrl,
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search_rounded, size: 20),
              hintText: 'Search organiser name, org, or email…',
            ),
            onChanged: (v) => setState(() => _orgSearch = v),
          ),
          const SizedBox(height: 12),
          ...list.map((o) {
            final suspended = (o['status'] ?? 'ACTIVE').toString().toUpperCase() == 'SUSPENDED';
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(14),
                color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                border: Border.all(color: VimsColors.gold.withValues(alpha: 0.16)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text((o['name'] ?? '').toString(),
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                        Text('${o['organisation'] ?? ''} · ${o['eventCount'] ?? 0} events',
                            style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                        Text((o['email'] ?? '').toString(),
                            style: const TextStyle(fontSize: 11, color: VimsColors.tealLight)),
                      ],
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      await VimsApiService.toggleAdminOrganiser(
                        o['id'].toString(),
                        suspended ? 'ACTIVE' : 'SUSPENDED',
                      );
                      _loadAll(silent: true);
                    },
                    child: Text(
                      suspended ? 'Activate' : 'Suspend',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        color: suspended ? VimsColors.emerald : const Color(0xFFF43F5E),
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }

  // ── TAB 2: PENDING APPROVALS QUEUE ──
  Widget _buildApprovalsTab(List<Map<String, dynamic>> pendingEvents, bool isDark) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Approval Requests (${pendingEvents.length})',
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
        const SizedBox(height: 2),
        const Text('Accept requests, generate QR & share instantly',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
        const SizedBox(height: 12),
        if (pendingEvents.isEmpty)
          const VimsGlassCard(
            child: Center(
              child: Text('No pending event requests right now.',
                  style: TextStyle(color: VimsColors.mutedDark)),
            ),
          )
        else
          ...pendingEvents.map((e) => _buildPendingRequestCard(e, isDark)),
      ],
    );
  }

  // ── TAB 3: ALL PLATFORM EVENTS ──
  Widget _buildAllEventsTab(bool isDark) {
    final filtered = _events.where((e) {
      final st = (e['status'] ?? '').toString();
      if (_eventFilter == 'PENDING') return st == 'PENDING_APPROVAL';
      if (_eventFilter == 'LIVE') return st == 'PUBLISHED';
      if (_eventFilter == 'REJECTED') return st == 'REJECTED';
      return true;
    }).toList();

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('All Platform Events (${filtered.length})',
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          Row(
            children: ['ALL', 'PENDING', 'LIVE', 'REJECTED'].map((k) {
              final active = _eventFilter == k;
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: GestureDetector(
                    onTap: () => setState(() => _eventFilter = k),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(10),
                        color: active ? VimsColors.navy : Colors.transparent,
                        border: Border.all(
                          color: active ? VimsColors.navy : VimsColors.gold.withValues(alpha: 0.25),
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        k == 'ALL' ? 'All' : k == 'PENDING' ? 'Pending' : k == 'LIVE' ? 'Live' : 'Rejected',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                          color: active ? Colors.white : VimsColors.mutedDark,
                        ),
                      ),
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          ...filtered.map((e) => _buildPlatformEventRow(e, isDark)),
        ],
      ),
    );
  }

  // ── TAB 4: AUDIT TRAIL ──
  Widget _buildAuditTab(bool isDark) {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Audit Trail (${_audits.length})',
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 10),
          ..._audits.map(
            (a) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(12),
                color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text((a['action'] ?? '').toString(),
                      style: const TextStyle(
                          fontSize: 12.5, fontWeight: FontWeight.w800, color: VimsColors.gold)),
                  Text('${a['actorRole'] ?? ''} · ${a['entityType'] ?? ''} (${a['entityId'] ?? ''})',
                      style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _kpi(String label, String val, Color color, {String subtitle = '', VoidCallback? onTap}) {
    return VimsGlassCard(
      radius: 18,
      padding: const EdgeInsets.all(13),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: const TextStyle(
                  fontSize: 9.5, fontWeight: FontWeight.w800, letterSpacing: 0.6, color: VimsColors.mutedDark)),
          Text(val, style: TextStyle(fontSize: 25, fontWeight: FontWeight.w800, color: color)),
          if (subtitle.isNotEmpty)
            Text(subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark)),
        ],
      ),
    );
  }
}
