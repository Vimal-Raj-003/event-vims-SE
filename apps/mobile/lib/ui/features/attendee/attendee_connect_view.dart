import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_flash_cards.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_skeletons.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';

/// "Events" — Event Communities / Groups (Live & Previous) + Public Event Discovery
class AttendeeConnectView extends StatefulWidget {
  final List<HistoryEventItem> events;
  final List<ConnectionSummary> connections;
  final VoidCallback? onGoScan;
  final VoidCallback? onEventRegistered;
  final int initialSubTab; // 0: My Communities, 1: Discover Events
  final ScrollController? scrollController;

  const AttendeeConnectView({
    super.key,
    required this.events,
    this.connections = const [],
    this.onGoScan,
    this.onEventRegistered,
    this.initialSubTab = 0,
    this.scrollController,
  });

  @override
  State<AttendeeConnectView> createState() => _AttendeeConnectViewState();
}

class _AttendeeConnectViewState extends State<AttendeeConnectView> {
  // Top sub-tab: 0 = My Communities, 1 = Discover Events
  late int _subTab;

  // Community list state
  String _eventScope = 'all'; // all | live | past
  HistoryEventItem? _activeEvent;

  // Inside selected event group state
  String _memberFilter = 'all'; // all | discover | connected
  String _selectedIndustry = 'All';
  final _searchCtrl = TextEditingController();
  bool _loading = false;
  List<DirectoryMember> _members = [];
  List<Map<String, dynamic>> _eventAnnouncements = [];

  // Public Event Discovery state
  final _discoverSearchCtrl = TextEditingController();
  String _discoverQuery = '';
  bool _loadingDiscover = false;
  String? _discoverError;
  List<PublicEventSummary> _publicEvents = [];
  final Set<String> _registeringIds = <String>{};

  @override
  void initState() {
    super.initState();
    _subTab = widget.initialSubTab;
    _loadPublicEvents();
  }

  @override
  void didUpdateWidget(covariant AttendeeConnectView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialSubTab != oldWidget.initialSubTab) {
      setState(() {
        _subTab = widget.initialSubTab;
        if (_subTab == 1) _activeEvent = null;
      });
      if (_subTab == 1) _loadPublicEvents();
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _discoverSearchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPublicEvents() async {
    setState(() {
      _loadingDiscover = true;
      _discoverError = null;
    });
    try {
      final list = await VimsApiService.listPublicEvents(search: _discoverQuery);
      if (mounted) {
        setState(() {
          _publicEvents = list;
          _discoverError = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _discoverError = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loadingDiscover = false);
    }
  }

  bool _isRegisteredFor(PublicEventSummary ev) {
    return widget.events.any((e) => e.eventId == ev.id || e.slug == ev.slug);
  }

  Future<bool> _registerForEvent(PublicEventSummary ev) async {
    if (_registeringIds.contains(ev.id) || _isRegisteredFor(ev) || ev.isFull) return false;
    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Register for Event?',
      message:
          'Join "${ev.name}" at ${ev.venue}? Your verified attendee profile will be added to this event community.',
      confirmLabel: 'Confirm Registration',
      accentColor: VimsColors.teal,
      icon: Icons.event_available_rounded,
    );
    if (confirmed != true) return false;

    setState(() => _registeringIds.add(ev.id));
    try {
      final res = await VimsApiService.registerForPublicEvent(ev.id);
      widget.onEventRegistered?.call();
      await _loadPublicEvents();
      if (mounted) {
        VimsSonner.success(
          context,
          (res['message'] ?? 'Registered for ${ev.name}!').toString(),
        );
      }
      return true;
    } catch (e) {
      if (mounted) {
        VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
      }
      return false;
    } finally {
      if (mounted) setState(() => _registeringIds.remove(ev.id));
    }
  }

  void _openPublicEventDetail(PublicEventSummary ev) {
    final alreadyRegistered = _isRegisteredFor(ev);
    pushVimsPage<void>(
      context,
      PublicEventDetailPage(
        event: ev,
        isRegistered: alreadyRegistered,
        isAuthenticated: true,
        onRegister: () => _registerForEvent(ev),
        onOpenCommunity: () {
          Navigator.of(context).pop();
          final matched = widget.events.where((e) => e.eventId == ev.id || e.slug == ev.slug).toList();
          setState(() => _subTab = 0);
          if (matched.isNotEmpty) _openEventGroup(matched.first);
        },
      ),
    );
  }

  void _openEventGroup(HistoryEventItem event) {
    setState(() {
      _activeEvent = event;
      _memberFilter = 'all';
      _selectedIndustry = 'All';
      _searchCtrl.clear();
      _members = [];
      _eventAnnouncements = [];
    });
    _loadMembers(event.eventId);
    _loadEventAnnouncements(event.eventId);
  }

  Future<void> _loadEventAnnouncements(String eid) async {
    try {
      final list = await VimsApiService.listEventAnnouncements(eid);
      if (mounted && _activeEvent?.eventId == eid) {
        setState(() => _eventAnnouncements = list);
      }
    } catch (_) {}
  }

  void _closeEventGroup() {
    setState(() {
      _activeEvent = null;
      _searchCtrl.clear();
      _selectedIndustry = 'All';
      _memberFilter = 'all';
    });
  }

  Future<void> _loadMembers(String eid) async {
    setState(() => _loading = true);
    try {
      final list = await VimsApiService.listEventAttendees(eid, q: _searchCtrl.text);
      if (mounted && _activeEvent?.eventId == eid) {
        final sorted = List<DirectoryMember>.from(list)
          ..sort((a, b) {
            int rank(String status) {
              if (status == 'NONE') return 0;
              if (status == 'PENDING') return 1;
              if (status == 'ACCEPTED') return 2;
              return 3;
            }
            return rank(a.connectionStatus).compareTo(rank(b.connectionStatus));
          });
        setState(() => _members = sorted);
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _connect(DirectoryMember m) async {
    final eid = _activeEvent?.eventId;
    if (eid == null) return;
    try {
      await VimsApiService.sendConnectionRequest(m.id, eid);
      if (!mounted) return;
      VimsSonner.show(context, 'Connection request sent to ${m.fullName}!');
      _loadMembers(eid);
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
    }
  }

  int _connectedCountForEvent(HistoryEventItem e) {
    return widget.connections
        .where(
          (c) =>
              c.status == 'ACCEPTED' &&
              c.eventName.trim().toLowerCase() == e.name.trim().toLowerCase(),
        )
        .length;
  }

  void _openProfileSheet(DirectoryMember m) {
    final eventName = _activeEvent?.name ?? '';
    final isLive = _activeEvent?.isLive ?? true;
    final summary = ConnectionSummary(
      id: m.id,
      peerId: m.id,
      fullName: m.fullName,
      designation: m.designation,
      company: m.company,
      phone: m.connectionStatus == 'ACCEPTED' ? m.phone : '',
      email: m.connectionStatus == 'ACCEPTED' ? m.email : '',
      city: m.connectionStatus == 'ACCEPTED' ? m.city : '',
      industry: m.industry,
      eventName: eventName,
      status: m.connectionStatus,
      isIncoming: false,
      isLiveEvent: isLive,
    );
    showConnectionFlashCardPopup(
      context,
      summary,
      onConnect: m.connectionStatus == 'NONE' ? () => _connect(m) : null,
      onChat: m.connectionStatus == 'ACCEPTED'
          ? () => pushVimsPage(
                context,
                VimsPrivateChatPage(
                  peerId: m.id,
                  peerName: m.fullName,
                  peerSubtitle:
                      [m.designation, m.company].where((s) => s.isNotEmpty).join(' · '),
                ),
              )
          : null,
      onOpenFullProfile: () => pushVimsPage(
        context,
        VimsMemberProfilePage(
          fullName: m.fullName,
          initials: m.initials,
          designation: m.designation,
          company: m.company,
          industry: m.industry,
          city: m.city,
          phone: m.phone,
          email: m.email,
          eventName: eventName,
          connectionStatus: m.connectionStatus,
          peerId: m.id,
          onConnect: m.connectionStatus == 'NONE' ? () => _connect(m) : null,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (_activeEvent != null) {
      return _buildEventCommunityDetail(_activeEvent!, isDark);
    }
    return _buildEventCommunitiesHub(isDark);
  }

  // ── VIEW 1: EVENT COMMUNITIES + PUBLIC EVENT DISCOVERY HUB ──
  Widget _buildEventCommunitiesHub(bool isDark) {
    final liveEvents = widget.events.where((e) => e.isLive).toList();
    final pastEvents = widget.events.where((e) => !e.isLive).toList();
    final filteredEvents = widget.events.where((e) {
      if (_eventScope == 'live') return e.isLive;
      if (_eventScope == 'past') return !e.isLive;
      return true;
    }).toList();

    return RefreshIndicator(
      onRefresh: _loadPublicEvents,
      color: VimsColors.gold,
      child: ListView(
        controller: widget.scrollController,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
        children: [
          // Top Segmented Switcher: My Communities | Discover Events
          Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              color: isDark ? Colors.white.withValues(alpha: 0.05) : Colors.white,
              border: Border.all(color: VimsColors.gold.withValues(alpha: 0.22)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: GestureDetector(
                    onTap: () => setState(() => _subTab = 0),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(10),
                        color: _subTab == 0 ? VimsColors.teal : Colors.transparent,
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        'My Communities (${widget.events.length})',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                          color: _subTab == 0 ? Colors.white : VimsColors.mutedDark,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                Expanded(
                  child: GestureDetector(
                    onTap: () {
                      setState(() => _subTab = 1);
                      if (_publicEvents.isEmpty && !_loadingDiscover) _loadPublicEvents();
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(10),
                        color: _subTab == 1 ? VimsColors.teal : Colors.transparent,
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        'Discover Events (${_publicEvents.length})',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                          color: _subTab == 1 ? Colors.white : VimsColors.mutedDark,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          if (_subTab == 1)
            _buildDiscoverEventsCard(isDark)
          else
            VimsGlassCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 38,
                        height: 38,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(12),
                          color: VimsColors.teal.withValues(alpha: 0.16),
                        ),
                        child: const Icon(Icons.groups_rounded, color: VimsColors.tealLight, size: 22),
                      ),
                      const SizedBox(width: 11),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Event Communities',
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                            ),
                            SizedBox(height: 2),
                            Text(
                              'Your live & previous event groups',
                              style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      _scopePill('all', 'All (${widget.events.length})'),
                      const SizedBox(width: 6),
                      _scopePill('live', 'Live (${liveEvents.length})'),
                      const SizedBox(width: 6),
                      _scopePill('past', 'Previous (${pastEvents.length})'),
                    ],
                  ),
                  const SizedBox(height: 14),
                  if (filteredEvents.isEmpty)
                    VimsEmptyStateCard(
                      compact: true,
                      icon: _eventScope == 'past'
                          ? Icons.history_rounded
                          : Icons.groups_rounded,
                      accentColor: _eventScope == 'past' ? VimsColors.gold : VimsColors.tealLight,
                      title: _eventScope == 'past'
                          ? 'No previous event communities yet'
                          : _eventScope == 'live'
                              ? 'No live event right now'
                              : 'No event communities yet',
                      subtitle: _eventScope == 'past'
                          ? 'Events you attend stay archived here so you can always reconnect.'
                          : _eventScope == 'live'
                              ? 'Browse upcoming events or scan an event QR at the venue to check in.'
                              : 'Join your first event to unlock its member directory and live alerts.',
                      actionLabel: _eventScope == 'past' ? 'View All Communities' : 'Discover Events',
                      actionIcon: _eventScope == 'past'
                          ? Icons.grid_view_rounded
                          : Icons.explore_rounded,
                      onAction: _eventScope == 'past'
                          ? () => setState(() => _eventScope = 'all')
                          : () {
                              setState(() => _subTab = 1);
                              if (_publicEvents.isEmpty && !_loadingDiscover) _loadPublicEvents();
                            },
                      secondaryLabel: widget.onGoScan != null && _eventScope != 'past'
                          ? 'Scan Event QR'
                          : null,
                      onSecondary: widget.onGoScan,
                    )
                  else
                    ...filteredEvents.map((e) => _buildCommunityCard(e, isDark)),
                  if (widget.onGoScan != null) ...[
                    const SizedBox(height: 6),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: widget.onGoScan,
                        icon: const Icon(Icons.qr_code_scanner_rounded, size: 17),
                        label: const Text(
                          'Join Another Event via QR',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                          side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.35)),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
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

  Widget _buildDiscoverEventsCard(bool isDark) {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(12),
                  color: VimsColors.gold.withValues(alpha: 0.18),
                ),
                child: const Icon(Icons.explore_rounded, color: VimsColors.gold, size: 22),
              ),
              const SizedBox(width: 11),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Discover Events',
                      style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Browse published upcoming business networking events',
                      style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: _loadPublicEvents,
                tooltip: 'Refresh Events',
                icon: const Icon(Icons.refresh_rounded, size: 20),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _discoverSearchCtrl,
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search_rounded, size: 20),
              hintText: 'Search upcoming events by name, venue, or host…',
              suffixIcon: _discoverQuery.isNotEmpty
                  ? IconButton(
                      onPressed: () {
                        _discoverSearchCtrl.clear();
                        setState(() => _discoverQuery = '');
                        _loadPublicEvents();
                      },
                      icon: const Icon(Icons.close_rounded, size: 18),
                    )
                  : null,
            ),
            onChanged: (v) {
              setState(() => _discoverQuery = v);
              _loadPublicEvents();
            },
          ),
          if (_discoverError != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(12),
                color: VimsColors.rose.withValues(alpha: 0.14),
                border: Border.all(color: VimsColors.rose.withValues(alpha: 0.40)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.error_outline_rounded, size: 18, color: Color(0xFFF43F5E)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      _discoverError!,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  ),
                  TextButton(
                    onPressed: _loadPublicEvents,
                    child: const Text('Retry', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          if (_loadingDiscover && _publicEvents.isEmpty)
            const VimsListSkeleton(count: 3, showAvatar: false, showTrailingPill: true)
          else if (_publicEvents.isEmpty)
            VimsEmptyStateCard(
              compact: true,
              icon: _discoverQuery.isNotEmpty ? Icons.search_off_rounded : Icons.event_busy_rounded,
              accentColor: VimsColors.gold,
              title: _discoverQuery.isNotEmpty
                  ? 'No events matched "$_discoverQuery"'
                  : 'No upcoming events right now',
              subtitle: _discoverQuery.isNotEmpty
                  ? 'Try a different keyword or clear the search to see all published events.'
                  : 'New published events will appear here automatically. Have an event QR? Scan it directly!',
              actionLabel: _discoverQuery.isNotEmpty ? 'Clear Search' : 'Refresh Events',
              actionIcon: Icons.refresh_rounded,
              onAction: () {
                if (_discoverQuery.isNotEmpty) {
                  _discoverSearchCtrl.clear();
                  setState(() => _discoverQuery = '');
                }
                _loadPublicEvents();
              },
              secondaryLabel: widget.onGoScan != null ? 'Scan Event QR' : null,
              onSecondary: widget.onGoScan,
            )
          else
            ..._publicEvents.map(
              (ev) => PublicEventCard(
                event: ev,
                isRegistered: _isRegisteredFor(ev),
                isDark: isDark,
                onTap: () => _openPublicEventDetail(ev),
              ),
            ),
        ],
      ),
    );
  }

  Widget _scopePill(String key, String label) {
    final active = _eventScope == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _eventScope = key),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 6),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            color: active ? VimsColors.navy : Colors.transparent,
            border: Border.all(
              color: active ? VimsColors.navy : VimsColors.gold.withValues(alpha: 0.25),
            ),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w800,
              color: active ? Colors.white : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildCommunityCard(HistoryEventItem e, bool isDark) {
    final connCount = _connectedCountForEvent(e);
    return InkWell(
      onTap: () => _openEventGroup(e),
      borderRadius: BorderRadius.circular(20),
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(15),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          gradient: e.isLive
              ? LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: isDark
                      ? [const Color(0xFF102446), const Color(0xFF0C2F3C)]
                      : [const Color(0xFF0E1F3D), const Color(0xFF133352)],
                )
              : null,
          color: e.isLive ? null : (isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream),
          border: Border.all(
            color: e.isLive
                ? VimsColors.tealLight.withValues(alpha: 0.35)
                : (isDark ? VimsColors.gold.withValues(alpha: 0.18) : VimsColors.sandBorder),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: e.isLive
                        ? VimsColors.emerald.withValues(alpha: 0.22)
                        : VimsColors.gold.withValues(alpha: 0.16),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.circle,
                        size: 7,
                        color: e.isLive ? const Color(0xFF34D399) : VimsColors.gold,
                      ),
                      const SizedBox(width: 5),
                      Text(
                        e.isLive ? 'LIVE COMMUNITY' : 'PREVIOUS EVENT',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.6,
                          color: e.isLive ? const Color(0xFF6EE7B7) : VimsColors.gold,
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(
                  Icons.arrow_forward_ios_rounded,
                  size: 14,
                  color: e.isLive ? Colors.white70 : VimsColors.mutedDark,
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              e.name,
              style: TextStyle(
                fontSize: 15.5,
                fontWeight: FontWeight.w800,
                color: e.isLive ? Colors.white : null,
              ),
            ),
            if (e.venue.isNotEmpty) ...[
              const SizedBox(height: 3),
              Row(
                children: [
                  Icon(
                    Icons.location_on_outlined,
                    size: 13,
                    color: e.isLive ? Colors.white70 : VimsColors.mutedDark,
                  ),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      e.venue,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 11.5,
                        color: e.isLive ? Colors.white70 : VimsColors.mutedDark,
                      ),
                    ),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 12),
            Row(
              children: [
                _statBadge(
                  Icons.people_outline_rounded,
                  '${e.memberCount} Members',
                  e.isLive ? Colors.white.withValues(alpha: 0.14) : VimsColors.navy.withValues(alpha: 0.12),
                  e.isLive ? Colors.white : (isDark ? VimsColors.sand : VimsColors.navy),
                ),
                const SizedBox(width: 8),
                _statBadge(
                  Icons.check_circle_outline_rounded,
                  '$connCount Connected',
                  VimsColors.emerald.withValues(alpha: 0.18),
                  e.isLive ? const Color(0xFF6EE7B7) : VimsColors.emerald,
                ),
                const Spacer(),
                Text(
                  'Open →',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: e.isLive ? VimsColors.tealLight : VimsColors.teal,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _statBadge(IconData icon, String text, Color bg, Color fg) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: fg),
          const SizedBox(width: 5),
          Text(
            text,
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: fg),
          ),
        ],
      ),
    );
  }

  // ── VIEW 2: INSIDE AN EVENT COMMUNITY (MEMBERS + CONNECTED PROFILES) ──
  Widget _buildEventCommunityDetail(HistoryEventItem event, bool isDark) {
    final connectedCount = _members.where((m) => m.isConnected).length;
    final discoverCount = _members.length - connectedCount;

    final industries = <String>{'All'};
    for (final m in _members) {
      if (m.industry.trim().isNotEmpty) industries.add(m.industry.trim());
    }

    final visibleMembers = _members.where((m) {
      if (_memberFilter == 'discover' && m.isConnected) return false;
      if (_memberFilter == 'connected' && !m.isConnected) return false;
      if (_selectedIndustry != 'All' && m.industry.trim() != _selectedIndustry) return false;
      return true;
    }).toList();

    return RefreshIndicator(
      onRefresh: () => _loadMembers(event.eventId),
      color: VimsColors.gold,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 96),
        children: [
          // Back to Event Communities Hub
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: _closeEventGroup,
              icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 15),
              label: const Text(
                'All Event Communities',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
              ),
              style: TextButton.styleFrom(
                foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              ),
            ),
          ),
          const SizedBox(height: 4),

          // Event Community Hero Banner
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(22),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
              ),
              border: Border.all(color: VimsColors.sand.withValues(alpha: 0.24)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: Colors.white.withValues(alpha: 0.12),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.circle,
                        size: 7,
                        color: event.isLive ? const Color(0xFF34D399) : VimsColors.gold,
                      ),
                      const SizedBox(width: 5),
                      Text(
                        event.isLive ? 'LIVE EVENT GROUP' : 'PREVIOUS EVENT GROUP',
                        style: const TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 0.7,
                          color: VimsColors.sand,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  event.name,
                  style: const TextStyle(
                    fontSize: 16.5,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
                if (event.venue.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text(
                    event.venue,
                    style: const TextStyle(fontSize: 11.5, color: Colors.white70),
                  ),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          color: Colors.white.withValues(alpha: 0.10),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${_members.isEmpty ? event.memberCount : _members.length}',
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                color: VimsColors.sand,
                              ),
                            ),
                            const Text(
                              'MEMBERS',
                              style: TextStyle(fontSize: 9.5, color: Colors.white70),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          color: Colors.white.withValues(alpha: 0.10),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '$connectedCount',
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                color: VimsColors.tealLight,
                              ),
                            ),
                            const Text(
                              'CONNECTED',
                              style: TextStyle(fontSize: 9.5, color: Colors.white70),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          if (_eventAnnouncements.isNotEmpty) ...[
            VimsGlassCard(
              radius: 20,
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.campaign_rounded, size: 16, color: VimsColors.tealLight),
                      const SizedBox(width: 6),
                      Text(
                        'Event Announcements (${_eventAnnouncements.length})',
                        style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w800,
                          color: VimsColors.tealLight,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  ..._eventAnnouncements.take(3).map(
                        (a) => Container(
                          width: double.infinity,
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(12),
                            color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                (a['title'] ?? '').toString(),
                                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                              ),
                              if ((a['body'] ?? '').toString().isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 2),
                                  child: Text(
                                    (a['body'] ?? '').toString(),
                                    style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],

          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: _searchCtrl,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search_rounded, size: 20),
                    hintText: 'Search members by name, company, or industry…',
                  ),
                  onChanged: (_) => _loadMembers(event.eventId),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    _memberFilterChip('all', 'All (${_members.length})'),
                    const SizedBox(width: 6),
                    _memberFilterChip('discover', 'To Connect ($discoverCount)'),
                    const SizedBox(width: 6),
                    _memberFilterChip('connected', 'Connected ($connectedCount)'),
                  ],
                ),
                if (industries.length > 2) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: industries.map((ind) {
                      final active = _selectedIndustry == ind;
                      return ChoiceChip(
                        label: Text(
                          ind,
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: active ? Colors.white : null,
                          ),
                        ),
                        selected: active,
                        selectedColor: VimsColors.teal,
                        onSelected: (_) => setState(() => _selectedIndustry = ind),
                      );
                    }).toList(),
                  ),
                ],
                const SizedBox(height: 14),
                if (_loading)
                  const VimsListSkeleton(count: 4, showAvatar: true, showTrailingPill: true)
                else if (visibleMembers.isEmpty)
                  VimsEmptyStateCard(
                    compact: true,
                    icon: _memberFilter == 'discover'
                        ? Icons.verified_rounded
                        : Icons.people_outline_rounded,
                    accentColor: _memberFilter == 'discover' ? VimsColors.emerald : VimsColors.gold,
                    title: _memberFilter == 'discover'
                        ? 'You connected with everyone here!'
                        : _memberFilter == 'connected'
                            ? 'No connected members yet'
                            : 'No matching members found',
                    subtitle: _memberFilter == 'discover'
                        ? 'Switch to All or Connected to view profiles and start chatting.'
                        : _memberFilter == 'connected'
                            ? 'Tap "To Connect" to discover attendees in this event and send requests.'
                            : 'Try clearing your search or industry filter to see all attendees.',
                    actionLabel: _memberFilter == 'connected'
                        ? 'Show People To Connect'
                        : 'Show All Members',
                    actionIcon: Icons.groups_rounded,
                    onAction: () {
                      _searchCtrl.clear();
                      setState(() {
                        _memberFilter = _memberFilter == 'connected' ? 'discover' : 'all';
                        _selectedIndustry = 'All';
                      });
                      _loadMembers(event.eventId);
                    },
                  )
                else
                  ...visibleMembers.map((m) => _buildMemberCard(m, isDark)),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _memberFilterChip(String key, String label) {
    final active = _memberFilter == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _memberFilter = key),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            color: active ? VimsColors.navy : Colors.transparent,
            border: Border.all(
              color: active ? VimsColors.navy : VimsColors.gold.withValues(alpha: 0.25),
            ),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: active ? Colors.white : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildMemberCard(DirectoryMember m, bool isDark) {
    final isConnected = m.isConnected;
    return InkWell(
      onTap: () => _openProfileSheet(m),
      borderRadius: BorderRadius.circular(16),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
          border: Border.all(
            color: isConnected
                ? VimsColors.emerald.withValues(alpha: 0.35)
                : (isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder),
          ),
        ),
        child: Row(
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                CircleAvatar(
                  radius: 21,
                  backgroundColor: isConnected ? VimsColors.teal : VimsColors.navy,
                  child: Text(
                    m.initials,
                    style: const TextStyle(
                      color: VimsColors.sand,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                if (isConnected)
                  Positioned(
                    right: -2,
                    bottom: -2,
                    child: Container(
                      width: 15,
                      height: 15,
                      decoration: BoxDecoration(
                        color: VimsColors.emerald,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: isDark ? VimsColors.slateCardTop : Colors.white,
                          width: 1.5,
                        ),
                      ),
                      child: const Icon(Icons.check, size: 9, color: Colors.white),
                    ),
                  ),
              ],
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          m.fullName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                        ),
                      ),
                      if (isConnected) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            color: VimsColors.emerald.withValues(alpha: 0.16),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: const Text(
                            'Connected',
                            style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: VimsColors.emerald,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  if (m.designation.isNotEmpty || m.company.isNotEmpty)
                    Text(
                      [m.designation, m.company].where((s) => s.isNotEmpty).join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                    ),
                  // Privacy rule: Industry, City, Phone & Email unlock ONLY after request is ACCEPTED
                  if (isConnected && (m.industry.isNotEmpty || m.city.isNotEmpty))
                    Text(
                      [m.industry, m.city].where((s) => s.isNotEmpty).join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                    ),
                  if (isConnected && (m.phone.isNotEmpty || m.email.isNotEmpty))
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text(
                        [m.phone, m.email].where((s) => s.isNotEmpty).join(' · '),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                          color: VimsColors.tealLight,
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            if (m.connectionStatus == 'NONE')
              ElevatedButton(
                onPressed: () => _connect(m),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                child: const Text(
                  'Connect',
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              )
            else if (isConnected)
              OutlinedButton(
                onPressed: () => _openProfileSheet(m),
                style: OutlinedButton.styleFrom(
                  foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                  side: BorderSide(color: VimsColors.emerald.withValues(alpha: 0.45)),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                child: const Text(
                  'Profile',
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              )
            else
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(
                  color: VimsColors.amber.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  m.connectionStatus,
                  style: const TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.amber,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

String formatPublicEventDate(String raw) {
  final dt = DateTime.tryParse(raw.trim());
  if (dt == null) return raw.trim().isEmpty ? 'Date TBA' : raw.trim();
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  final hh = dt.hour.toString().padLeft(2, '0');
  final mm = dt.minute.toString().padLeft(2, '0');
  return '${dt.day.toString().padLeft(2, '0')} ${months[dt.month - 1]} ${dt.year} · $hh:$mm';
}

/// Reusable VIMS Public Event Discovery Card
class PublicEventCard extends StatelessWidget {
  final PublicEventSummary event;
  final bool isRegistered;
  final bool isDark;
  final VoidCallback onTap;

  const PublicEventCard({
    super.key,
    required this.event,
    required this.isRegistered,
    required this.isDark,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final badgeText = isRegistered
        ? 'REGISTERED'
        : event.isFull
            ? 'FULL'
            : 'OPEN';
    final badgeColor = isRegistered
        ? VimsColors.emerald
        : event.isFull
            ? const Color(0xFFF43F5E)
            : VimsColors.tealLight;

    final capacityLabel = event.capacity != null
        ? (event.isFull
            ? 'Full (${event.attendeeCount}/${event.capacity})'
            : '${event.spotsRemaining} spots left')
        : '${event.attendeeCount} registered';

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(18),
          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
          border: Border.all(
            color: isRegistered
                ? VimsColors.emerald.withValues(alpha: 0.42)
                : VimsColors.gold.withValues(alpha: 0.22),
          ),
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
                    color: badgeColor.withValues(alpha: 0.16),
                  ),
                  child: Text(
                    badgeText,
                    style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: badgeColor),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    formatPublicEventDate(event.startAt),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                  ),
                ),
                const Icon(Icons.chevron_right_rounded, size: 18, color: VimsColors.gold),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              event.name,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
            ),
            if (event.description.isNotEmpty) ...[
              const SizedBox(height: 3),
              Text(
                event.description,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark),
              ),
            ],
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(Icons.location_on_outlined, size: 14, color: VimsColors.tealLight),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    event.venue,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    event.organisation.isNotEmpty
                        ? 'Hosted by ${event.organisation}'
                        : 'Hosted by ${event.organiserName}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11, color: VimsColors.sand),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  capacityLabel,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: event.isFull ? const Color(0xFFF43F5E) : VimsColors.tealLight,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// Full-page Public Event Detail & Registration Screen
class PublicEventDetailPage extends StatefulWidget {
  final PublicEventSummary event;
  final bool isRegistered;
  final bool isAuthenticated;
  final Future<bool> Function()? onRegister;
  final VoidCallback? onOpenCommunity;
  final ValueChanged<String>? onStartOtpCheckIn;

  const PublicEventDetailPage({
    super.key,
    required this.event,
    required this.isRegistered,
    required this.isAuthenticated,
    this.onRegister,
    this.onOpenCommunity,
    this.onStartOtpCheckIn,
  });

  @override
  State<PublicEventDetailPage> createState() => _PublicEventDetailPageState();
}

class _PublicEventDetailPageState extends State<PublicEventDetailPage> {
  late bool _registered;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _registered = widget.isRegistered;
  }

  Future<void> _handleRegister() async {
    if (_busy || _registered || widget.event.isFull || widget.onRegister == null) return;
    setState(() => _busy = true);
    try {
      final ok = await widget.onRegister!();
      if (ok && mounted) {
        setState(() => _registered = true);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ev = widget.event;
    final hasExternalLink =
        (ev.registrationUrl ?? '').trim().startsWith('http://') ||
            (ev.registrationUrl ?? '').trim().startsWith('https://');
    final availabilityText = ev.capacity != null
        ? (ev.isFull
            ? 'Full (${ev.attendeeCount} / ${ev.capacity} registered)'
            : '${ev.spotsRemaining} of ${ev.capacity} spots available (${ev.attendeeCount} registered)')
        : '${ev.attendeeCount} attendees registered · Open capacity';

    return VimsFullPageScaffold(
      title: 'Event Details',
      subtitle: ev.organisation.isNotEmpty ? ev.organisation : ev.organiserName,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(24),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
              ),
              border: Border.all(color: VimsColors.gold.withValues(alpha: 0.30)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3.5),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: _registered
                        ? VimsColors.emerald.withValues(alpha: 0.24)
                        : ev.isFull
                            ? VimsColors.rose.withValues(alpha: 0.24)
                            : VimsColors.teal.withValues(alpha: 0.28),
                  ),
                  child: Text(
                    _registered
                        ? 'ALREADY REGISTERED'
                        : ev.isFull
                            ? 'EVENT FULL'
                            : 'UPCOMING PUBLISHED EVENT',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.5,
                      color: _registered
                          ? const Color(0xFF6EE7B7)
                          : ev.isFull
                              ? const Color(0xFFFB7185)
                              : VimsColors.sand,
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  ev.name,
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Organised by ${ev.organiserName}${ev.organisation.isNotEmpty ? ' · ${ev.organisation}' : ''}',
                  style: const TextStyle(fontSize: 12.5, color: VimsColors.sand),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Schedule & Venue',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                _metaRow(Icons.calendar_today_rounded, 'Starts', formatPublicEventDate(ev.startAt)),
                _metaRow(Icons.event_available_rounded, 'Ends', formatPublicEventDate(ev.endAt)),
                _metaRow(Icons.location_on_outlined, 'Venue', ev.venue),
                _metaRow(Icons.people_outline_rounded, 'Availability', availabilityText),
                if (ev.description.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  const Text('About Event',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  Text(
                    ev.description,
                    style: const TextStyle(fontSize: 13, height: 1.4, color: VimsColors.mutedDark),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_registered) ...[
                  const Text(
                    'You are registered for this event. Duplicate registration is disabled.',
                    style: TextStyle(fontSize: 12.5, color: VimsColors.emerald, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton.icon(
                    onPressed: widget.onOpenCommunity,
                    icon: const Icon(Icons.groups_rounded, size: 18),
                    label: const Text('Open Event Community →',
                        style: TextStyle(fontWeight: FontWeight.w800)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ] else if (ev.isFull) ...[
                  const Text(
                    'This event has reached maximum capacity and is no longer accepting new registrations.',
                    style: TextStyle(fontSize: 12.5, color: Color(0xFFFB7185), fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  const ElevatedButton(
                    onPressed: null,
                    child: Text('Registration Full', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ] else if (widget.isAuthenticated) ...[
                  ElevatedButton.icon(
                    onPressed: _busy ? null : _handleRegister,
                    icon: const Icon(Icons.how_to_reg_rounded, size: 18),
                    label: Text(
                      _busy ? 'Registering…' : 'Register for Event →',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ] else ...[
                  ElevatedButton.icon(
                    onPressed: widget.onStartOtpCheckIn == null
                        ? null
                        : () => widget.onStartOtpCheckIn!(ev.slug),
                    icon: const Icon(Icons.verified_user_outlined, size: 18),
                    label: const Text(
                      'Register / Check In with OTP →',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.gold,
                      foregroundColor: VimsColors.midnight,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ],
                if (hasExternalLink) ...[
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () => openExternalUrl(ev.registrationUrl!.trim()),
                    icon: const Icon(Icons.open_in_new_rounded, size: 16),
                    label: const Text(
                      'Open External Registration Form',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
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

  Widget _metaRow(IconData icon, String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 16, color: VimsColors.tealLight),
          const SizedBox(width: 8),
          SizedBox(
            width: 86,
            child: Text(
              label,
              style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark, fontWeight: FontWeight.w600),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}

/// Standalone Public Events Browser for unauthenticated visitors from Check-In
class PublicEventsBrowserPage extends StatefulWidget {
  final ValueChanged<String> onSelectEventSlug;

  const PublicEventsBrowserPage({super.key, required this.onSelectEventSlug});

  @override
  State<PublicEventsBrowserPage> createState() => _PublicEventsBrowserPageState();
}

class _PublicEventsBrowserPageState extends State<PublicEventsBrowserPage> {
  final _searchCtrl = TextEditingController();
  String _query = '';
  bool _loading = true;
  String? _error;
  List<PublicEventSummary> _events = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await VimsApiService.listPublicEvents(search: _query);
      if (mounted) setState(() => _events = list);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return VimsFullPageScaffold(
      title: 'Discover Events',
      subtitle: 'Published upcoming VIMS events',
      body: RefreshIndicator(
        onRefresh: _load,
        color: VimsColors.gold,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 36),
          children: [
            VimsGlassCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: _searchCtrl,
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search_rounded, size: 20),
                      hintText: 'Search upcoming events…',
                    ),
                    onChanged: (v) {
                      setState(() => _query = v);
                      _load();
                    },
                  ),
                  const SizedBox(height: 14),
                  if (_loading && _events.isEmpty)
                    const VimsListSkeleton(count: 3, showAvatar: false, showTrailingPill: true)
                  else if (_error != null)
                    VimsEmptyStateCard(
                      compact: true,
                      icon: Icons.wifi_off_rounded,
                      accentColor: const Color(0xFFF43F5E),
                      title: 'Could not load events',
                      subtitle: _error!,
                      actionLabel: 'Retry',
                      actionIcon: Icons.refresh_rounded,
                      onAction: _load,
                    )
                  else if (_events.isEmpty)
                    VimsEmptyStateCard(
                      compact: true,
                      icon: Icons.event_available_rounded,
                      accentColor: VimsColors.gold,
                      title: 'No upcoming published events',
                      subtitle: _query.isNotEmpty
                          ? 'No events matched "$_query". Try clearing your search.'
                          : 'Check back soon or ask your event organiser for their QR code.',
                      actionLabel: _query.isNotEmpty ? 'Clear Search' : 'Refresh',
                      actionIcon: Icons.refresh_rounded,
                      onAction: () {
                        if (_query.isNotEmpty) {
                          _searchCtrl.clear();
                          setState(() => _query = '');
                        }
                        _load();
                      },
                    )
                  else
                    ..._events.map(
                      (ev) => PublicEventCard(
                        event: ev,
                        isRegistered: false,
                        isDark: isDark,
                        onTap: () {
                          pushVimsPage<void>(
                            context,
                            PublicEventDetailPage(
                              event: ev,
                              isRegistered: false,
                              isAuthenticated: false,
                              onStartOtpCheckIn: (slug) {
                                Navigator.of(context).pop();
                                Navigator.of(context).pop();
                                widget.onSelectEventSlug(slug);
                              },
                            ),
                          );
                        },
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

