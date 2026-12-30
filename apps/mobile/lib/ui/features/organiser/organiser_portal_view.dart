import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/liquid_nav_bar.dart';
import '../../core/vims_theme.dart';

/// Full-featured Organiser Portal backed by Rust Axum (:3002) + PostgreSQL (:5434)
/// Matches the original VIMS Organiser UI:
/// Top Bar: Logo + ORGANISER pill + Notifications Bell (full-page Instagram style) + Profile Avatar
/// Bottom 5 Tabs: Home (Live & Past Analytics) | Events (Groups -> Members + Export) | Create | Alerts (Live Events) | Invites (Templates + QR)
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
  int _tab = 0; // 0: Home, 1: Events, 2: Create, 3: Alerts, 4: Invites
  bool _showNotificationsPage = false;
  bool _busy = false;
  bool _loadingOverview = false;
  String? _error;
  Map<String, dynamic>? _overview;
  List<Map<String, dynamic>> _announcements = [];
  Timer? _autoRefreshTimer;

  // Login controllers
  final _emailCtrl = TextEditingController(text: 'testorganiser@example.com');
  final _passCtrl = TextEditingController(text: 'Organiser@2026');
  bool _obscurePass = true;

  // Events tab state (Event Groups -> Members + Export)
  String _eventFilter = 'ALL'; // ALL | LIVE | PENDING | PAST
  Map<String, dynamic>? _selectedEventGroup;
  List<Map<String, dynamic>> _groupMembers = [];
  bool _loadingMembers = false;
  final _memberSearchCtrl = TextEditingController();
  String _memberSearch = '';

  // Create Event tab state (Venue only — no map!)
  final _evNameCtrl = TextEditingController();
  final _evVenueCtrl = TextEditingController();
  final _evDescCtrl = TextEditingController();
  final _evCountCtrl = TextEditingController();
  DateTime _selectedDate = DateTime.now();
  TimeOfDay _selectedTime = const TimeOfDay(hour: 10, minute: 0);
  Map<String, dynamic>? _lastCreatedEvent;

  // Alerts tab state (Live Events)
  final _alertTitleCtrl = TextEditingController();
  final _alertBodyCtrl = TextEditingController();
  String? _selectedAlertEventId;

  // Invites tab state (Poster Templates + QR + Download/Share)
  String? _selectedInviteEventId;
  int _posterTheme = 0; // 0: Midnight Gold, 1: Royal Teal, 2: Editorial Ivory
  final GlobalKey _posterBoundaryKey = GlobalKey();
  bool _exportingPoster = false;

  @override
  void initState() {
    super.initState();
    if (widget.session?.role == 'organiser') {
      _loadAll();
      _startAutoRefresh();
    }
  }

  @override
  void dispose() {
    _autoRefreshTimer?.cancel();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _memberSearchCtrl.dispose();
    _evNameCtrl.dispose();
    _evVenueCtrl.dispose();
    _evDescCtrl.dispose();
    _evCountCtrl.dispose();
    _alertTitleCtrl.dispose();
    _alertBodyCtrl.dispose();
    super.dispose();
  }

  void _startAutoRefresh() {
    _autoRefreshTimer?.cancel();
    _autoRefreshTimer = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted && widget.session?.role == 'organiser') {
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
      await _loadAll();
      _startAutoRefresh();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadAll({bool silent = false}) async {
    if (!silent) setState(() => _loadingOverview = true);
    try {
      final results = await Future.wait([
        VimsApiService.getOrganiserOverview(),
        VimsApiService.getOrganiserAnnouncements(),
      ]);
      if (!mounted) return;
      final data = results[0] as Map<String, dynamic>;
      final alerts = results[1] as List<Map<String, dynamic>>;
      final events = ((data['events'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
      final liveEvents = events.where(_isLiveEvent).toList();

      setState(() {
        _overview = data;
        _announcements = alerts;
        if (_selectedAlertEventId == null ||
            !events.any((e) => e['id'].toString() == _selectedAlertEventId)) {
          _selectedAlertEventId = liveEvents.isNotEmpty
              ? liveEvents.first['id'].toString()
              : (events.isNotEmpty ? events.first['id'].toString() : null);
        }
        if (_selectedInviteEventId == null ||
            !events.any((e) => e['id'].toString() == _selectedInviteEventId)) {
          _selectedInviteEventId = liveEvents.isNotEmpty
              ? liveEvents.first['id'].toString()
              : (events.isNotEmpty ? events.first['id'].toString() : null);
        }
        // Sync lastCreatedEvent approval status live if waiting on Super Admin
        if (_lastCreatedEvent != null) {
          final match = events.where((e) => e['id'].toString() == _lastCreatedEvent!['id'].toString()).firstOrNull;
          if (match != null) _lastCreatedEvent = match;
        }
      });
    } catch (_) {
    } finally {
      if (mounted && !silent) setState(() => _loadingOverview = false);
    }
  }

  bool _isLiveEvent(Map e) {
    final status = (e['status'] ?? '').toString().toUpperCase();
    return status == 'PUBLISHED';
  }

  bool _isPendingEvent(Map e) {
    final status = (e['status'] ?? '').toString().toUpperCase();
    return status == 'PENDING_APPROVAL';
  }

  bool _isPastEvent(Map e) {
    final status = (e['status'] ?? '').toString().toUpperCase();
    if (status == 'COMPLETED' || status == 'ARCHIVED') return true;
    final endDt = DateTime.tryParse((e['endAt'] ?? '').toString());
    if (endDt != null && endDt.isBefore(DateTime.now()) && status == 'PUBLISHED') {
      return true;
    }
    return false;
  }

  List<Map<String, dynamic>> _buildOrganiserNotifications(List<Map<String, dynamic>> events) {
    final items = <Map<String, dynamic>>[];

    for (final e in events) {
      final name = (e['name'] ?? 'Event').toString();
      final status = (e['status'] ?? '').toString().toUpperCase();
      final attendees = (e['attendeeCount'] as num?)?.toInt() ?? 0;
      final conns = (e['connectionCount'] as num?)?.toInt() ?? 0;

      // Milestone notifications ("20+ members joined", "10+ members joined", "5+ members joined")
      if (attendees >= 20) {
        items.add({
          'type': 'milestone',
          'title': '20+ Members Joined!',
          'body': '$attendees attendees have joined $name ($conns connections made).',
          'event': e,
          'time': (e['startAt'] ?? '').toString(),
        });
      } else if (attendees >= 10) {
        items.add({
          'type': 'milestone',
          'title': '10+ Members Joined!',
          'body': '$attendees attendees are active in $name ($conns connections).',
          'event': e,
          'time': (e['startAt'] ?? '').toString(),
        });
      } else if (attendees >= 5) {
        items.add({
          'type': 'milestone',
          'title': '$attendees+ Members Joined',
          'body': '$name has $attendees registered members and $conns connections.',
          'event': e,
          'time': (e['startAt'] ?? '').toString(),
        });
      }

      // Admin approval / rejection status notifications
      if (status == 'PUBLISHED') {
        items.add({
          'type': 'approved',
          'title': 'Event Approved by Super Admin',
          'body': '$name is LIVE! Your Event QR & Invitation poster are ready to share.',
          'event': e,
          'time': (e['startAt'] ?? '').toString(),
        });
      } else if (status == 'PENDING_APPROVAL') {
        items.add({
          'type': 'pending',
          'title': 'Awaiting Super Admin Approval',
          'body': '$name has been sent to Super Admin. QR unlocks once accepted.',
          'event': e,
          'time': (e['startAt'] ?? '').toString(),
        });
      } else if (status == 'REJECTED') {
        items.add({
          'type': 'rejected',
          'title': 'Event Request Declined',
          'body': '$name was declined by Super Admin.',
          'event': e,
          'time': (e['startAt'] ?? '').toString(),
        });
      }
    }

    return items;
  }

  Future<void> _openEventGroup(Map<String, dynamic> event) async {
    setState(() {
      _selectedEventGroup = event;
      _tab = 1;
      _showNotificationsPage = false;
      _loadingMembers = true;
      _groupMembers = [];
      _memberSearch = '';
      _memberSearchCtrl.clear();
    });
    try {
      final list = await VimsApiService.getOrganiserEventMembers(event['id'].toString());
      if (mounted) setState(() => _groupMembers = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loadingMembers = false);
    }
  }

  Future<void> _createEvent() async {
    if (_evNameCtrl.text.trim().isEmpty || _evVenueCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter Event Name and Venue.')),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final start = DateTime(
        _selectedDate.year,
        _selectedDate.month,
        _selectedDate.day,
        _selectedTime.hour,
        _selectedTime.minute,
      );
      final end = start.add(const Duration(hours: 4));
      final count = int.tryParse(_evCountCtrl.text.trim());
      final created = await VimsApiService.createOrganiserEvent({
        'name': _evNameCtrl.text.trim(),
        'venue': _evVenueCtrl.text.trim(),
        'description': _evDescCtrl.text.trim(),
        'startAt': start.toIso8601String(),
        'endAt': end.toIso8601String(),
        if (count != null && count > 0) 'expectedCount': count,
      });
      if (!mounted) return;
      setState(() => _lastCreatedEvent = created);
      _evNameCtrl.clear();
      _evVenueCtrl.clear();
      _evDescCtrl.clear();
      _evCountCtrl.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Request sent to Super Admin for approval!')),
      );
      _loadAll(silent: true);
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
    if (eid == null || _alertTitleCtrl.text.trim().isEmpty || _alertBodyCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a live event and enter both Title & Message.')),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final res = await VimsApiService.broadcastAlert(
        eid,
        _alertTitleCtrl.text.trim(),
        _alertBodyCtrl.text.trim(),
      );
      _alertTitleCtrl.clear();
      _alertBodyCtrl.clear();
      if (!mounted) return;
      final count = (res['recipientCount'] as num?)?.toInt() ?? 0;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Live alert sent to $count event attendees!')),
      );
      _loadAll(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<Uint8List?> _capturePosterPng() async {
    try {
      final ctx = _posterBoundaryKey.currentContext;
      if (ctx == null) return null;
      final boundary = ctx.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return null;
      final img = await boundary.toImage(pixelRatio: 3.0);
      final data = await img.toByteData(format: ui.ImageByteFormat.png);
      return data?.buffer.asUint8List();
    } catch (_) {
      return null;
    }
  }

  Future<void> _downloadPoster(Map<String, dynamic> ev) async {
    if (_exportingPoster) return;
    setState(() => _exportingPoster = true);
    try {
      final bytes = await _capturePosterPng();
      if (bytes == null) return;
      final slug = (ev['slug'] ?? 'event').toString();
      downloadBytesInBrowser(bytes, 'vims-invite-$slug.png', 'image/png');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Invitation poster PNG downloaded!')),
        );
      }
    } finally {
      if (mounted) setState(() => _exportingPoster = false);
    }
  }

  Future<void> _sharePoster(Map<String, dynamic> ev) async {
    if (_exportingPoster) return;
    setState(() => _exportingPoster = true);
    try {
      final bytes = await _capturePosterPng();
      final slug = (ev['slug'] ?? '').toString();
      final url = '${detectWebOrigin()}/?portal=attendee&event=$slug';
      final title = (ev['name'] ?? 'VIMS Event').toString();
      final text = 'Join $title at ${ev['venue'] ?? ''}\nScan QR or open: $url';
      if (bytes != null) {
        final ok = await shareBusinessCardInBrowser(
          pngBytes: bytes,
          filename: 'vims-invite-$slug.png',
          title: title,
          text: text,
          url: url,
        );
        if (ok) return;
      }
      await Clipboard.setData(ClipboardData(text: text));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Invitation link & details copied to clipboard!')),
        );
      }
    } finally {
      if (mounted) setState(() => _exportingPoster = false);
    }
  }

  void _showQrModal(Map<String, dynamic> ev) {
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
                  child: Text(
                    (ev['name'] ?? 'Event QR').toString(),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.pop(ctx),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
              ),
              child: QrImageView(data: url, size: 190),
            ),
            const SizedBox(height: 12),
            Text(
              (ev['venue'] ?? '').toString(),
              style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: url));
                      Navigator.pop(ctx);
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Event Check-In link copied!')),
                      );
                    },
                    icon: const Icon(Icons.copy_rounded, size: 16),
                    label: const Text('Copy Link', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: () {
                      Navigator.pop(ctx);
                      setState(() {
                        _selectedInviteEventId = ev['id'].toString();
                        _tab = 4;
                      });
                    },
                    icon: const Icon(Icons.auto_awesome_rounded, size: 16),
                    label: const Text('Customise Invite',
                        style: TextStyle(fontWeight: FontWeight.w800)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  void _openOrganiserProfileSheet(Map org) {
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
                CircleAvatar(
                  radius: 24,
                  backgroundColor: VimsColors.navy,
                  child: Text(
                    _initials((org['name'] ?? 'OR').toString()),
                    style: const TextStyle(color: VimsColors.sand, fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text((org['name'] ?? 'Organiser').toString(),
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      Text((org['organisation'] ?? '').toString(),
                          style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                      Text((org['email'] ?? '').toString(),
                          style: const TextStyle(fontSize: 11.5, color: VimsColors.tealLight)),
                    ],
                  ),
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
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.rose,
                foregroundColor: Colors.white,
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((s) => s.isNotEmpty).toList();
    if (parts.isEmpty) return 'OR';
    return parts.map((p) => p[0]).take(2).join().toUpperCase();
  }

  String _formatDate(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final local = dt.toLocal();
    final h12 = local.hour % 12 == 0 ? 12 : local.hour % 12;
    final mm = local.minute.toString().padLeft(2, '0');
    final ap = local.hour >= 12 ? 'PM' : 'AM';
    return '${local.day} ${months[local.month - 1]} ${local.year} · $h12:$mm $ap';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (widget.session?.role != 'organiser') {
      return Scaffold(
        backgroundColor: Colors.transparent,
        appBar: _buildHeaderBar(isDark, signedIn: false, org: const {}, notifCount: 0),
        body: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 20, 16, 40),
          child: VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Organiser Portal Login',
                    style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                const Text('Manage live events, analytics, members, alerts & invitations',
                    style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                const SizedBox(height: 16),
                if (_error != null)
                  Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: VimsColors.rose.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(_error!,
                        style: const TextStyle(color: Color(0xFFF43F5E), fontWeight: FontWeight.w700, fontSize: 12)),
                  ),
                TextField(
                  controller: _emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Organiser Email'),
                ),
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
                  child: Text(_busy ? 'Signing in…' : 'Log In to Organiser Studio →',
                      style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
                const SizedBox(height: 6),
                TextButton(
                  onPressed: widget.onSwitchPortal,
                  child: const Text('Switch Portal (Attendee / Super Admin) →'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    final stats = (_overview?['stats'] as Map?) ?? const {};
    final org = (_overview?['organiser'] as Map?) ?? const {};
    final events = ((_overview?['events'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
    final notifications = _buildOrganiserNotifications(events);

    // Full-page Instagram-style Organiser Notifications (with ← Back to Home)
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
                border: Border(
                  bottom: BorderSide(color: VimsColors.gold.withValues(alpha: 0.16)),
                ),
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
                      child: Text('Organiser Notifications',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    ),
                    IconButton(
                      onPressed: _loadAll,
                      icon: const Icon(Icons.refresh_rounded, size: 20),
                    ),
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
                if (notifications.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 40),
                    child: Center(
                      child: Text('No event notifications yet.',
                          style: TextStyle(color: VimsColors.mutedDark)),
                    ),
                  )
                else
                  ...notifications.map((n) {
                    final type = n['type'].toString();
                    final color = type == 'milestone'
                        ? VimsColors.tealLight
                        : type == 'approved'
                            ? VimsColors.emerald
                            : type == 'rejected'
                                ? VimsColors.rose
                                : VimsColors.amber;
                    final icon = type == 'milestone'
                        ? Icons.groups_rounded
                        : type == 'approved'
                            ? Icons.verified_rounded
                            : type == 'rejected'
                                ? Icons.cancel_outlined
                                : Icons.hourglass_top_rounded;
                    return InkWell(
                      onTap: () {
                        final ev = n['event'] as Map<String, dynamic>?;
                        if (ev != null) _openEventGroup(ev);
                      },
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(13),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(16),
                          color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
                          border: Border.all(color: color.withValues(alpha: 0.35)),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              width: 40,
                              height: 40,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: color.withValues(alpha: 0.16),
                              ),
                              child: Icon(icon, color: color, size: 20),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(n['title'].toString(),
                                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                  const SizedBox(height: 3),
                                  Text(n['body'].toString(),
                                      style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                                ],
                              ),
                            ),
                            const Icon(Icons.chevron_right_rounded, size: 18, color: VimsColors.mutedDark),
                          ],
                        ),
                      ),
                    );
                  }),
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: _buildHeaderBar(
        isDark,
        signedIn: true,
        org: org,
        notifCount: notifications.length,
      ),
      body: Stack(
        children: [
          Positioned.fill(
            child: RefreshIndicator(
              onRefresh: _loadAll,
              color: VimsColors.gold,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
                children: [
                  if (_tab == 0) _buildHomeAnalyticsTab(org, stats, events, isDark),
                  if (_tab == 1) _buildEventsTab(events, isDark),
                  if (_tab == 2) _buildCreateEventTab(isDark),
                  if (_tab == 3) _buildAlertsTab(events, isDark),
                  if (_tab == 4) _buildInvitesTab(org, events, isDark),
                ],
              ),
            ),
          ),
          // Floating back button when inside Event Group Detail or non-Home tab
          if (_tab != 0 || _selectedEventGroup != null)
            Positioned(
              left: 16,
              bottom: 98,
              child: GestureDetector(
                onTap: () {
                  if (_selectedEventGroup != null) {
                    setState(() => _selectedEventGroup = null);
                  } else {
                    setState(() => _tab = 0);
                  }
                },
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
              onTap: (i) => setState(() {
                _tab = i;
                if (i != 1) _selectedEventGroup = null;
              }),
              items: const [
                LiquidNavItem(label: 'Home', icon: Icons.home_rounded),
                LiquidNavItem(label: 'Events', icon: Icons.groups_rounded),
                LiquidNavItem(label: 'Create', icon: Icons.add_rounded),
                LiquidNavItem(label: 'Alerts', icon: Icons.campaign_rounded),
                LiquidNavItem(label: 'Invites', icon: Icons.auto_awesome_rounded),
              ],
            ),
          ),
        ],
      ),
    );
  }

  PreferredSizeWidget _buildHeaderBar(
    bool isDark, {
    required bool signedIn,
    required Map org,
    required int notifCount,
  }) {
    return PreferredSize(
      preferredSize: const Size.fromHeight(56),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          color: isDark ? VimsColors.midnight.withValues(alpha: 0.92) : VimsColors.cream,
          border: Border(
            bottom: BorderSide(
              color: isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder,
            ),
          ),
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
                        children: [
                          const TextSpan(text: 'VIMS '),
                          TextSpan(
                            text: 'Events',
                            style: TextStyle(color: isDark ? VimsColors.tealLight : VimsColors.teal),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 7),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: VimsColors.gold.withValues(alpha: 0.16),
                        border: Border.all(color: VimsColors.gold.withValues(alpha: 0.40)),
                      ),
                      child: const Text(
                        'ORGANISER',
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.6,
                          color: VimsColors.gold,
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
                      tooltip: 'Notifications',
                      icon: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          const Icon(Icons.notifications_none_rounded, size: 22),
                          if (notifCount > 0)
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
                                  notifCount > 9 ? '9+' : '$notifCount',
                                  style: const TextStyle(
                                      color: Colors.white, fontSize: 9, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    GestureDetector(
                      onTap: () => _openOrganiserProfileSheet(org),
                      child: CircleAvatar(
                        radius: 16,
                        backgroundColor: VimsColors.navy,
                        child: Text(
                          _initials((org['name'] ?? 'OR').toString()),
                          style: const TextStyle(
                              color: VimsColors.sand, fontSize: 11, fontWeight: FontWeight.w800),
                        ),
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

  // ── TAB 0: HOME — LIVE & PAST EVENT ANALYTICS ──
  Widget _buildHomeAnalyticsTab(
    Map org,
    Map stats,
    List<Map<String, dynamic>> events,
    bool isDark,
  ) {
    final liveEvents = events.where((e) => _isLiveEvent(e) && !_isPastEvent(e)).toList();
    final pastEvents = events.where(_isPastEvent).toList();
    final pendingEvents = events.where(_isPendingEvent).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Hero Banner
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
            ),
            border: Border.all(color: VimsColors.gold.withValues(alpha: 0.28)),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('ORGANISER STUDIO',
                        style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.1,
                            color: VimsColors.gold)),
                    const SizedBox(height: 4),
                    Text((org['name'] ?? 'Organiser').toString(),
                        style: const TextStyle(
                            fontSize: 19, fontWeight: FontWeight.w800, color: Colors.white)),
                    Text((org['organisation'] ?? '').toString(),
                        style: const TextStyle(fontSize: 12, color: Color(0xFFCBD5E1))),
                  ],
                ),
              ),
              IconButton(
                onPressed: _loadAll,
                tooltip: 'Refresh Live Analytics',
                icon: _loadingOverview
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2, color: VimsColors.gold),
                      )
                    : const Icon(Icons.refresh_rounded, color: VimsColors.sand),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 4 Platform Analytics KPI Cards
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.7,
          children: [
            _kpi('LIVE EVENTS', '${stats['liveEvents'] ?? 0}', VimsColors.tealLight,
                subtitle: 'of ${stats['totalEvents'] ?? 0} total'),
            _kpi('MEMBERS JOINED', '${stats['totalAttendees'] ?? 0}', Colors.white,
                subtitle: 'across all events'),
            _kpi('CONNECTIONS', '${stats['totalConnections'] ?? 0}', VimsColors.emerald,
                subtitle: 'mutual matches'),
            _kpi('PENDING APPROVAL', '${pendingEvents.length}', VimsColors.amber,
                subtitle: 'awaiting admin'),
          ],
        ),
        const SizedBox(height: 16),

        // LIVE EVENT ANALYTICS SECTION (Highlighted!)
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text('Live Event Analytics',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
            TextButton(
              onPressed: () => setState(() => _tab = 1),
              child: const Text('All Events →', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
            ),
          ],
        ),
        if (liveEvents.isEmpty)
          VimsGlassCard(
            child: Column(
              children: [
                const Text('No live events right now.',
                    style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark)),
                const SizedBox(height: 8),
                ElevatedButton.icon(
                  onPressed: () => setState(() => _tab = 2),
                  icon: const Icon(Icons.add_rounded, size: 16),
                  label: const Text('Request New Event', style: TextStyle(fontWeight: FontWeight.w800)),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                  ),
                ),
              ],
            ),
          )
        else
          ...liveEvents.take(4).map((e) => _buildAnalyticsEventCard(e, isLive: true, isDark: isDark)),

        // PAST EVENTS ANALYTICS SECTION
        if (pastEvents.isNotEmpty) ...[
          const SizedBox(height: 16),
          const Text('Past Events Analytics',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          ...pastEvents.take(4).map((e) => _buildAnalyticsEventCard(e, isLive: false, isDark: isDark)),
        ],
      ],
    );
  }

  Widget _buildAnalyticsEventCard(
    Map<String, dynamic> e, {
    required bool isLive,
    required bool isDark,
  }) {
    final attendees = (e['attendeeCount'] as num?)?.toInt() ?? 0;
    final connections = (e['connectionCount'] as num?)?.toInt() ?? 0;
    final engagement = attendees > 0 ? ((connections / attendees) * 100).clamp(0, 100).round() : 0;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
        border: Border.all(
          color: isLive
              ? VimsColors.tealLight.withValues(alpha: 0.35)
              : (isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(999),
                  color: isLive
                      ? VimsColors.emerald.withValues(alpha: 0.16)
                      : VimsColors.gold.withValues(alpha: 0.16),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.circle, size: 7, color: isLive ? VimsColors.emerald : VimsColors.gold),
                    const SizedBox(width: 5),
                    Text(
                      isLive ? 'LIVE EVENT' : 'PAST EVENT',
                      style: TextStyle(
                        fontSize: 9.5,
                        fontWeight: FontWeight.w800,
                        color: isLive ? VimsColors.emerald : VimsColors.gold,
                      ),
                    ),
                  ],
                ),
              ),
              Text(
                _formatDate((e['startAt'] ?? '').toString()),
                style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text((e['name'] ?? '').toString(),
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          Text((e['venue'] ?? '').toString(),
              style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
          const SizedBox(height: 12),

          // Live Members & Connections Analytics Row
          Row(
            children: [
              Expanded(
                child: _miniMetric('Members Joined', '$attendees', VimsColors.sand),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _miniMetric('Connected', '$connections', VimsColors.tealLight),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _miniMetric('Engagement', '$engagement%', VimsColors.emerald),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(99),
            child: LinearProgressIndicator(
              value: (engagement / 100).clamp(0.05, 1.0),
              minHeight: 5,
              backgroundColor: Colors.white.withValues(alpha: 0.08),
              color: isLive ? VimsColors.tealLight : VimsColors.gold,
            ),
          ),
          const SizedBox(height: 12),

          // Quick Actions: Members, Alert (for Live), QR, Excel Export
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: () => _openEventGroup(e),
                  icon: const Icon(Icons.people_outline_rounded, size: 15),
                  label: const Text('Members', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.navy,
                    foregroundColor: VimsColors.sand,
                    padding: const EdgeInsets.symmetric(vertical: 9),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              if (isLive)
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: () => setState(() {
                      _selectedAlertEventId = e['id'].toString();
                      _tab = 3;
                    }),
                    icon: const Icon(Icons.campaign_rounded, size: 15),
                    label: const Text('Send Alert', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 9),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                )
              else
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => VimsApiService.downloadEventMembersExcel(
                        e['id'].toString(), e['slug'].toString()),
                    icon: const Icon(Icons.download_rounded, size: 15),
                    label: const Text('Export Excel', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 9),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
              const SizedBox(width: 6),
              IconButton(
                onPressed: () => _showQrModal(e),
                tooltip: 'Event QR',
                style: IconButton.styleFrom(
                  backgroundColor: VimsColors.gold.withValues(alpha: 0.14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
                icon: const Icon(Icons.qr_code_2_rounded, color: VimsColors.gold, size: 20),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _miniMetric(String label, String val, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(12),
        color: Colors.white.withValues(alpha: 0.05),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(val, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: color)),
          Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 9.5, color: VimsColors.mutedDark)),
        ],
      ),
    );
  }

  // ── TAB 1: EVENT GROUPS -> TAP TO OPEN MEMBERS + EXPORT EXCEL ──
  Widget _buildEventsTab(List<Map<String, dynamic>> events, bool isDark) {
    // Event Group Detail View (Members List + Export Excel!)
    if (_selectedEventGroup != null) {
      final ev = _selectedEventGroup!;
      final q = _memberSearch.trim().toLowerCase();
      final filtered = _groupMembers.where((m) {
        if (q.isEmpty) return true;
        return (m['fullName'] ?? '').toString().toLowerCase().contains(q) ||
            (m['company'] ?? '').toString().toLowerCase().contains(q) ||
            (m['designation'] ?? '').toString().toLowerCase().contains(q) ||
            (m['email'] ?? '').toString().toLowerCase().contains(q);
      }).toList();

      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextButton.icon(
            onPressed: () => setState(() => _selectedEventGroup = null),
            icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 15),
            label: const Text('Back to Event Groups',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(height: 4),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(22),
              gradient: const LinearGradient(
                colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
              ),
              border: Border.all(color: VimsColors.gold.withValues(alpha: 0.28)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text((ev['name'] ?? '').toString(),
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white)),
                const SizedBox(height: 3),
                Text('${ev['venue'] ?? ''} · ${_formatDate((ev['startAt'] ?? '').toString())}',
                    style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: () => VimsApiService.downloadEventMembersExcel(
                            ev['id'].toString(), ev['slug'].toString()),
                        icon: const Icon(Icons.download_rounded, size: 16),
                        label: Text('Export Excel (${_groupMembers.length})',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.teal,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: () => _showQrModal(ev),
                      icon: const Icon(Icons.qr_code_2_rounded, size: 16, color: VimsColors.gold),
                      label: const Text('QR', style: TextStyle(color: VimsColors.sand, fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Event Members (${filtered.length})',
                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                TextField(
                  controller: _memberSearchCtrl,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search_rounded, size: 20),
                    hintText: 'Search members by name, company, or email…',
                  ),
                  onChanged: (v) => setState(() => _memberSearch = v),
                ),
                const SizedBox(height: 12),
                if (_loadingMembers)
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Center(child: CircularProgressIndicator(color: VimsColors.gold)),
                  )
                else if (filtered.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 18),
                    child: Center(
                      child: Text('No members joined this event yet.',
                          style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark)),
                    ),
                  )
                else
                  ...filtered.map(
                    (m) => Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                        border: Border.all(color: VimsColors.gold.withValues(alpha: 0.16)),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 19,
                            backgroundColor: VimsColors.navy,
                            child: Text(
                              _initials((m['fullName'] ?? 'M').toString()),
                              style: const TextStyle(
                                  color: VimsColors.sand, fontSize: 11.5, fontWeight: FontWeight.w800),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text((m['fullName'] ?? '').toString(),
                                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                Text(
                                  [m['designation'], m['company']]
                                      .where((s) => s != null && s.toString().isNotEmpty)
                                      .join(' · '),
                                  style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                                ),
                                Text(
                                  [m['phone'], m['email']]
                                      .where((s) => s != null && s.toString().isNotEmpty)
                                      .join(' · '),
                                  style: const TextStyle(fontSize: 11, color: VimsColors.tealLight),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      );
    }

    // Event Groups List
    final filteredEvents = events.where((e) {
      if (_eventFilter == 'LIVE') return _isLiveEvent(e) && !_isPastEvent(e);
      if (_eventFilter == 'PENDING') return _isPendingEvent(e);
      if (_eventFilter == 'PAST') return _isPastEvent(e);
      return true;
    }).toList();

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Your Event Groups',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          const Text('Tap any event group to view joined members & export Excel',
              style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          const SizedBox(height: 12),
          Row(
            children: ['ALL', 'LIVE', 'PENDING', 'PAST'].map((k) {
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
                        k == 'ALL' ? 'All' : k == 'LIVE' ? 'Live' : k == 'PENDING' ? 'Pending' : 'Past',
                        style: TextStyle(
                          fontSize: 11,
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
          const SizedBox(height: 14),
          if (filteredEvents.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 20),
              child: Center(
                child: Text('No events in this filter.',
                    style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark)),
              ),
            )
          else
            ...filteredEvents.map((e) {
              final status = (e['status'] ?? '').toString().toUpperCase();
              final statusColor = status == 'PUBLISHED'
                  ? VimsColors.emerald
                  : status == 'PENDING_APPROVAL'
                      ? VimsColors.amber
                      : VimsColors.rose;
              return InkWell(
                onTap: () => _openEventGroup(e),
                borderRadius: BorderRadius.circular(16),
                child: Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(13),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(16),
                    color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                    border: Border.all(color: VimsColors.gold.withValues(alpha: 0.18)),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(999),
                                    color: statusColor.withValues(alpha: 0.16),
                                  ),
                                  child: Text(
                                    status == 'PUBLISHED'
                                        ? 'LIVE'
                                        : status == 'PENDING_APPROVAL'
                                            ? 'PENDING'
                                            : status,
                                    style: TextStyle(
                                        fontSize: 9.5,
                                        fontWeight: FontWeight.w800,
                                        color: statusColor),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  '${e['attendeeCount'] ?? 0} members · ${e['connectionCount'] ?? 0} connected',
                                  style: const TextStyle(fontSize: 10.5, color: VimsColors.tealLight, fontWeight: FontWeight.w700),
                                ),
                              ],
                            ),
                            const SizedBox(height: 5),
                            Text((e['name'] ?? '').toString(),
                                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                            Text((e['venue'] ?? '').toString(),
                                style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                          ],
                        ),
                      ),
                      IconButton(
                        onPressed: () => VimsApiService.downloadEventMembersExcel(
                            e['id'].toString(), e['slug'].toString()),
                        icon: const Icon(Icons.download_rounded, color: VimsColors.tealLight),
                        tooltip: 'Export Members Excel',
                      ),
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }

  // ── TAB 2: CREATE EVENT REQUEST (VENUE ONLY — NO MAP!) ──
  Widget _buildCreateEventTab(bool isDark) {
    final months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final dateStr = '${_selectedDate.day} ${months[_selectedDate.month - 1]} ${_selectedDate.year}';
    final h12 = _selectedTime.hourOfPeriod == 0 ? 12 : _selectedTime.hourOfPeriod;
    final mm = _selectedTime.minute.toString().padLeft(2, '0');
    final ap = _selectedTime.period == DayPeriod.am ? 'AM' : 'PM';
    final timeStr = '$h12:$mm $ap';

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Request New Event',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          const Text('Send request to Super Admin · QR unlocks immediately once approved',
              style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          const SizedBox(height: 14),
          TextField(
            controller: _evNameCtrl,
            decoration: const InputDecoration(labelText: 'Event Name *', hintText: 'e.g. Chennai Founders Summit 2026'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _evDescCtrl,
            maxLines: 2,
            decoration: const InputDecoration(labelText: 'Description', hintText: 'Keynote, networking, agenda…'),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    final picked = await showDatePicker(
                      context: context,
                      initialDate: _selectedDate,
                      firstDate: DateTime(2025),
                      lastDate: DateTime(2030),
                    );
                    if (picked != null) setState(() => _selectedDate = picked);
                  },
                  icon: const Icon(Icons.calendar_today_rounded, size: 15),
                  label: Text(dateStr, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    final picked = await showTimePicker(
                      context: context,
                      initialTime: _selectedTime,
                    );
                    if (picked != null) setState(() => _selectedTime = picked);
                  },
                  icon: const Icon(Icons.schedule_rounded, size: 15),
                  label: Text(timeStr, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _evVenueCtrl,
            decoration: const InputDecoration(labelText: 'Venue *', hintText: 'Chennai Trade Centre, Nandambakkam'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _evCountCtrl,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Expected Count', hintText: '150'),
          ),
          const SizedBox(height: 14),
          ElevatedButton(
            onPressed: _busy ? null : _createEvent,
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.gold,
              foregroundColor: VimsColors.midnight,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: Text(_busy ? 'Sending Request…' : 'Send Request to Super Admin →',
                style: const TextStyle(fontWeight: FontWeight.w800)),
          ),

          if (_lastCreatedEvent != null) ...[
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                color: _isLiveEvent(_lastCreatedEvent!)
                    ? VimsColors.emerald.withValues(alpha: 0.14)
                    : VimsColors.amber.withValues(alpha: 0.14),
                border: Border.all(
                  color: _isLiveEvent(_lastCreatedEvent!)
                      ? VimsColors.emerald.withValues(alpha: 0.45)
                      : VimsColors.amber.withValues(alpha: 0.45),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _isLiveEvent(_lastCreatedEvent!)
                        ? 'Approved & Live! ✓'
                        : 'Waiting for Super Admin Approval…',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: _isLiveEvent(_lastCreatedEvent!) ? VimsColors.emerald : VimsColors.amber,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text((_lastCreatedEvent!['name'] ?? '').toString(),
                      style: const TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 10),
                  if (_isLiveEvent(_lastCreatedEvent!))
                    ElevatedButton.icon(
                      onPressed: () => _showQrModal(_lastCreatedEvent!),
                      icon: const Icon(Icons.qr_code_2_rounded, size: 16),
                      label: const Text('Open Event QR & Share', style: TextStyle(fontWeight: FontWeight.w800)),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.teal,
                        foregroundColor: Colors.white,
                      ),
                    )
                  else
                    OutlinedButton.icon(
                      onPressed: _loadAll,
                      icon: const Icon(Icons.refresh_rounded, size: 15),
                      label: const Text('Check Approval Status', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  // ── TAB 3: ALERTS — CREATE ALERTS FOR LIVE EVENTS + HISTORY ──
  Widget _buildAlertsTab(List<Map<String, dynamic>> events, bool isDark) {
    final liveEvents = events.where(_isLiveEvent).toList();
    final selectable = liveEvents.isNotEmpty ? liveEvents : events;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Broadcast Live Event Alert',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 2),
              const Text('Instantly pushes to attendees in-app & on their mobile lock screen',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
              const SizedBox(height: 12),
              if (selectable.isNotEmpty)
                DropdownButtonFormField<String>(
                  value: selectable.any((e) => e['id'].toString() == _selectedAlertEventId)
                      ? _selectedAlertEventId
                      : selectable.first['id'].toString(),
                  decoration: const InputDecoration(labelText: 'Select Live Event'),
                  items: selectable
                      .map((e) => DropdownMenuItem(
                            value: e['id'].toString(),
                            child: Text(
                              '${e['name']}${_isLiveEvent(e) ? ' · LIVE' : ''}',
                              overflow: TextOverflow.ellipsis,
                            ),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _selectedAlertEventId = v),
                ),
              const SizedBox(height: 10),
              TextField(
                controller: _alertTitleCtrl,
                decoration: const InputDecoration(
                    labelText: 'Alert Title', hintText: 'e.g. Keynote Starting in Hall A!'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _alertBodyCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                    labelText: 'Message', hintText: 'Networking lunch opens in 10 minutes at Lounge B.'),
              ),
              const SizedBox(height: 14),
              ElevatedButton.icon(
                onPressed: _busy ? null : _sendAlert,
                icon: const Icon(Icons.send_rounded, size: 17),
                label: Text(_busy ? 'Sending…' : 'Send Live Alert Now',
                    style: const TextStyle(fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Recent Broadcasts (${_announcements.length})',
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              if (_announcements.isEmpty)
                const Text('No alerts broadcast yet.',
                    style: TextStyle(fontSize: 12, color: VimsColors.mutedDark))
              else
                ..._announcements.take(10).map(
                      (a) => Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                          border: Border.all(color: VimsColors.teal.withValues(alpha: 0.25)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text((a['title'] ?? '').toString(),
                                      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                ),
                                Text('${a['recipientCount'] ?? 0} sent',
                                    style: const TextStyle(
                                        fontSize: 10.5, fontWeight: FontWeight.w700, color: VimsColors.tealLight)),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text((a['body'] ?? '').toString(),
                                style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                            const SizedBox(height: 4),
                            Text((a['eventName'] ?? '').toString(),
                                style: const TextStyle(fontSize: 10.5, color: VimsColors.gold, fontWeight: FontWeight.w700)),
                          ],
                        ),
                      ),
                    ),
            ],
          ),
        ),
      ],
    );
  }

  // ── TAB 4: INVITATION TEMPLATES + EVENT QR + DOWNLOAD & SHARE ──
  Widget _buildInvitesTab(Map org, List<Map<String, dynamic>> events, bool isDark) {
    final liveEvents = events.where(_isLiveEvent).toList();
    final selectable = liveEvents.isNotEmpty ? liveEvents : events;
    final activeEv = selectable.where((e) => e['id'].toString() == _selectedInviteEventId).firstOrNull ??
        (selectable.isNotEmpty ? selectable.first : null);

    if (activeEv == null) {
      return const VimsGlassCard(
        child: Center(
          child: Text('Create and approve an event first to generate its Invitation Poster.',
              style: TextStyle(color: VimsColors.mutedDark)),
        ),
      );
    }

    final slug = (activeEv['slug'] ?? 'techsummit-2026-demo').toString();
    final qrUrl = '${detectWebOrigin()}/?portal=attendee&event=$slug';
    final isIvory = _posterTheme == 2;
    final posterGradient = _posterTheme == 0
        ? const [Color(0xFF0A1628), Color(0xFF132A4F), Color(0xFF07101E)]
        : _posterTheme == 1
            ? const [Color(0xFF06252B), Color(0xFF0D4C52), Color(0xFF091B29)]
            : const [Color(0xFFFDFBF6), Color(0xFFF3EDE0), Color(0xFFE7DEC9)];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Invitation Template Studio',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: activeEv['id'].toString(),
                decoration: const InputDecoration(labelText: 'Select Event'),
                items: selectable
                    .map((e) => DropdownMenuItem(
                          value: e['id'].toString(),
                          child: Text(e['name'].toString(), overflow: TextOverflow.ellipsis),
                        ))
                    .toList(),
                onChanged: (v) => setState(() => _selectedInviteEventId = v),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  _themePill(0, 'Midnight Gold'),
                  const SizedBox(width: 6),
                  _themePill(1, 'Royal Teal'),
                  const SizedBox(width: 6),
                  _themePill(2, 'Ivory'),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // Rendered Invitation Poster with Event QR
        RepaintBoundary(
          key: _posterBoundaryKey,
          child: Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(26),
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: posterGradient,
              ),
              border: Border.all(
                color: isIvory ? const Color(0xFFC8B898) : VimsColors.gold.withValues(alpha: 0.45),
                width: 1.4,
              ),
            ),
            child: Column(
              children: [
                Text(
                  'YOU ARE INVITED',
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 2.2,
                    color: isIvory ? VimsColors.bronze : VimsColors.gold,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  (activeEv['name'] ?? '').toString(),
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    color: isIvory ? VimsColors.midnight : Colors.white,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  '${activeEv['venue'] ?? ''} · ${_formatDate((activeEv['startAt'] ?? '').toString())}',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 12,
                    color: isIvory ? VimsColors.navy.withValues(alpha: 0.78) : const Color(0xFFCBD5E1),
                  ),
                ),
                const SizedBox(height: 18),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(20),
                    boxShadow: [
                      BoxShadow(color: Colors.black.withValues(alpha: 0.22), blurRadius: 18),
                    ],
                  ),
                  child: QrImageView(data: qrUrl, size: 170),
                ),
                const SizedBox(height: 14),
                Text(
                  'Scan QR to Check-In & Network',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: isIvory ? VimsColors.teal : VimsColors.tealLight,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Hosted by ${org['organisation'] ?? org['name'] ?? 'VIMS Events'}',
                  style: TextStyle(
                    fontSize: 11,
                    color: isIvory ? VimsColors.mutedLight : Colors.white70,
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: _exportingPoster ? null : () => _downloadPoster(activeEv),
                icon: const Icon(Icons.download_rounded, size: 17),
                label: Text(_exportingPoster ? 'Saving…' : 'Download PNG',
                    style: const TextStyle(fontWeight: FontWeight.w800)),
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton.icon(
                onPressed: _exportingPoster ? null : () => _sharePoster(activeEv),
                icon: const Icon(Icons.ios_share_rounded, size: 17),
                label: const Text('Share Invite', style: TextStyle(fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _themePill(int idx, String label) {
    final active = _posterTheme == idx;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _posterTheme = idx),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            color: active ? VimsColors.navy : Colors.transparent,
            border: Border.all(
              color: active ? VimsColors.gold : VimsColors.gold.withValues(alpha: 0.25),
            ),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: active ? VimsColors.sand : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }

  Widget _kpi(String label, String val, Color color, {String subtitle = ''}) {
    return VimsGlassCard(
      radius: 18,
      padding: const EdgeInsets.all(13),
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
