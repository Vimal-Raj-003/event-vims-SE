import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/liquid_nav_bar.dart';
import '../../core/vims_theme.dart';

class OrganiserPortalView extends StatefulWidget {
  final VimsUserSession? session;
  final ValueChanged<VimsUserSession> onLoggedIn;
  final VoidCallback onLogout;
  final VoidCallback onSwitchPortal;

  const OrganiserPortalView({
    super.key,
    required this.session,
    required this.onLoggedIn,
    required this.onLogout,
    required this.onSwitchPortal,
  });

  @override
  State<OrganiserPortalView> createState() => _OrganiserPortalViewState();
}

class _OrganiserPortalViewState extends State<OrganiserPortalView> {
  int _tab = 0; // 0: Home, 1: Alerts, 2: Create, 3: Events, 4: Invites
  bool _busy = false;
  String? _error;
  Map<String, dynamic>? _overview;

  final _emailCtrl = TextEditingController(text: 'testorganiser@example.com');
  final _passCtrl = TextEditingController(text: 'Organiser@2026');

  final _evNameCtrl = TextEditingController();
  final _evVenueCtrl = TextEditingController();
  final _evDescCtrl = TextEditingController();
  String? _createdQrSlug;

  final _alertTitleCtrl = TextEditingController();
  final _alertBodyCtrl = TextEditingController();
  String? _selectedAlertEventId;

  @override
  void initState() {
    super.initState();
    if (widget.session?.role == 'organiser') _loadOverview();
  }

  Future<void> _login() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.organiserLogin(_emailCtrl.text.trim(), _passCtrl.text);
      final user = (res['user'] as Map<String, dynamic>?) ?? const {};
      final s = VimsUserSession(
        token: (res['accessToken'] ?? '').toString(),
        role: 'organiser',
        email: (user['email'] ?? _emailCtrl.text.trim()).toString(),
        name: (user['name'] ?? 'Organiser').toString(),
      );
      await VimsApiService.saveSession(s);
      widget.onLoggedIn(s);
      await _loadOverview();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadOverview() async {
    try {
      final data = await VimsApiService.getOrganiserOverview();
      if (!mounted) return;
      final events = (data['events'] as List?) ?? const [];
      setState(() {
        _overview = data;
        if (_selectedAlertEventId == null && events.isNotEmpty) {
          _selectedAlertEventId = (events.first as Map)['id']?.toString();
        }
      });
    } catch (_) {}
  }

  Future<void> _createEvent() async {
    if (_evNameCtrl.text.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      final now = DateTime.now().add(const Duration(days: 3));
      final end = now.add(const Duration(hours: 6));
      final created = await VimsApiService.createOrganiserEvent({
        'name': _evNameCtrl.text.trim(),
        'venue': _evVenueCtrl.text.trim().isEmpty ? 'Chennai Trade Centre' : _evVenueCtrl.text.trim(),
        'description': _evDescCtrl.text.trim(),
        'startAt': now.toIso8601String(),
        'endAt': end.toIso8601String(),
      });
      if (!mounted) return;
      setState(() {
        _createdQrSlug = (created['slug'] ?? '').toString();
      });
      _evNameCtrl.clear();
      _evVenueCtrl.clear();
      _evDescCtrl.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Event created! Tap Generate QR or view in Events.')),
      );
      _loadOverview();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendAlert() async {
    final eid = _selectedAlertEventId;
    if (eid == null || _alertTitleCtrl.text.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      await VimsApiService.broadcastAlert(
        eid,
        _alertTitleCtrl.text.trim(),
        _alertBodyCtrl.text.trim(),
      );
      _alertTitleCtrl.clear();
      _alertBodyCtrl.clear();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Live alert broadcast to all attendees!')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.session?.role != 'organiser') {
      return SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 20, 16, 40),
        child: VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Organiser Portal Login',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 12),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Text(_error!,
                      style: const TextStyle(color: Color(0xFFF43F5E), fontWeight: FontWeight.w700)),
                ),
              TextField(
                controller: _emailCtrl,
                decoration: const InputDecoration(labelText: 'Email'),
              ),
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
              TextButton(
                onPressed: widget.onSwitchPortal,
                child: const Text('Switch Portal →'),
              ),
            ],
          ),
        ),
      );
    }

    final stats = (_overview?['stats'] as Map?) ?? const {};
    final org = (_overview?['organiser'] as Map?) ?? const {};
    final events = ((_overview?['events'] as List?) ?? const []).whereType<Map>().toList();

    return Stack(
      children: [
        Positioned.fill(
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
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('ORGANISER STUDIO',
                          style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1,
                              color: VimsColors.gold)),
                      const SizedBox(height: 6),
                      Text((org['name'] ?? 'Organiser').toString(),
                          style: const TextStyle(
                              fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white)),
                      Text((org['organisation'] ?? '').toString(),
                          style: const TextStyle(fontSize: 12, color: Color(0xFFCBD5E1))),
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
                    _kpi('LIVE EVENTS', '${stats['liveEvents'] ?? 0}'),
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
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text('Broadcast Live Alert',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 10),
                      if (events.isNotEmpty)
                        DropdownButtonFormField<String>(
                          value: _selectedAlertEventId,
                          decoration: const InputDecoration(labelText: 'Select Event'),
                          items: events
                              .map((e) => DropdownMenuItem(
                                    value: e['id'].toString(),
                                    child: Text(e['name'].toString(), overflow: TextOverflow.ellipsis),
                                  ))
                              .toList(),
                          onChanged: (v) => setState(() => _selectedAlertEventId = v),
                        ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _alertTitleCtrl,
                        decoration: const InputDecoration(
                            labelText: 'Alert Title', hintText: 'e.g. Keynote starting in Hall A'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _alertBodyCtrl,
                        maxLines: 3,
                        decoration: const InputDecoration(labelText: 'Message'),
                      ),
                      const SizedBox(height: 12),
                      ElevatedButton(
                        onPressed: _busy ? null : _sendAlert,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.teal,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        child: const Text('Send Live Alert →',
                            style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ],
                  ),
                ),
              ],
              if (_tab == 2) ...[
                VimsGlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text('Create Event',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _evNameCtrl,
                        decoration: const InputDecoration(
                            labelText: 'Event Name', hintText: 'e.g. Chennai Founders Meet 2027'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _evVenueCtrl,
                        decoration: const InputDecoration(
                            labelText: 'Venue', hintText: 'e.g. ITC Grand Chola, Chennai'),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _evDescCtrl,
                        maxLines: 2,
                        decoration: const InputDecoration(labelText: 'Description'),
                      ),
                      const SizedBox(height: 12),
                      ElevatedButton(
                        onPressed: _busy ? null : _createEvent,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.gold,
                          foregroundColor: VimsColors.midnight,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        child: const Text('Create Event', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                      if (_createdQrSlug != null && _createdQrSlug!.isNotEmpty) ...[
                        const SizedBox(height: 16),
                        Center(
                          child: Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(18),
                            ),
                            child: QrImageView(
                              data: '${detectWebOrigin()}/e/$_createdQrSlug',
                              size: 170,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
              if (_tab == 3) ...[
                VimsGlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Your Events (${events.length})',
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 10),
                      ...events.map(
                        (e) => Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(16),
                            color: Colors.white.withValues(alpha: 0.04),
                            border: Border.all(color: VimsColors.gold.withValues(alpha: 0.18)),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(e['name'].toString(),
                                        style: const TextStyle(fontWeight: FontWeight.w800)),
                                    Text('${e['venue']} · ${e['attendeeCount']} attendees',
                                        style: const TextStyle(
                                            fontSize: 11.5, color: VimsColors.mutedDark)),
                                  ],
                                ),
                              ),
                              IconButton(
                                onPressed: () => VimsApiService.downloadEventMembersExcel(
                                    e['id'].toString(), e['slug'].toString()),
                                icon: const Icon(Icons.download_rounded, color: VimsColors.tealLight),
                                tooltip: 'Export Excel',
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (_tab == 4) ...[
                VimsGlassCard(
                  child: Column(
                    children: [
                      const Text('Event Entry QR Invitation',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: QrImageView(
                          data: '${detectWebOrigin()}/e/techsummit-2026-demo',
                          size: 190,
                        ),
                      ),
                      const SizedBox(height: 10),
                      const Text('Share this QR at the event registration desk.',
                          style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                    ],
                  ),
                ),
              ],
            ],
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
              LiquidNavItem(label: 'Alerts', icon: Icons.campaign_rounded),
              LiquidNavItem(label: 'Create', icon: Icons.add_rounded),
              LiquidNavItem(label: 'Events', icon: Icons.event_note_rounded),
              LiquidNavItem(label: 'Invites', icon: Icons.auto_awesome_rounded),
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
