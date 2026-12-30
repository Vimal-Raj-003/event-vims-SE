import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_theme.dart';

/// "Events" â€” Event Communities / Groups (Live & Previous) -> Tap any event to browse all members & connected profiles
class AttendeeConnectView extends StatefulWidget {
  final List<HistoryEventItem> events;
  final List<ConnectionSummary> connections;
  final VoidCallback? onGoScan;

  const AttendeeConnectView({
    super.key,
    required this.events,
    this.connections = const [],
    this.onGoScan,
  });

  @override
  State<AttendeeConnectView> createState() => _AttendeeConnectViewState();
}

class _AttendeeConnectViewState extends State<AttendeeConnectView> {
  // Community list state
  String _eventScope = 'all'; // all | live | past
  HistoryEventItem? _activeEvent;

  // Inside selected event group state
  String _memberFilter = 'all'; // all | discover | connected
  String _selectedIndustry = 'All';
  final _searchCtrl = TextEditingController();
  bool _loading = false;
  List<DirectoryMember> _members = [];

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _openEventGroup(HistoryEventItem event) {
    setState(() {
      _activeEvent = event;
      _memberFilter = 'all';
      _selectedIndustry = 'All';
      _searchCtrl.clear();
      _members = [];
    });
    _loadMembers(event.eventId);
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
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Connection request sent to ${m.fullName}!')),
      );
      _loadMembers(eid);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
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
    pushVimsPage(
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

  // â”€â”€ VIEW 1: EVENT COMMUNITIES / GROUPS HUB (LIVE + PREVIOUS) â”€â”€
  Widget _buildEventCommunitiesHub(bool isDark) {
    final liveEvents = widget.events.where((e) => e.isLive).toList();
    final pastEvents = widget.events.where((e) => !e.isLive).toList();
    final filteredEvents = widget.events.where((e) {
      if (_eventScope == 'live') return e.isLive;
      if (_eventScope == 'past') return !e.isLive;
      return true;
    }).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
      children: [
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
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 20),
                  child: Center(
                    child: Text(
                      _eventScope == 'past'
                          ? 'No previous event communities yet. Events you attend will stay here forever!'
                          : _eventScope == 'live'
                              ? 'No live event right now. Scan an event QR to join!'
                              : 'You have not joined any event community yet.',
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                    ),
                  ),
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
                  'Open â†’',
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

  // â”€â”€ VIEW 2: INSIDE AN EVENT COMMUNITY (MEMBERS + CONNECTED PROFILES) â”€â”€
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
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 118),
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

          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: _searchCtrl,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search_rounded, size: 20),
                    hintText: 'Search members by name, company, or industryâ€¦',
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
                  const SizedBox(height: 10),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: industries.map((ind) {
                        final active = _selectedIndustry == ind;
                        return Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ChoiceChip(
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
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                if (_loading)
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Center(child: CircularProgressIndicator(color: VimsColors.gold)),
                  )
                else if (visibleMembers.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    child: Center(
                      child: Text(
                        _memberFilter == 'discover'
                            ? 'You have already connected with everyone in this event! Switch to "All" or "Connected" to view their profiles.'
                            : _memberFilter == 'connected'
                                ? 'No connected members in this event yet.'
                                : 'No matching members in this community.',
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                      ),
                    ),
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
                      [m.designation, m.company].where((s) => s.isNotEmpty).join(' Â· '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                    ),
                  // Privacy rule: Industry, City, Phone & Email unlock ONLY after request is ACCEPTED
                  if (isConnected && (m.industry.isNotEmpty || m.city.isNotEmpty))
                    Text(
                      [m.industry, m.city].where((s) => s.isNotEmpty).join(' Â· '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                    ),
                  if (isConnected && (m.phone.isNotEmpty || m.email.isNotEmpty))
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text(
                        [m.phone, m.email].where((s) => s.isNotEmpty).join(' Â· '),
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

