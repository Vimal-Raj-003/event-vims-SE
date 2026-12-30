import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/liquid_nav_bar.dart';
import '../../core/vims_theme.dart';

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
  int _tab = 0; // 0: Overview, 1: Approvals, 2: Organisers, 3: Audit
  bool _busy = false;
  String? _error;

  final _emailCtrl = TextEditingController(text: 'admin@vims.events');
  final _passCtrl = TextEditingController(text: 'Admin@2026');

  Map<String, dynamic>? _overview;
  List<Map<String, dynamic>> _events = [];
  List<Map<String, dynamic>> _organisers = [];
  List<Map<String, dynamic>> _audits = [];

  @override
  void initState() {
    super.initState();
    if (widget.session?.role == 'super_admin') _loadAll();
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
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadAll() async {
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
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    if (widget.session?.role != 'super_admin') {
      return SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 40),
        child: VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Super Admin Login',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Text(_error!,
                      style: const TextStyle(color: Color(0xFFF43F5E), fontWeight: FontWeight.w700)),
                ),
              TextField(controller: _emailCtrl, decoration: const InputDecoration(labelText: 'Email')),
              const SizedBox(height: 10),
              TextField(
                controller: _passCtrl,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Password'),
              ),
              const SizedBox(height: 14),
              ElevatedButton(
                onPressed: _busy ? null : _login,
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.gold,
                  foregroundColor: VimsColors.midnight,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                child: Text(_busy ? 'Signing in…' : 'Sign In →',
                    style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
              TextButton(onPressed: widget.onSwitchPortal, child: const Text('Switch Portal →')),
            ],
          ),
        ),
      );
    }

    final stats = (_overview?['stats'] as Map?) ?? const {};

    return Stack(
      children: [
        Positioned.fill(
          child: RefreshIndicator(
            onRefresh: _loadAll,
            color: VimsColors.gold,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
              children: [
                if (_tab == 0) ...[
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(26),
                      gradient: const LinearGradient(
                        colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
                      ),
                    ),
                    child: const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('SUPER ADMIN',
                            style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 1,
                                color: VimsColors.gold)),
                        SizedBox(height: 6),
                        Text('Platform Governance',
                            style: TextStyle(
                                fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white)),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  GridView.count(
                    crossAxisCount: 2,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    mainAxisSpacing: 12,
                    crossAxisSpacing: 12,
                    childAspectRatio: 1.65,
                    children: [
                      _kpi('EVENTS', '${stats['totalEvents'] ?? 0}'),
                      _kpi('ORGANISERS', '${stats['totalOrganisers'] ?? 0}'),
                      _kpi('ATTENDEES', '${stats['totalAttendees'] ?? 0}'),
                      _kpi('CONNECTIONS', '${stats['totalConnections'] ?? 0}'),
                    ],
                  ),
                  const SizedBox(height: 14),
                  OutlinedButton(
                    onPressed: widget.onLogout,
                    child: const Text('Sign Out / Switch Portal'),
                  ),
                ],
                if (_tab == 1) ...[
                  VimsGlassCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Event Approvals (${_events.length})',
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 10),
                        ..._events.map(
                          (e) => Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(14),
                              color: Colors.white.withValues(alpha: 0.04),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(e['name'].toString(),
                                          style: const TextStyle(fontWeight: FontWeight.w800)),
                                      Text('${e['status']} · ${e['venue']}',
                                          style: const TextStyle(
                                              fontSize: 11.5, color: VimsColors.mutedDark)),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.check_circle_rounded, color: VimsColors.emerald),
                                  onPressed: () async {
                                    await VimsApiService.reviewAdminEvent(e['id'].toString(), 'approve');
                                    _loadAll();
                                  },
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                if (_tab == 2) ...[
                  VimsGlassCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Organisers (${_organisers.length})',
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 10),
                        ..._organisers.map(
                          (o) => Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(14),
                              color: Colors.white.withValues(alpha: 0.04),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(o['name'].toString(),
                                          style: const TextStyle(fontWeight: FontWeight.w800)),
                                      Text('${o['organisation']} · ${o['email']}',
                                          style: const TextStyle(
                                              fontSize: 11.5, color: VimsColors.mutedDark)),
                                    ],
                                  ),
                                ),
                                TextButton(
                                  onPressed: () async {
                                    final suspended = o['isSuspended'] == true;
                                    await VimsApiService.toggleAdminOrganiser(
                                      o['id'].toString(),
                                      suspended ? 'activate' : 'suspend',
                                    );
                                    _loadAll();
                                  },
                                  child: Text(o['isSuspended'] == true ? 'Activate' : 'Suspend'),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                if (_tab == 3) ...[
                  VimsGlassCard(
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
                              color: Colors.white.withValues(alpha: 0.04),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(a['action'].toString(),
                                    style: const TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w800,
                                        color: VimsColors.gold)),
                                Text('${a['actorEmail'] ?? ''} · ${a['entityType'] ?? ''}',
                                    style: const TextStyle(
                                        fontSize: 11, color: VimsColors.mutedDark)),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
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
              LiquidNavItem(label: 'Overview', icon: Icons.dashboard_rounded),
              LiquidNavItem(label: 'Approvals', icon: Icons.verified_rounded),
              LiquidNavItem(label: 'Organisers', icon: Icons.groups_rounded),
              LiquidNavItem(label: 'Audit', icon: Icons.receipt_long_rounded),
            ],
          ),
        ),
      ],
    );
  }

  Widget _kpi(String label, String val) {
    return VimsGlassCard(
      radius: 18,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: const TextStyle(
                  fontSize: 10, fontWeight: FontWeight.w800, color: VimsColors.gold)),
          Text(val, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)),
        ],
      ),
    );
  }
}
