import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../../data/services/vims_excel_export.dart';
import '../../core/flip_business_card.dart';
import '../../core/liquid_nav_bar.dart';
import '../../core/vims_glass_auth.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_skeletons.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';

/// Full-featured Organiser Portal backed by Rust Axum (:3002) + PostgreSQL (:5434)
/// Matches the original VIMS Organiser UI:
/// Top Bar: Logo + ORGANISER pill + Notifications Bell (full-page Instagram style) + Profile Avatar
/// Bottom 5 Tabs: Home (Live & Past Analytics) | Events (Groups -> Members + Export) | Create | Alerts (Live Events) | Invites (Templates + QR)
class OrganiserPortalView extends StatefulWidget {
  final VimsUserSession? session;
  final bool isDark;
  final ValueChanged<bool>? onToggleDark;
  final ValueChanged<VimsUserSession> onLoggedIn;
  final VoidCallback onLogout;
  final VoidCallback onSwitchPortal;
  final bool hasAttendeeAccount;
  final VoidCallback? onSwitchToAttendee;
  final ValueChanged<String>? onSelectPortal;

  const OrganiserPortalView({
    super.key,
    required this.session,
    this.isDark = true,
    this.onToggleDark,
    required this.onLoggedIn,
    required this.onLogout,
    required this.onSwitchPortal,
    this.hasAttendeeAccount = false,
    this.onSwitchToAttendee,
    this.onSelectPortal,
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
  Map<String, dynamic>? _analytics;
  List<Map<String, dynamic>> _announcements = [];
  Timer? _autoRefreshTimer;
  final _mainScrollCtrl = ScrollController();

  // Login controllers
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscurePass = true;

  // Events tab state (Event Groups -> Members + Export)
  String _eventFilter = 'ALL'; // ALL | LIVE | PENDING | PAST
  Map<String, dynamic>? _selectedEventGroup;
  List<Map<String, dynamic>> _groupMembers = [];
  bool _loadingMembers = false;
  final _memberSearchCtrl = TextEditingController();
  String _memberSearch = '';
  String _memberDomainFilter = 'ALL';
  String _memberDeptFilter = 'ALL';

  // Create Event tab state (Venue only — no map!)
  final _evNameCtrl = TextEditingController();
  final _evVenueCtrl = TextEditingController();
  final _evDescCtrl = TextEditingController();
  final _evCountCtrl = TextEditingController();
  final _evRegUrlCtrl = TextEditingController();
  final Set<String> _checkInBusyIds = <String>{};
  DateTime _selectedDate = DateTime.now();
  TimeOfDay _selectedTime = const TimeOfDay(hour: 10, minute: 0);
  Map<String, dynamic>? _lastCreatedEvent;

  // Alerts tab state (Live Events)
  final _alertTitleCtrl = TextEditingController();
  final _alertBodyCtrl = TextEditingController();
  String? _selectedAlertEventId;

  // Invites tab state (Formal Invitation Card Studio — no QR on invitation)
  String? _selectedInviteEventId;
  int _posterTheme = 0; // 0: Midnight Gold, 1: Royal Emerald, 2: Ivory Classic, 3: Burgundy Luxe
  final _inviteNoteCtrl = TextEditingController();
  final _inviteHighlightCtrl = TextEditingController(text: 'Keynote · Curated Networking · Business Formal');
  final GlobalKey _posterBoundaryKey = GlobalKey();
  bool _exportingPoster = false;
  bool _uploadingExcel = false;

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
    _mainScrollCtrl.dispose();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _memberSearchCtrl.dispose();
    _evNameCtrl.dispose();
    _evVenueCtrl.dispose();
    _evDescCtrl.dispose();
    _evCountCtrl.dispose();
    _evRegUrlCtrl.dispose();
    _alertTitleCtrl.dispose();
    _alertBodyCtrl.dispose();
    _inviteNoteCtrl.dispose();
    _inviteHighlightCtrl.dispose();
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
      if (!mounted) return;
      await showVimsSuccessTick(context, label: 'Signed In');
      if (!mounted) return;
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
        VimsApiService.getOrganiserAnalytics().catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      final data = results[0] as Map<String, dynamic>;
      final alerts = results[1] as List<Map<String, dynamic>>;
      final analytics = results[2] as Map<String, dynamic>;
      final events = ((data['events'] as List?) ?? const []).whereType<Map<String, dynamic>>().toList();
      final liveEvents = events.where(_isLiveEvent).toList();

      setState(() {
        _overview = data;
        _announcements = alerts;
        if (analytics.isNotEmpty) _analytics = analytics;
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

  Future<void> _openOrganiserRegistration() async {
    final result = await pushVimsPage<dynamic>(
      context,
      const OrganiserRegistrationPage(),
    );
    if (!mounted || result == null) return;
    if (result is VimsUserSession) {
      await VimsApiService.saveSession(result);
      widget.onLoggedIn(result);
      await _loadAll();
      _startAutoRefresh();
      return;
    }
    if (result is String && result.trim().isNotEmpty) {
      setState(() {
        _emailCtrl.text = result.trim();
        _passCtrl.clear();
        _error = null;
      });
    }
  }

  Future<void> _openEditEvent(Map<String, dynamic> event) async {
    final updated = await pushVimsPage<Map<String, dynamic>>(
      context,
      EditEventPage(initialEvent: event),
    );
    if (!mounted || updated == null) return;
    setState(() {
      if (_selectedEventGroup != null &&
          _selectedEventGroup!['id'].toString() == updated['id'].toString()) {
        _selectedEventGroup = {
          ..._selectedEventGroup!,
          ...updated,
        };
      }
    });
    await _loadAll(silent: true);
  }

  Future<void> _openEventGroup(Map<String, dynamic> event) async {
    setState(() {
      _selectedEventGroup = event;
      _tab = 1;
      _showNotificationsPage = false;
      _loadingMembers = true;
      _groupMembers = [];
      _memberSearch = '';
      _memberDomainFilter = 'ALL';
      _memberDeptFilter = 'ALL';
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
      VimsSonner.show(context, 'Please enter Event Name and Venue.');
      return;
    }
    final regUrl = _evRegUrlCtrl.text.trim();
    if (regUrl.isNotEmpty && !regUrl.startsWith('http://') && !regUrl.startsWith('https://')) {
      VimsSonner.show(context, 'External registration URL must start with http:// or https://');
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
        if (regUrl.isNotEmpty) 'registrationUrl': regUrl,
      });
      if (!mounted) return;
      setState(() => _lastCreatedEvent = created);
      _evNameCtrl.clear();
      _evVenueCtrl.clear();
      _evDescCtrl.clear();
      _evCountCtrl.clear();
      _evRegUrlCtrl.clear();
      VimsSonner.show(context, 'Request sent to Super Admin for approval!');
      _loadAll(silent: true);
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleMemberCheckIn(Map<String, dynamic> ev, Map<String, dynamic> member) async {
    final attId = (member['id'] ?? '').toString();
    final evId = (ev['id'] ?? '').toString();
    if (attId.isEmpty || evId.isEmpty || _checkInBusyIds.contains(attId)) return;
    final nextCheckedIn = member['profileCompleted'] != true;
    setState(() => _checkInBusyIds.add(attId));
    try {
      await VimsApiService.toggleOrganiserMemberCheckIn(evId, attId, nextCheckedIn);
      if (!mounted) return;
      setState(() {
        _groupMembers = _groupMembers
            .map((m) => m['id'].toString() == attId ? {...m, 'profileCompleted': nextCheckedIn} : m)
            .toList();
      });
      _loadAll(silent: true);
      VimsSonner.show(context, nextCheckedIn
                  ? '${member['fullName'] ?? 'Attendee'} checked in!'
                  : 'Check-in undone for ${member['fullName'] ?? 'Attendee'}.');
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _checkInBusyIds.remove(attId));
    }
  }

  Future<void> _openEditOrganiserProfile(Map org) async {
    final nameCtrl = TextEditingController(text: (org['name'] ?? '').toString());
    final orgCtrl = TextEditingController(text: (org['organisation'] ?? '').toString());
    final mobCtrl = TextEditingController(text: (org['mobile'] ?? '').toString());
    bool saving = false;
    String? formErr;

    final saved = await pushVimsPage<bool>(
      context,
      VimsFullPageScaffold(
        title: 'Edit Organiser Profile',
        subtitle: (org['email'] ?? '').toString(),
        body: StatefulBuilder(
          builder: (pageCtx, setPageState) => ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
            children: [
              VimsGlassCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (formErr != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Text(formErr!,
                            style: const TextStyle(color: Color(0xFFF43F5E), fontWeight: FontWeight.w700)),
                      ),
                    TextField(
                      controller: nameCtrl,
                      decoration: const InputDecoration(labelText: 'Full Name *'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: orgCtrl,
                      decoration: const InputDecoration(labelText: 'Organisation *'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: mobCtrl,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(labelText: 'Mobile Number'),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: saving
                          ? null
                          : () async {
                              if (nameCtrl.text.trim().length < 2 || orgCtrl.text.trim().length < 2) {
                                setPageState(() => formErr = 'Name and Organisation are required.');
                                return;
                              }
                              setPageState(() {
                                saving = true;
                                formErr = null;
                              });
                              try {
                                await VimsApiService.updateOrganiserProfile(
                                  name: nameCtrl.text,
                                  organisation: orgCtrl.text,
                                  mobile: mobCtrl.text,
                                );
                                if (pageCtx.mounted) Navigator.of(pageCtx).pop(true);
                              } catch (e) {
                                setPageState(() {
                                  saving = false;
                                  formErr = e.toString().replaceFirst('Exception: ', '');
                                });
                              }
                            },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.gold,
                        foregroundColor: VimsColors.midnight,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(saving ? 'Saving…' : 'Save Profile Changes',
                          style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
    nameCtrl.dispose();
    orgCtrl.dispose();
    mobCtrl.dispose();
    if (saved == true && mounted) {
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, 'Organiser profile updated!');
      }
    }
  }

  Future<void> _sendAlert() async {
    final eid = _selectedAlertEventId;
    if (eid == null || _alertTitleCtrl.text.trim().isEmpty || _alertBodyCtrl.text.trim().isEmpty) {
      VimsSonner.show(context, 'Select a live event and enter both Title & Message.');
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
      VimsSonner.show(context, 'Live alert sent to $count event attendees!');
      _loadAll(silent: true);
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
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
        VimsSonner.show(context, 'Invitation poster PNG downloaded!');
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
      final title = _toTitleCase((ev['name'] ?? 'VIMS Event').toString());
      final venue = _toTitleCase((ev['venue'] ?? '').toString());
      final when = _formatInviteDateLine((ev['startAt'] ?? '').toString());
      final text = 'You are cordially invited to $title\n$when${venue.isNotEmpty ? ' · $venue' : ''}\nRSVP / Event Details: $url';
      if (bytes != null) {
        final ok = await shareBusinessCardInBrowser(
          pngBytes: bytes,
          filename: 'vims-invitation-$slug.png',
          title: title,
          text: text,
          url: url,
        );
        if (ok) return;
      }
      await Clipboard.setData(ClipboardData(text: text));
      if (mounted) {
        VimsSonner.show(context, 'Invitation link & details copied to clipboard!');
      }
    } finally {
      if (mounted) setState(() => _exportingPoster = false);
    }
  }

  Future<void> _uploadMembersExcel(Map<String, dynamic> ev) async {
    if (_uploadingExcel) return;
    final picked = await pickSpreadsheetFile();
    if (picked == null) return;
    setState(() => _uploadingExcel = true);
    try {
      final evId = ev['id'].toString();
      final res = await VimsApiService.uploadEventMembersExcel(evId, picked.bytes, picked.name);
      final added = res['added'] ?? 0;
      final skipped = res['skipped'] ?? 0;
      final total = res['total'] ?? 0;
      if (_selectedEventGroup != null && _selectedEventGroup!['id'].toString() == evId) {
        final list = await VimsApiService.getOrganiserEventMembers(evId);
        if (mounted) setState(() => _groupMembers = list);
      }
      await _loadAll(silent: true);
      if (!mounted) return;
      VimsSonner.show(context, 'Uploaded $added pre-registered member(s)${skipped > 0 ? ' · $skipped already existed' : ''} (Total: $total)');
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _uploadingExcel = false);
    }
  }

  void _showQrModal(Map<String, dynamic> ev) {
    final slug = (ev['slug'] ?? '').toString();
    final url = '${detectWebOrigin()}/?portal=attendee&event=$slug';
    final org = (_overview?['organiser'] as Map?) ?? const {};
    pushVimsPage(
      context,
      VimsEventQrPage(
        eventName: (ev['name'] ?? 'Event QR').toString(),
        venue: (ev['venue'] ?? '').toString(),
        organiserName: (org['organisation'] ?? org['name'] ?? '').toString(),
        qrUrl: url,
        onCustomiseInvite: () {
          setState(() {
            _selectedInviteEventId = ev['id'].toString();
            _tab = 4;
          });
        },
      ),
    );
  }

  void _openOrganiserProfileSheet(Map org) {
    pushVimsPage(
      context,
      OrganiserProfileCardPage(
        org: Map<String, dynamic>.from(org),
        fallbackEmail: widget.session?.email ?? '',
        onEditProfile: () => _openEditOrganiserProfile(org),
        hasAttendeeAccount: widget.hasAttendeeAccount,
        onSwitchToAttendee: widget.onSwitchToAttendee,
        onToggleDark: widget.onToggleDark,
        onSelectPortal: (next) {
          if (widget.onSelectPortal != null) {
            widget.onSelectPortal!(next);
          } else {
            widget.onSwitchPortal();
          }
        },
        onLogout: widget.onLogout,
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
        body: VimsGlassAuthShell(
          topOrbColor: VimsColors.gold,
          bottomOrbColor: VimsColors.tealLight,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 18, 16, 40),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                VimsPopIn(
                  delayMs: 0,
                  child: VimsCurvyGlassBanner(
                    accentColor: VimsColors.gold,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: VimsColors.gold.withValues(alpha: 0.16),
                            border: Border.all(color: VimsColors.gold.withValues(alpha: 0.36)),
                          ),
                          child: const Text(
                            'ORGANISER STUDIO',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1.2,
                              color: VimsColors.gold,
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        const Text(
                          'Organiser Portal Login',
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.3,
                            color: Colors.white,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                VimsPopIn(
                  delayMs: 50,
                  child: VimsCurvyGlassCard(
                    radius: 30,
                    borderTint: VimsColors.gold,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_error != null)
                          Container(
                            margin: const EdgeInsets.only(bottom: 14),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: VimsColors.rose.withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(color: VimsColors.rose.withValues(alpha: 0.35)),
                            ),
                            child: Text(
                              _error!,
                              style: const TextStyle(
                                color: Color(0xFFF43F5E),
                                fontWeight: FontWeight.w700,
                                fontSize: 12,
                              ),
                            ),
                          ),
                        TextField(
                          controller: _emailCtrl,
                          keyboardType: TextInputType.emailAddress,
                          decoration: const InputDecoration(
                            labelText: 'Organiser Email',
                            prefixIcon: Icon(Icons.mail_outline_rounded, size: 19),
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _passCtrl,
                          obscureText: _obscurePass,
                          onSubmitted: (_) => _busy ? null : _login(),
                          decoration: InputDecoration(
                            labelText: 'Password',
                            prefixIcon: const Icon(Icons.lock_outline_rounded, size: 19),
                            suffixIcon: IconButton(
                              onPressed: () => setState(() => _obscurePass = !_obscurePass),
                              icon: Icon(
                                _obscurePass ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                                size: 20,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                        VimsCurvyGlassButton.gold(
                          label: _busy ? 'Signing in…' : 'Log In to Organiser Studio →',
                          onPressed: _busy ? null : _login,
                        ),
                        const SizedBox(height: 12),
                        OutlinedButton.icon(
                          onPressed: _busy ? null : _openOrganiserRegistration,
                          icon: const Icon(Icons.person_add_alt_1_rounded, size: 18),
                          label: const Text(
                            'Register as Organiser / Sign Up',
                            style: TextStyle(fontWeight: FontWeight.w800),
                          ),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.42)),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                          ),
                        ),
                        const SizedBox(height: 8),
                        TextButton(
                          onPressed: () {
                            if (widget.onSelectPortal != null) {
                              widget.onSelectPortal!('attendee');
                            } else {
                              widget.onSwitchPortal();
                            }
                          },
                          child: const Text(
                            '← Back to Attendee Login',
                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                          ),
                        ),
                      ],
                    ),
                  ),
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
                controller: _mainScrollCtrl,
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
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
              onTap: (i) {
                setState(() {
                  _tab = i;
                  if (i != 1) _selectedEventGroup = null;
                });
                if (_mainScrollCtrl.hasClients && _mainScrollCtrl.offset > 0) {
                  _mainScrollCtrl.animateTo(
                    0,
                    duration: const Duration(milliseconds: 300),
                    curve: Curves.easeOutCubic,
                  );
                }
              },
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
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: GestureDetector(
                    onTap: () => signedIn
                        ? setState(() => _tab = 0)
                        : widget.onSelectPortal?.call('attendee'),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const VimsLogoBadge(size: 30),
                        const SizedBox(width: 8),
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
                ),
              ),
              const SizedBox(width: 6),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (widget.onToggleDark != null)
                    VimsThemeToggleButton(
                      isDark: isDark,
                      onToggleDark: widget.onToggleDark!,
                    ),
                  if (signedIn) ...[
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
                ],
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
                onPressed: () => _openEditOrganiserProfile(org),
                tooltip: 'Edit Organiser Profile',
                icon: const Icon(Icons.edit_outlined, color: VimsColors.gold, size: 20),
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
            _kpi('CHECK-INS', '${stats['totalCheckedIn'] ?? 0}', Colors.white,
                subtitle: 'of ${stats['totalAttendees'] ?? 0} registered'),
            _kpi('CONNECTIONS', '${stats['totalConnections'] ?? 0}', VimsColors.emerald,
                subtitle: 'mutual matches'),
            _kpi('PENDING APPROVAL', '${pendingEvents.length}', VimsColors.amber,
                subtitle: 'awaiting admin'),
          ],
        ),
        const SizedBox(height: 14),

        // Real PostgreSQL Organiser Analytics (Event Breakdown, Registration Trend, Top Companies)
        if (_analytics != null && _analytics!.isNotEmpty) ...[
          _buildOrganiserAnalyticsPanel(_analytics!, isDark),
          const SizedBox(height: 16),
        ],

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
          VimsEmptyStateCard(
            compact: true,
            icon: Icons.event_available_rounded,
            accentColor: VimsColors.tealLight,
            title: 'No live events right now',
            subtitle: 'Create an event request and once approved, its QR check-in and live analytics appear here.',
            actionLabel: 'Request New Event',
            actionIcon: Icons.add_rounded,
            onAction: () => setState(() => _tab = 2),
          )
        else
          ...liveEvents.map((e) => _buildAnalyticsEventCard(e, isLive: true, isDark: isDark)),

        // PENDING APPROVAL EVENTS SECTION
        if (pendingEvents.isNotEmpty) ...[
          const SizedBox(height: 14),
          Text('Pending Approval (${pendingEvents.length})',
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          ...pendingEvents.map((e) => _buildAnalyticsEventCard(e, isLive: false, isDark: isDark)),
        ],

        // PAST EVENTS ANALYTICS SECTION
        if (pastEvents.isNotEmpty) ...[
          const SizedBox(height: 14),
          Text('Past Events (${pastEvents.length})',
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          ...pastEvents.map((e) => _buildAnalyticsEventCard(e, isLive: false, isDark: isDark)),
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
    final checkedIn = (e['checkedInCount'] as num?)?.toInt() ?? 0;
    final connections = (e['connectionCount'] as num?)?.toInt() ?? 0;
    final attendancePct = attendees > 0 ? ((checkedIn / attendees) * 100).clamp(0, 100).round() : 0;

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

          // Live Members, Check-In & Connections Analytics Row
          Row(
            children: [
              Expanded(
                child: _miniMetric('Checked-In', '$checkedIn / $attendees', VimsColors.sand),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _miniMetric('Connected', '$connections', VimsColors.tealLight),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _miniMetric('Attendance', '$attendancePct%', VimsColors.emerald),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(99),
            child: LinearProgressIndicator(
              value: (attendancePct / 100).clamp(0.05, 1.0),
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
              if (!_isPastEvent(e)) ...[
                const SizedBox(width: 6),
                IconButton(
                  onPressed: _uploadingExcel ? null : () => _uploadMembersExcel(e),
                  tooltip: 'Upload Pre-Registered Excel',
                  style: IconButton.styleFrom(
                    backgroundColor: VimsColors.teal.withValues(alpha: 0.16),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  icon: const Icon(Icons.upload_file_rounded, color: VimsColors.tealLight, size: 20),
                ),
              ],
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
    // Event Group Detail View (Members List + Filter + Export Excel!)
    if (_selectedEventGroup != null) {
      final ev = _selectedEventGroup!;
      final domains = _groupMembers
          .map((m) => (m['industry'] ?? '').toString().trim())
          .where((s) => s.isNotEmpty)
          .toSet()
          .toList()
        ..sort();
      final depts = _groupMembers
          .map((m) => (m['designation'] ?? '').toString().trim())
          .where((s) => s.isNotEmpty)
          .toSet()
          .toList()
        ..sort();
      final safeDomain =
          (_memberDomainFilter == 'ALL' || domains.contains(_memberDomainFilter))
              ? _memberDomainFilter
              : 'ALL';
      final safeDept =
          (_memberDeptFilter == 'ALL' || depts.contains(_memberDeptFilter))
              ? _memberDeptFilter
              : 'ALL';

      final q = _memberSearch.trim().toLowerCase();
      final filtered = _groupMembers.where((m) {
        if (safeDomain != 'ALL' &&
            (m['industry'] ?? '').toString().trim() != safeDomain) {
          return false;
        }
        if (safeDept != 'ALL' &&
            (m['designation'] ?? '').toString().trim() != safeDept) {
          return false;
        }
        if (q.isEmpty) return true;
        return (m['fullName'] ?? '').toString().toLowerCase().contains(q) ||
            (m['company'] ?? '').toString().toLowerCase().contains(q) ||
            (m['designation'] ?? '').toString().toLowerCase().contains(q) ||
            (m['industry'] ?? '').toString().toLowerCase().contains(q) ||
            (m['email'] ?? '').toString().toLowerCase().contains(q);
      }).toList();
      final isFilteredExport = safeDomain != 'ALL' || safeDept != 'ALL' || q.isNotEmpty;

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
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text((ev['name'] ?? '').toString(),
                              style: const TextStyle(
                                  fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white)),
                          const SizedBox(height: 3),
                          Text('${ev['venue'] ?? ''} · ${_formatDate((ev['startAt'] ?? '').toString())}',
                              style: const TextStyle(fontSize: 11.5, color: Colors.white70)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: () => _openEditEvent(ev),
                      icon: const Icon(Icons.edit_rounded, size: 15, color: VimsColors.sand),
                      label: const Text('Edit Event',
                          style: TextStyle(
                              fontSize: 11.5, color: VimsColors.sand, fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.55)),
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        minimumSize: Size.zero,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ],
                ),
                if ((ev['description'] ?? '').toString().trim().isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    (ev['description'] ?? '').toString().trim(),
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, color: Color(0xFFCBD5E1)),
                  ),
                ],
                if (ev['expectedCount'] != null ||
                    (ev['registrationUrl'] ?? '').toString().trim().isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      if (ev['expectedCount'] != null)
                        Text(
                          'Capacity: ${ev['expectedCount']}',
                          style: const TextStyle(
                              fontSize: 11, color: VimsColors.sand, fontWeight: FontWeight.w700),
                        ),
                      if ((ev['registrationUrl'] ?? '').toString().trim().isNotEmpty)
                        const Text(
                          'External Reg Link Active',
                          style: TextStyle(
                              fontSize: 11, color: VimsColors.tealLight, fontWeight: FontWeight.w700),
                        ),
                    ],
                  ),
                ],
                if ((ev['status'] ?? '').toString().toUpperCase() == 'REJECTED' &&
                    (ev['rejectionReason'] ?? '').toString().trim().isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(9),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(10),
                      color: VimsColors.rose.withValues(alpha: 0.16),
                      border: Border.all(color: VimsColors.rose.withValues(alpha: 0.45)),
                    ),
                    child: Text(
                      'Declined reason: ${ev['rejectionReason']} — tap Edit Event to update & resubmit.',
                      style: const TextStyle(
                          fontSize: 11, color: Color(0xFFFDA4AF), fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    if (!_isPastEvent(ev)) ...[
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: _uploadingExcel ? null : () => _uploadMembersExcel(ev),
                          icon: const Icon(Icons.upload_file_rounded, size: 16),
                          label: Text(_uploadingExcel ? 'Uploading…' : 'Upload Excel',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: VimsColors.gold,
                            foregroundColor: VimsColors.midnight,
                            padding: const EdgeInsets.symmetric(vertical: 11),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: filtered.isEmpty
                            ? null
                            : () {
                                if (!isFilteredExport) {
                                  VimsApiService.downloadEventMembersExcel(
                                      ev['id'].toString(), ev['slug'].toString());
                                } else {
                                  final slug = (ev['slug'] ?? 'event').toString();
                                  final evName = (ev['name'] ?? 'Event').toString();
                                  exportFilteredPeopleExcel(
                                    filtered
                                        .map((m) => {...m, 'eventName': evName})
                                        .toList(),
                                    filename: 'vims-$slug-filtered.xls',
                                    sheetTitle: '$evName Members',
                                  );
                                  VimsSonner.show(
                                    context,
                                    'Exported ${filtered.length} filtered member(s) to Excel!',
                                  );
                                }
                              },
                        icon: const Icon(Icons.download_rounded, size: 16),
                        label: Text(
                            isFilteredExport
                                ? 'Export Filtered (${filtered.length})'
                                : 'Export (${_groupMembers.length})',
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.teal,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ),
                    if (_isLiveEvent(ev)) ...[
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: () => _showQrModal(ev),
                        icon: const Icon(Icons.qr_code_2_rounded, size: 16, color: VimsColors.gold),
                        label: const Text('QR', style: TextStyle(color: VimsColors.sand, fontWeight: FontWeight.w800)),
                        style: OutlinedButton.styleFrom(
                          side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ],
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
                if (domains.isNotEmpty || depts.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('org_dom_${domains.length}_$safeDomain'),
                          initialValue: safeDomain,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Domain / Industry',
                            contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          ),
                          items: [
                            const DropdownMenuItem(value: 'ALL', child: Text('All Domains', overflow: TextOverflow.ellipsis)),
                            ...domains.map((d) => DropdownMenuItem(
                                value: d, child: Text(d, overflow: TextOverflow.ellipsis))),
                          ],
                          onChanged: (v) => setState(() => _memberDomainFilter = v ?? 'ALL'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          key: ValueKey('org_dept_${depts.length}_$safeDept'),
                          initialValue: safeDept,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Department / Role',
                            contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          ),
                          items: [
                            const DropdownMenuItem(value: 'ALL', child: Text('All Roles', overflow: TextOverflow.ellipsis)),
                            ...depts.map((d) => DropdownMenuItem(
                                value: d, child: Text(d, overflow: TextOverflow.ellipsis))),
                          ],
                          onChanged: (v) => setState(() => _memberDeptFilter = v ?? 'ALL'),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 12),
                if (_loadingMembers)
                  const VimsListSkeleton(count: 4, showAvatar: true, showTrailingPill: false)
                else if (filtered.isEmpty)
                  VimsEmptyStateCard(
                    compact: true,
                    icon: Icons.people_outline_rounded,
                    accentColor: VimsColors.gold,
                    title: _groupMembers.isEmpty
                        ? 'No members joined this event yet'
                        : 'No members match your filter',
                    subtitle: _groupMembers.isEmpty
                        ? 'Share the Event QR or upload your pre-registered Excel list to onboard attendees.'
                        : 'Clear your search or domain/role filters to view all attendees.',
                    actionLabel: _groupMembers.isEmpty
                        ? (_isLiveEvent(ev) ? 'Show Event QR' : 'Upload Excel')
                        : 'Reset Filters',
                    actionIcon: _groupMembers.isEmpty
                        ? (_isLiveEvent(ev) ? Icons.qr_code_2_rounded : Icons.upload_file_rounded)
                        : Icons.refresh_rounded,
                    onAction: _groupMembers.isEmpty
                        ? () {
                            if (_isLiveEvent(ev)) {
                              _showQrModal(ev);
                            } else if (!_isPastEvent(ev)) {
                              _uploadMembersExcel(ev);
                            }
                          }
                        : () => setState(() {
                              _memberSearch = '';
                              _memberDomainFilter = 'ALL';
                              _memberDeptFilter = 'ALL';
                            }),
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
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text((m['fullName'] ?? '').toString(),
                                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                    ),
                                    TextButton(
                                      onPressed: _checkInBusyIds.contains((m['id'] ?? '').toString())
                                          ? null
                                          : () => _toggleMemberCheckIn(ev, m),
                                      style: TextButton.styleFrom(
                                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                        minimumSize: Size.zero,
                                        backgroundColor: (m['profileCompleted'] == true
                                                ? VimsColors.emerald
                                                : VimsColors.amber)
                                            .withValues(alpha: 0.16),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
                                      ),
                                      child: Text(
                                        m['profileCompleted'] == true ? 'Checked-In ✓' : 'Check In',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w800,
                                          color: m['profileCompleted'] == true
                                              ? VimsColors.emerald
                                              : VimsColors.amber,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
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
            VimsEmptyStateCard(
              compact: true,
              icon: Icons.event_note_rounded,
              accentColor: VimsColors.gold,
              title: _eventFilter == 'ALL' ? 'No events created yet' : 'No events in this filter',
              subtitle: _eventFilter == 'ALL'
                  ? 'Request your first event to generate a check-in QR and live attendee community.'
                  : 'Switch to All Events or create a new event request.',
              actionLabel: _eventFilter == 'ALL' ? 'Create Event' : 'Show All Events',
              actionIcon: _eventFilter == 'ALL' ? Icons.add_rounded : Icons.grid_view_rounded,
              onAction: () => setState(() {
                if (_eventFilter == 'ALL') {
                  _tab = 2;
                } else {
                  _eventFilter = 'ALL';
                }
              }),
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
                        onPressed: () => _openEditEvent(e),
                        icon: const Icon(Icons.edit_outlined, color: VimsColors.gold, size: 20),
                        tooltip: 'Edit Event',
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
            decoration: const InputDecoration(labelText: 'Expected Count / Capacity', hintText: '150'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _evRegUrlCtrl,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(
              labelText: 'External Registration Link (Optional)',
              hintText: 'https://forms.gle/…',
            ),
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

  String _toTitleCase(String input) {
    final trimmed = input.trim();
    if (trimmed.isEmpty) return '';
    // Preserve intentional mixed/uppercase acronyms; capitalize lowercase phrases cleanly
    if (trimmed != trimmed.toLowerCase()) return trimmed;
    return trimmed
        .split(RegExp(r'\s+'))
        .map((w) => w.isEmpty ? '' : '${w[0].toUpperCase()}${w.substring(1)}')
        .join(' ');
  }

  String _formatInviteDateLine(String raw) {
    final dt = DateTime.tryParse(raw)?.toLocal();
    if (dt == null) return 'Date TBA';
    const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    return '${weekdays[dt.weekday - 1]}, ${dt.day} ${months[dt.month - 1]} ${dt.year}';
  }

  String _formatInviteTimeRange(String startRaw, String endRaw) {
    String fmt(DateTime dt) {
      final h12 = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
      final mm = dt.minute.toString().padLeft(2, '0');
      final ap = dt.hour >= 12 ? 'PM' : 'AM';
      return '$h12:$mm $ap';
    }

    final s = DateTime.tryParse(startRaw)?.toLocal();
    final e = DateTime.tryParse(endRaw)?.toLocal();
    if (s == null) return 'Time TBA';
    if (e != null && e.isAfter(s)) {
      return '${fmt(s)} – ${fmt(e)}';
    }
    return '${fmt(s)} onwards';
  }

  // ── TAB 4: FORMAL EVENT INVITATION CARD STUDIO (NO QR) ──
  Widget _buildInvitesTab(Map org, List<Map<String, dynamic>> events, bool isDark) {
    final liveEvents = events.where(_isLiveEvent).toList();
    final selectable = liveEvents.isNotEmpty ? liveEvents : events;
    final activeEv = selectable.where((e) => e['id'].toString() == _selectedInviteEventId).firstOrNull ??
        (selectable.isNotEmpty ? selectable.first : null);

    if (activeEv == null) {
      return const VimsGlassCard(
        child: Center(
          child: Text('Create and approve an event first to generate its Invitation Card.',
              style: TextStyle(color: VimsColors.mutedDark)),
        ),
      );
    }

    final isIvory = _posterTheme == 2;
    final List<Color> posterGradient;
    final Color accentColor;
    final Color subtleAccent;
    final Color titleColor;
    final Color bodyColor;
    final Color mutedColor;
    final Color boxBg;

    switch (_posterTheme) {
      case 1: // Royal Emerald
        posterGradient = const [Color(0xFF062326), Color(0xFF0D3D42), Color(0xFF05181C)];
        accentColor = const Color(0xFFE0C088);
        subtleAccent = const Color(0xFF5EEAD4);
        titleColor = Colors.white;
        bodyColor = const Color(0xFFE2ECEB);
        mutedColor = const Color(0xFFB7D4D1);
        boxBg = Colors.white.withValues(alpha: 0.06);
        break;
      case 2: // Ivory Classic (Printed Formal Card)
        posterGradient = const [Color(0xFFFDFBF7), Color(0xFFF6F0E4), Color(0xFFEDE4D2)];
        accentColor = const Color(0xFF9A6B3F);
        subtleAccent = const Color(0xFF0F766E);
        titleColor = const Color(0xFF0A1628);
        bodyColor = const Color(0xFF28374D);
        mutedColor = const Color(0xFF5C6B82);
        boxBg = const Color(0xFF0A1628).withValues(alpha: 0.045);
        break;
      case 3: // Burgundy Luxe
        posterGradient = const [Color(0xFF2A0C18), Color(0xFF47162A), Color(0xFF1A070F)];
        accentColor = const Color(0xFFE6C2A3);
        subtleAccent = const Color(0xFFF3D5B5);
        titleColor = const Color(0xFFFFF8F2);
        bodyColor = const Color(0xFFF2DCE2);
        mutedColor = const Color(0xFFD5B3BC);
        boxBg = Colors.white.withValues(alpha: 0.06);
        break;
      default: // 0: Midnight Gold
        posterGradient = const [Color(0xFF081224), Color(0xFF12264A), Color(0xFF060E1C)];
        accentColor = VimsColors.gold;
        subtleAccent = VimsColors.tealLight;
        titleColor = Colors.white;
        bodyColor = const Color(0xFFE2E8F0);
        mutedColor = const Color(0xFFAEC0D6);
        boxBg = Colors.white.withValues(alpha: 0.06);
    }

    final hostName = (org['organisation'] ?? org['name'] ?? 'VConnect').toString().trim();
    final hostEmail = (org['email'] ?? '').toString().trim();
    final eventTitle = _toTitleCase((activeEv['name'] ?? 'Event Invitation').toString());
    final rawDesc = (activeEv['description'] ?? '').toString().trim();
    final inviteBody = _inviteNoteCtrl.text.trim().isNotEmpty
        ? _inviteNoteCtrl.text.trim()
        : (rawDesc.isNotEmpty
            ? rawDesc
            : 'Join founders, industry leaders, and innovators for an inspiring gathering of conversation and meaningful business connections.');
    final highlights = _inviteHighlightCtrl.text.trim();
    final dateLine = _formatInviteDateLine((activeEv['startAt'] ?? '').toString());
    final timeLine = _formatInviteTimeRange(
      (activeEv['startAt'] ?? '').toString(),
      (activeEv['endAt'] ?? '').toString(),
    );
    final venueLine = _toTitleCase((activeEv['venue'] ?? 'Venue TBA').toString());

    Widget ornamentDivider() {
      return Row(
        children: [
          Expanded(
            child: Container(
              height: 0.9,
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [accentColor.withValues(alpha: 0.0), accentColor.withValues(alpha: 0.65)],
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Transform.rotate(
              angle: 0.785398, // 45 deg diamond
              child: Container(
                width: 6,
                height: 6,
                color: accentColor,
              ),
            ),
          ),
          Expanded(
            child: Container(
              height: 0.9,
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [accentColor.withValues(alpha: 0.65), accentColor.withValues(alpha: 0.0)],
                ),
              ),
            ),
          ),
        ],
      );
    }

    Widget detailRow(IconData icon, String label, String value) {
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 30,
            height: 30,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: accentColor.withValues(alpha: isIvory ? 0.14 : 0.16),
              border: Border.all(color: accentColor.withValues(alpha: 0.35)),
            ),
            child: Icon(icon, size: 15, color: accentColor),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 9.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.4,
                    color: accentColor,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  value,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    height: 1.25,
                    color: titleColor,
                  ),
                ),
              ],
            ),
          ),
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Invitation Card Studio',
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
                  _themePill(0, 'Midnight'),
                  const SizedBox(width: 6),
                  _themePill(1, 'Emerald'),
                  const SizedBox(width: 6),
                  _themePill(2, 'Ivory'),
                  const SizedBox(width: 6),
                  _themePill(3, 'Burgundy'),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _inviteNoteCtrl,
                maxLines: 2,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  labelText: 'Invitation Message (Optional)',
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _inviteHighlightCtrl,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  labelText: 'Highlights / Dress Code',
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // Formal Printed-Style Event Invitation Card (NO QR CODE)
        RepaintBoundary(
          key: _posterBoundaryKey,
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(26),
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: posterGradient,
              ),
              border: Border.all(
                color: accentColor.withValues(alpha: isIvory ? 0.55 : 0.45),
                width: 1.5,
              ),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.28),
                  blurRadius: 24,
                  offset: const Offset(0, 12),
                ),
              ],
            ),
            child: Container(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 22),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: accentColor.withValues(alpha: isIvory ? 0.45 : 0.35),
                  width: 1.0,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  // Subtle top monogram crest
                  Container(
                    padding: const EdgeInsets.all(6),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: accentColor.withValues(alpha: isIvory ? 0.14 : 0.14),
                      border: Border.all(color: accentColor.withValues(alpha: 0.45)),
                    ),
                    child: ClipOval(
                      child: Image.asset('assets/logo.png', width: 32, height: 32, fit: BoxFit.cover),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    hostName.toUpperCase(),
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 2.2,
                      color: accentColor,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'CORDIALLY INVITES YOU TO',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 9.5,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 2.4,
                      color: mutedColor,
                    ),
                  ),
                  const SizedBox(height: 14),
                  ornamentDivider(),
                  const SizedBox(height: 16),

                  // Hero Event Title
                  Text(
                    eventTitle,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 25,
                      fontWeight: FontWeight.w900,
                      height: 1.18,
                      letterSpacing: -0.4,
                      color: titleColor,
                    ),
                  ),
                  const SizedBox(height: 12),

                  // Invitation Body Message
                  Text(
                    inviteBody,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 12.5,
                      height: 1.5,
                      color: bodyColor,
                    ),
                  ),
                  const SizedBox(height: 20),

                  // Structured Event Schedule & Venue Box
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(15),
                    decoration: BoxDecoration(
                      color: boxBg,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: accentColor.withValues(alpha: isIvory ? 0.30 : 0.22),
                      ),
                    ),
                    child: Column(
                      children: [
                        detailRow(Icons.calendar_today_rounded, 'DATE', dateLine),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Divider(height: 1, color: accentColor.withValues(alpha: 0.18)),
                        ),
                        detailRow(Icons.schedule_rounded, 'TIME', timeLine),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Divider(height: 1, color: accentColor.withValues(alpha: 0.18)),
                        ),
                        detailRow(Icons.location_on_rounded, 'VENUE', venueLine),
                      ],
                    ),
                  ),

                  if (highlights.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: subtleAccent.withValues(alpha: isIvory ? 0.10 : 0.12),
                        border: Border.all(color: subtleAccent.withValues(alpha: 0.35)),
                      ),
                      child: Text(
                        highlights,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: isIvory ? subtleAccent : subtleAccent,
                        ),
                      ),
                    ),
                  ],

                  const SizedBox(height: 18),
                  ornamentDivider(),
                  const SizedBox(height: 12),

                  Text(
                    'WE LOOK FORWARD TO WELCOMING YOU',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 9.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.8,
                      color: accentColor,
                    ),
                  ),
                  if (hostEmail.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      'RSVP · $hostEmail',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 11,
                        color: mutedColor,
                      ),
                    ),
                  ],
                ],
              ),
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
                label: Text(_exportingPoster ? 'Saving…' : 'Download Invitation',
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

  Widget _buildOrganiserAnalyticsPanel(Map<String, dynamic> analytics, bool isDark) {
    final summary = (analytics['summary'] as Map?) ?? const {};
    final trend = ((analytics['registrationTrend'] as List?) ?? const [])
        .whereType<Map>()
        .toList();
    final topCompanies = ((analytics['topCompanies'] as List?) ?? const [])
        .whereType<Map>()
        .take(4)
        .toList();
    final topDesignations = ((analytics['topDesignations'] as List?) ?? const [])
        .whereType<Map>()
        .take(4)
        .toList();
    final attendanceRate = (summary['attendanceRate'] as num?)?.toInt() ?? 0;

    int maxTrend = 1;
    for (final t in trend) {
      final c = (t['count'] as num?)?.toInt() ?? 0;
      if (c > maxTrend) maxTrend = c;
    }

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Analytics & Participation',
                style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(999),
                  color: VimsColors.teal.withValues(alpha: 0.16),
                ),
                child: Text(
                  '$attendanceRate% Check-In Rate',
                  style: const TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.tealLight,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              _statPill('Live: ${summary['liveEvents'] ?? 0}', VimsColors.emerald),
              _statPill('Upcoming: ${summary['upcomingEvents'] ?? 0}', VimsColors.tealLight),
              _statPill('Past: ${summary['pastEvents'] ?? 0}', VimsColors.mutedDark),
              _statPill('Pending: ${summary['pendingEvents'] ?? 0}', VimsColors.amber),
              if (((summary['rejectedEvents'] as num?)?.toInt() ?? 0) > 0)
                _statPill('Rejected: ${summary['rejectedEvents']}', VimsColors.rose),
            ],
          ),
          if (trend.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Recent Registration Activity',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark),
            ),
            const SizedBox(height: 8),
            SizedBox(
              height: 62,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: trend.take(7).map((t) {
                  final count = (t['count'] as num?)?.toInt() ?? 0;
                  final day = (t['day'] ?? '').toString();
                  final shortDay = day.length >= 10 ? day.substring(5) : day;
                  final h = 10.0 + (count / maxTrend) * 34.0;
                  return Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 3),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          Container(
                            height: h,
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(6),
                              gradient: const LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: [VimsColors.gold, VimsColors.teal],
                              ),
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            shortDay,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 9, color: VimsColors.mutedDark),
                          ),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
          ],
          if (topCompanies.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Top Participating Companies',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark),
            ),
            const SizedBox(height: 6),
            ...topCompanies.map((c) {
              final maxC = ((topCompanies.first['count'] as num?)?.toInt() ?? 1).clamp(1, 999999);
              final cnt = (c['count'] as num?)?.toInt() ?? 0;
              return Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            (c['company'] ?? '').toString(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                          ),
                        ),
                        Text(
                          '$cnt',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            color: VimsColors.gold,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(
                        value: (cnt / maxC).clamp(0.08, 1.0),
                        minHeight: 5,
                        backgroundColor: isDark
                            ? Colors.white.withValues(alpha: 0.08)
                            : VimsColors.sandBorder.withValues(alpha: 0.5),
                        color: VimsColors.tealLight,
                      ),
                    ),
                  ],
                ),
              );
            }),
          ],
          if (topDesignations.isNotEmpty) ...[
            const SizedBox(height: 10),
            const Text(
              'Top Roles / Designations',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: topDesignations
                  .map((d) => _statPill(
                        '${d['designation']} (${d['count']})',
                        VimsColors.gold,
                      ))
                  .toList(),
            ),
          ],
        ],
      ),
    );
  }

  Widget _statPill(String text, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(999),
        color: color.withValues(alpha: 0.14),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        text,
        style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: color),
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

/// Complete Organiser Registration Flow reusing Rust `/auth/register`, `/auth/verify-email`,
/// `/auth/resend-otp`, and `/auth/apply-organiser` (never bypasses Super Admin approval).
class OrganiserRegistrationPage extends StatefulWidget {
  const OrganiserRegistrationPage({super.key});

  @override
  State<OrganiserRegistrationPage> createState() => _OrganiserRegistrationPageState();
}

class _OrganiserRegistrationPageState extends State<OrganiserRegistrationPage> {
  // 0: details form, 1: email OTP verification, 2: account activated!
  int _step = 0;
  bool _busy = false;
  bool _obscurePass = true;
  bool _obscureConfirm = true;
  String? _error;
  String _otpMessage = '';
  VimsUserSession? _activatedSession;
  int _resendCooldown = 0;
  Timer? _cooldownTimer;

  final _nameCtrl = TextEditingController();
  final _orgCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  final _websiteCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _nameCtrl.dispose();
    _orgCtrl.dispose();
    _emailCtrl.dispose();
    _mobileCtrl.dispose();
    _passCtrl.dispose();
    _confirmCtrl.dispose();
    _websiteCtrl.dispose();
    _descCtrl.dispose();
    _otpCtrl.dispose();
    super.dispose();
  }

  void _startCooldown([int seconds = 60]) {
    _cooldownTimer?.cancel();
    setState(() => _resendCooldown = seconds);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_resendCooldown <= 1) {
        t.cancel();
        setState(() => _resendCooldown = 0);
      } else {
        setState(() => _resendCooldown -= 1);
      }
    });
  }

  String? _validateStep0() {
    if (_nameCtrl.text.trim().length < 2) {
      return 'Please enter your full name (at least 2 characters).';
    }
    if (_orgCtrl.text.trim().length < 2) {
      return 'Please enter your organisation / company name.';
    }
    final email = _emailCtrl.text.trim();
    if (email.isEmpty || !email.contains('@') || !email.contains('.')) {
      return 'Please enter a valid work email address.';
    }
    final digits = _mobileCtrl.text.replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) {
      return 'Please enter a valid 10-digit mobile number.';
    }
    if (_passCtrl.text.length < 8) {
      return 'Password must be at least 8 characters long.';
    }
    if (_confirmCtrl.text != _passCtrl.text) {
      return 'Passwords do not match.';
    }
    final web = _websiteCtrl.text.trim();
    if (web.isNotEmpty && !web.startsWith('http://') && !web.startsWith('https://')) {
      return 'Website URL must start with http:// or https://.';
    }
    return null;
  }

  Future<void> _submitRegistration() async {
    final err = _validateStep0();
    if (err != null) {
      setState(() => _error = err);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.registerUnifiedAccount(
        fullName: _nameCtrl.text.trim(),
        email: _emailCtrl.text.trim(),
        mobile: _mobileCtrl.text.trim(),
        password: _passCtrl.text,
        confirmPassword: _confirmCtrl.text,
      );
      if (!mounted) return;
      _otpCtrl.clear();
      _startCooldown();
      setState(() {
        _otpMessage = (res['message'] ??
                'A 6-digit verification OTP has been sent to ${res['maskedEmail'] ?? _emailCtrl.text.trim()}.')
            .toString();
        _step = 1;
      });
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resendOtp() async {
    if (_resendCooldown > 0 || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.resendUnifiedOtp(
        email: _emailCtrl.text.trim(),
        purpose: 'VERIFY_EMAIL',
      );
      if (!mounted) return;
      _startCooldown();
      setState(() {
        _otpMessage = (res['message'] ?? 'A fresh 6-digit OTP has been sent to your email.').toString();
      });
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyOtpAndApply() async {
    final otp = _otpCtrl.text.trim();
    if (otp.length < 6) {
      setState(() => _error = 'Please enter the 6-digit OTP sent to your email.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final verifyRes = await VimsApiService.verifyUnifiedEmailOtp(
        email: _emailCtrl.text.trim(),
        otp: otp,
      );
      final token = (verifyRes['accessToken'] ?? '').toString().trim();
      if (token.isEmpty) {
        throw Exception('Email verified, but session token was missing. Please try again.');
      }
      final appRes = await VimsApiService.applyOrganiserWithToken(
        token: token,
        organisation: _orgCtrl.text.trim(),
        contactEmail: _emailCtrl.text.trim(),
        contactMobile: _mobileCtrl.text.trim(),
        websiteUrl: _websiteCtrl.text.trim(),
        description: _descCtrl.text.trim(),
      );
      final activeToken = (appRes['accessToken'] ?? token).toString().trim();
      if (activeToken.isNotEmpty) {
        _activatedSession = VimsUserSession(
          token: activeToken,
          role: 'organiser',
          email: _emailCtrl.text.trim(),
          name: _nameCtrl.text.trim(),
        );
      }
      if (!mounted) return;
      await showVimsSuccessTick(context, label: 'Account Activated');
      if (!mounted) return;
      Navigator.of(context).pop(_activatedSession ?? _emailCtrl.text.trim());
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return VimsFullPageScaffold(
      title: 'Register as Organiser',
      subtitle: _step == 0
          ? 'Step 1 of 2 · Account & Organisation'
          : _step == 1
              ? 'Step 2 of 2 · Verify Email OTP'
              : 'Account Activated',
      body: VimsGlassAuthShell(
        topOrbColor: VimsColors.gold,
        bottomOrbColor: VimsColors.tealLight,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
          children: [
            if (_error != null)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: VimsColors.rose.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: VimsColors.rose.withValues(alpha: 0.4)),
                ),
                child: Text(
                  _error!,
                  style: const TextStyle(
                    color: Color(0xFFF43F5E),
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            if (_step == 0) _buildDetailsStep(),
            if (_step == 1) _buildOtpStep(),
            if (_step == 2) _buildPendingStep(context),
          ],
        ),
      ),
    );
  }

  Widget _buildDetailsStep() {
    return VimsCurvyGlassCard(
      radius: 30,
      borderTint: VimsColors.gold,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Organiser Account & Organisation',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          const Text(
            'Verify your email with a 6-digit OTP to activate your Organiser Studio immediately. New events require Super Admin approval before publishing.',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _nameCtrl,
            decoration: const InputDecoration(labelText: 'Full Name *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _orgCtrl,
            decoration: const InputDecoration(labelText: 'Organisation / Company Name *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _emailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'Work Email *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _mobileCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Mobile Number *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _passCtrl,
            obscureText: _obscurePass,
            decoration: InputDecoration(
              labelText: 'Password (min 8 chars) *',
              suffixIcon: IconButton(
                onPressed: () => setState(() => _obscurePass = !_obscurePass),
                icon: Icon(
                  _obscurePass ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                  size: 20,
                ),
              ),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _confirmCtrl,
            obscureText: _obscureConfirm,
            decoration: InputDecoration(
              labelText: 'Confirm Password *',
              suffixIcon: IconButton(
                onPressed: () => setState(() => _obscureConfirm = !_obscureConfirm),
                icon: Icon(
                  _obscureConfirm ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                  size: 20,
                ),
              ),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _websiteCtrl,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(
              labelText: 'Organisation Website (optional)',
              hintText: 'https://yourcompany.com',
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _descCtrl,
            maxLines: 2,
            decoration: const InputDecoration(
              labelText: 'About Your Events (optional)',
              hintText: 'Conferences, summits, networking expos…',
            ),
          ),
          const SizedBox(height: 16),
          ElevatedButton(
            onPressed: _busy ? null : _submitRegistration,
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.gold,
              foregroundColor: VimsColors.midnight,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: Text(
              _busy ? 'Creating Account & Sending OTP…' : 'Send Verification OTP →',
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildOtpStep() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Verify Your Email',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text(_otpMessage, style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          const SizedBox(height: 14),
          TextField(
            controller: _otpCtrl,
            keyboardType: TextInputType.number,
            maxLength: 6,
            decoration: const InputDecoration(
              labelText: '6-Digit Email OTP *',
              counterText: '',
            ),
            onSubmitted: (_) => _busy ? null : _verifyOtpAndApply(),
          ),
          const SizedBox(height: 14),
          ElevatedButton(
            onPressed: _busy ? null : _verifyOtpAndApply,
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.teal,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: Text(
              _busy ? 'Verifying & Activating Account…' : 'Verify OTP & Activate Organiser →',
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              TextButton(
                onPressed: (_busy || _resendCooldown > 0) ? null : _resendOtp,
                child: Text(
                  _resendCooldown > 0 ? 'Resend OTP in ${_resendCooldown}s' : 'Resend OTP',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPendingStep(BuildContext context) {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(999),
              color: VimsColors.emerald.withValues(alpha: 0.18),
            ),
            child: const Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.verified_rounded, size: 14, color: VimsColors.emerald),
                SizedBox(width: 6),
                Text(
                  'ORGANISER ACCOUNT ACTIVE',
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.emerald,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            'Welcome to VConnect Organiser Studio!',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 6),
          Text(
            'Your email (${_emailCtrl.text.trim()}) is verified and "${_orgCtrl.text.trim()}" is active right away.',
            style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark, height: 1.45),
          ),
          const SizedBox(height: 10),
          const Text(
            'You can create events immediately — each new event is submitted to Super Admin for publishing approval before its Event QR goes live.',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark, height: 1.45),
          ),
          const SizedBox(height: 18),
          ElevatedButton(
            onPressed: () => Navigator.of(context).pop(
              _activatedSession ?? _emailCtrl.text.trim(),
            ),
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.gold,
              foregroundColor: VimsColors.midnight,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: Text(
              _activatedSession != null
                  ? 'Enter Organiser Studio →'
                  : 'Continue to Organiser Login →',
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
  }
}

/// Organiser Profile & Digital Business Card Page (3D Flip Card + Download PNG + Share + Edit + Portal Switch)
class OrganiserProfileCardPage extends StatefulWidget {
  final Map<String, dynamic> org;
  final String fallbackEmail;
  final VoidCallback onEditProfile;
  final bool hasAttendeeAccount;
  final VoidCallback? onSwitchToAttendee;
  final ValueChanged<bool>? onToggleDark;
  final ValueChanged<String> onSelectPortal;
  final VoidCallback onLogout;

  const OrganiserProfileCardPage({
    super.key,
    required this.org,
    required this.fallbackEmail,
    required this.onEditProfile,
    this.hasAttendeeAccount = false,
    this.onSwitchToAttendee,
    this.onToggleDark,
    required this.onSelectPortal,
    required this.onLogout,
  });

  @override
  State<OrganiserProfileCardPage> createState() => _OrganiserProfileCardPageState();
}

class _OrganiserProfileCardPageState extends State<OrganiserProfileCardPage> {
  final GlobalKey _cardBoundaryKey = GlobalKey();
  CardFinish _finish = CardFinish.navy;
  bool _downloading = false;

  AttendeeProfile _asBusinessCard() {
    final fullName = (widget.org['name'] ?? 'Organiser').toString().trim();
    final parts = fullName.split(RegExp(r'\s+'));
    final fname = parts.isNotEmpty ? parts.first : 'Organiser';
    final lname = parts.length > 1 ? parts.sublist(1).join(' ') : '';
    return AttendeeProfile(
      id: (widget.org['id'] ?? '').toString(),
      eventId: '',
      firstName: fname,
      lastName: lname,
      email: (widget.org['email'] ?? widget.fallbackEmail).toString(),
      phone: (widget.org['mobile'] ?? '').toString(),
      designation: 'Event Organiser',
      company: (widget.org['organisation'] ?? 'VConnect').toString(),
      industry: 'Events & Networking',
      city: 'VConnect Organiser',
      eventName: (widget.org['organisation'] ?? 'VConnect').toString(),
      eventSlug: '',
      eventVenue: '',
      profileCompleted: true,
    );
  }

  Future<void> _downloadCardPng() async {
    if (_downloading) return;
    setState(() => _downloading = true);
    try {
      final ctx = _cardBoundaryKey.currentContext;
      final boundary = ctx?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return;
      final image = await boundary.toImage(pixelRatio: 3.0);
      final data = await image.toByteData(format: ui.ImageByteFormat.png);
      final bytes = data?.buffer.asUint8List();
      if (bytes != null) {
        downloadBytesInBrowser(bytes, 'vims-organiser-card.png', 'image/png');
        if (mounted) {
          VimsSonner.show(context, 'Organiser digital card PNG downloaded!');
        }
      }
    } finally {
      if (mounted) setState(() => _downloading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cardProfile = _asBusinessCard();
    final qrPayload = '${detectWebOrigin()}/?portal=organiser';

    return VimsFullPageScaffold(
      title: 'Organiser Profile & Card',
      subtitle: cardProfile.company,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          const Text(
            'Business Card',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              _chip(CardFinish.navy, 'Navy', VimsColors.navy),
              const SizedBox(width: 8),
              _chip(CardFinish.ivory, 'Ivory', const Color(0xFFF4EFE4)),
              const SizedBox(width: 8),
              _chip(CardFinish.obsidian, 'Obsidian', const Color(0xFF090D16)),
            ],
          ),
          const SizedBox(height: 12),
          RepaintBoundary(
            key: _cardBoundaryKey,
            child: FlipBusinessCard(
              profile: cardProfile,
              finish: _finish,
              onTapCard: () {
                final shareText =
                    '${cardProfile.fullName} · ${cardProfile.company}\nEmail: ${cardProfile.email}\nPhone: ${cardProfile.phone}\nVConnect: $qrPayload';
                Clipboard.setData(ClipboardData(text: shareText));
                VimsSonner.success(context, 'Contact card copied!');
              },
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _downloading ? null : _downloadCardPng,
                  icon: const Icon(Icons.download_rounded, size: 17),
                  label: Text(_downloading ? 'Saving…' : 'Download PNG',
                      style: const TextStyle(fontWeight: FontWeight.w800)),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: () {
                    final shareText =
                        '${cardProfile.fullName} · ${cardProfile.company}\nEmail: ${cardProfile.email}\nPhone: ${cardProfile.phone}\nVConnect: $qrPayload';
                    Clipboard.setData(ClipboardData(text: shareText));
                    VimsSonner.show(context, 'Organiser contact card details copied!');
                  },
                  icon: const Icon(Icons.ios_share_rounded, size: 17),
                  label: const Text('Copy & Share', style: TextStyle(fontWeight: FontWeight.w800)),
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
          const SizedBox(height: 14),
          VimsGlassCard(
            onTap: () {
              Navigator.of(context).pop();
              widget.onEditProfile();
            },
            child: const Row(
              children: [
                Icon(Icons.edit_outlined, color: VimsColors.gold, size: 20),
                SizedBox(width: 12),
                Expanded(
                  child: Text('Edit Organiser Details',
                      style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                ),
                Icon(Icons.chevron_right_rounded, color: VimsColors.mutedDark),
              ],
            ),
          ),
          if (widget.onToggleDark != null) ...[
            const SizedBox(height: 10),
            Builder(
              builder: (context) {
                final isDark = Theme.of(context).brightness == Brightness.dark;
                return VimsGlassCard(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  child: Row(
                    children: [
                      Icon(
                        isDark ? Icons.nightlight_round : Icons.wb_sunny_rounded,
                        color: isDark ? VimsColors.gold : const Color(0xFFF59E0B),
                        size: 20,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Appearance',
                                style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                            Text(
                              isDark ? 'Dark Mode' : 'Light Mode',
                              style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                            ),
                          ],
                        ),
                      ),
                      VimsThemeToggleButton(
                        isDark: isDark,
                        onToggleDark: widget.onToggleDark!,
                        compact: false,
                      ),
                    ],
                  ),
                );
              },
            ),
          ],
          if (widget.hasAttendeeAccount && widget.onSwitchToAttendee != null) ...[
            const SizedBox(height: 10),
            VimsGlassCard(
              onTap: () {
                Navigator.of(context).pop();
                widget.onSwitchToAttendee!();
              },
              child: const Row(
                children: [
                  Icon(Icons.person_rounded, color: VimsColors.tealLight, size: 20),
                  SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Switch to be an Attendee',
                            style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                        Text('Verify login once with your email to enter Attendee Portal',
                            style: TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
                      ],
                    ),
                  ),
                  Icon(Icons.chevron_right_rounded, color: VimsColors.tealLight),
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          ElevatedButton.icon(
            onPressed: () {
              widget.onLogout();
            },
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Sign Out', style: TextStyle(fontWeight: FontWeight.w800)),
            style: ElevatedButton.styleFrom(
              backgroundColor: VimsColors.rose,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _chip(CardFinish f, String label, Color dot) {
    final active = _finish == f;
    return GestureDetector(
      onTap: () => setState(() => _finish = f),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          color: Theme.of(context).cardColor,
          border: Border.all(
            color: active ? VimsColors.teal : VimsColors.gold.withValues(alpha: 0.3),
            width: active ? 1.8 : 1,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 11,
              height: 11,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: dot,
                border: Border.all(color: VimsColors.gold, width: 1.2),
              ),
            ),
            const SizedBox(width: 6),
            Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
          ],
        ),
      ),
    );
  }
}

/// Complete Edit Event Page prefilled from GET /api/v1/events/{id} and saved via PATCH /api/v1/events/{id}.
/// Preserves existing attendees, connections, and approval status.
class EditEventPage extends StatefulWidget {
  final Map<String, dynamic> initialEvent;

  const EditEventPage({super.key, required this.initialEvent});

  @override
  State<EditEventPage> createState() => _EditEventPageState();
}

class _EditEventPageState extends State<EditEventPage> {
  bool _loadingDetails = true;
  bool _saving = false;
  String? _error;

  late final TextEditingController _nameCtrl;
  late final TextEditingController _venueCtrl;
  late final TextEditingController _descCtrl;
  late final TextEditingController _countCtrl;
  late final TextEditingController _regUrlCtrl;

  late DateTime _startDate;
  late TimeOfDay _startTime;
  late DateTime _endDate;
  late TimeOfDay _endTime;
  String _status = 'PENDING_APPROVAL';
  String? _rejectionReason;

  @override
  void initState() {
    super.initState();
    _nameCtrl = TextEditingController();
    _venueCtrl = TextEditingController();
    _descCtrl = TextEditingController();
    _countCtrl = TextEditingController();
    _regUrlCtrl = TextEditingController();
    _applyEventMap(widget.initialEvent);
    _fetchFreshDetails();
  }

  void _applyEventMap(Map<String, dynamic> ev) {
    _nameCtrl.text = (ev['name'] ?? '').toString();
    _venueCtrl.text = (ev['venue'] ?? '').toString();
    _descCtrl.text = (ev['description'] ?? '').toString();
    _countCtrl.text = ev['expectedCount'] != null ? ev['expectedCount'].toString() : '';
    _regUrlCtrl.text = (ev['registrationUrl'] ?? '').toString();
    _status = (ev['status'] ?? 'PENDING_APPROVAL').toString().toUpperCase();
    _rejectionReason = ev['rejectionReason']?.toString();

    final parsedStart =
        DateTime.tryParse((ev['startAt'] ?? '').toString())?.toLocal() ?? DateTime.now();
    final parsedEnd = DateTime.tryParse((ev['endAt'] ?? '').toString())?.toLocal() ??
        parsedStart.add(const Duration(hours: 4));

    _startDate = DateTime(parsedStart.year, parsedStart.month, parsedStart.day);
    _startTime = TimeOfDay(hour: parsedStart.hour, minute: parsedStart.minute);
    _endDate = DateTime(parsedEnd.year, parsedEnd.month, parsedEnd.day);
    _endTime = TimeOfDay(hour: parsedEnd.hour, minute: parsedEnd.minute);
  }

  Future<void> _fetchFreshDetails() async {
    final id = widget.initialEvent['id']?.toString() ?? '';
    if (id.isEmpty) {
      setState(() => _loadingDetails = false);
      return;
    }
    try {
      final fresh = await VimsApiService.getEventDetails(id);
      if (!mounted) return;
      setState(() {
        _applyEventMap(fresh);
        _loadingDetails = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingDetails = false);
    }
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _venueCtrl.dispose();
    _descCtrl.dispose();
    _countCtrl.dispose();
    _regUrlCtrl.dispose();
    super.dispose();
  }

  DateTime _combine(DateTime d, TimeOfDay t) => DateTime(d.year, d.month, d.day, t.hour, t.minute);

  String _fmtDate(DateTime d) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${d.day} ${months[d.month - 1]} ${d.year}';
  }

  String? _validate() {
    final name = _nameCtrl.text.trim();
    if (name.length < 2 || name.length > 160) {
      return 'Event name must be between 2 and 160 characters.';
    }
    final venue = _venueCtrl.text.trim();
    if (venue.length < 2 || venue.length > 240) {
      return 'Venue must be between 2 and 240 characters.';
    }
    if (_descCtrl.text.trim().length > 500) {
      return 'Description must be 500 characters or fewer.';
    }
    final start = _combine(_startDate, _startTime);
    final end = _combine(_endDate, _endTime);
    if (!end.isAfter(start)) {
      return 'End date & time must be after start date & time.';
    }
    final countRaw = _countCtrl.text.trim();
    if (countRaw.isNotEmpty) {
      final parsed = int.tryParse(countRaw);
      if (parsed == null || parsed < 1 || parsed > 100000) {
        return 'Expected capacity must be a number between 1 and 100,000.';
      }
    }
    final regUrl = _regUrlCtrl.text.trim();
    if (regUrl.isNotEmpty && !regUrl.startsWith('http://') && !regUrl.startsWith('https://')) {
      return 'External registration link must start with http:// or https://.';
    }
    return null;
  }

  Future<void> _save({bool resubmit = false}) async {
    final err = _validate();
    if (err != null) {
      setState(() => _error = err);
      return;
    }
    final eventId = widget.initialEvent['id']?.toString() ?? '';
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final start = _combine(_startDate, _startTime);
      final end = _combine(_endDate, _endTime);
      final countRaw = _countCtrl.text.trim();
      final payload = <String, dynamic>{
        'name': _nameCtrl.text.trim(),
        'venue': _venueCtrl.text.trim(),
        'description': _descCtrl.text.trim(),
        'startAt': start.toUtc().toIso8601String(),
        'endAt': end.toUtc().toIso8601String(),
        'expectedCount': countRaw.isEmpty ? null : int.parse(countRaw),
        'registrationUrl': _regUrlCtrl.text.trim(),
      };
      var updated = await VimsApiService.updateOrganiserEvent(eventId, payload);
      if (resubmit) {
        await VimsApiService.resubmitEventForApproval(eventId);
        updated = {
          ...updated,
          'status': 'PENDING_APPROVAL',
        };
      }
      if (!mounted) return;
      VimsSonner.show(context, resubmit
                ? 'Event updated & resubmitted for Super Admin approval!'
                : 'Event details updated successfully!');
      Navigator.of(context).pop(updated);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final statusColor = _status == 'PUBLISHED'
        ? VimsColors.emerald
        : _status == 'PENDING_APPROVAL'
            ? VimsColors.amber
            : VimsColors.rose;

    return VimsFullPageScaffold(
      title: 'Edit Event',
      subtitle: _nameCtrl.text.trim().isNotEmpty ? _nameCtrl.text.trim() : 'Update Event Details',
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          if (_loadingDetails)
            const Padding(
              padding: EdgeInsets.only(bottom: 12),
              child: LinearProgressIndicator(color: VimsColors.gold),
            ),
          if (_error != null)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: VimsColors.rose.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: VimsColors.rose.withValues(alpha: 0.4)),
              ),
              child: Text(
                _error!,
                style: const TextStyle(
                  color: Color(0xFFF43F5E),
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Expanded(
                      child: Text(
                        'Event Information',
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: statusColor.withValues(alpha: 0.16),
                      ),
                      child: Text(
                        _status == 'PUBLISHED'
                            ? 'LIVE'
                            : _status == 'PENDING_APPROVAL'
                                ? 'PENDING'
                                : _status,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                          color: statusColor,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                const Text(
                  'Existing attendees, connections, invitations, and approval status are preserved.',
                  style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                ),
                if (_status == 'REJECTED' && (_rejectionReason ?? '').trim().isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: VimsColors.rose.withValues(alpha: 0.12),
                    ),
                    child: Text(
                      'Admin feedback: $_rejectionReason',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFFF43F5E),
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                TextField(
                  controller: _nameCtrl,
                  decoration: const InputDecoration(labelText: 'Event Name *'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _venueCtrl,
                  decoration: const InputDecoration(labelText: 'Venue & Location *'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _descCtrl,
                  maxLines: 3,
                  maxLength: 500,
                  decoration: const InputDecoration(labelText: 'Description'),
                ),
                const SizedBox(height: 8),
                const Text('Start Date & Time',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          final d = await showDatePicker(
                            context: context,
                            initialDate: _startDate,
                            firstDate: DateTime(2024),
                            lastDate: DateTime(2032),
                          );
                          if (d != null) setState(() => _startDate = d);
                        },
                        icon: const Icon(Icons.calendar_today_rounded, size: 15),
                        label: Text(_fmtDate(_startDate), style: const TextStyle(fontSize: 12)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          final t = await showTimePicker(context: context, initialTime: _startTime);
                          if (t != null) setState(() => _startTime = t);
                        },
                        icon: const Icon(Icons.access_time_rounded, size: 15),
                        label: Text(_startTime.format(context), style: const TextStyle(fontSize: 12)),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                const Text('End Date & Time',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          final d = await showDatePicker(
                            context: context,
                            initialDate: _endDate,
                            firstDate: DateTime(2024),
                            lastDate: DateTime(2032),
                          );
                          if (d != null) setState(() => _endDate = d);
                        },
                        icon: const Icon(Icons.calendar_today_rounded, size: 15),
                        label: Text(_fmtDate(_endDate), style: const TextStyle(fontSize: 12)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          final t = await showTimePicker(context: context, initialTime: _endTime);
                          if (t != null) setState(() => _endTime = t);
                        },
                        icon: const Icon(Icons.access_time_rounded, size: 15),
                        label: Text(_endTime.format(context), style: const TextStyle(fontSize: 12)),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _countCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Expected Capacity (optional)',
                    hintText: 'e.g. 200',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _regUrlCtrl,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(
                    labelText: 'External Registration Link (optional)',
                    hintText: 'https://forms.gle/...',
                  ),
                ),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: _saving ? null : () => _save(resubmit: false),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.gold,
                    foregroundColor: VimsColors.midnight,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _saving ? 'Saving Changes…' : 'Save Changes',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
                if (_status == 'REJECTED') ...[
                  const SizedBox(height: 10),
                  ElevatedButton(
                    onPressed: _saving ? null : () => _save(resubmit: true),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text(
                      _saving ? 'Resubmitting…' : 'Save & Resubmit for Approval →',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
