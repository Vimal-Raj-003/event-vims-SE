import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../../data/services/vims_excel_export.dart';
import '../../core/vims_flash_cards.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_skeletons.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';

class _SuggestedPerson {
  final DirectoryMember member;
  final String eventId;
  final String eventName;
  final bool isLiveEvent;

  const _SuggestedPerson({
    required this.member,
    required this.eventId,
    required this.eventName,
    required this.isLiveEvent,
  });
}

/// "Connected People" — Accepted Connections, Incoming Requests (Accept & Decline),
/// Outgoing Sent Requests, and Live Suggested Connections from your Event Communities.
class AttendeeConnectedView extends StatefulWidget {
  final List<HistoryEventItem> events;
  final VoidCallback? onConnectionsChanged;
  final VoidCallback? onGoEvents;
  final VoidCallback? onGoDiscover;
  final VoidCallback? onGoScan;
  final List<ConnectionSummary>? initialConnectionsForTest;
  final Future<void> Function(String connectionId, String action)? respondOverrideForTest;
  final ScrollController? scrollController;

  const AttendeeConnectedView({
    super.key,
    this.events = const [],
    this.onConnectionsChanged,
    this.onGoEvents,
    this.onGoDiscover,
    this.onGoScan,
    this.initialConnectionsForTest,
    this.respondOverrideForTest,
    this.scrollController,
  });

  @override
  State<AttendeeConnectedView> createState() => _AttendeeConnectedViewState();
}

class _AttendeeConnectedViewState extends State<AttendeeConnectedView> {
  final _searchCtrl = TextEditingController();
  String _query = '';
  String _section = 'connected'; // connected | incoming | sent
  String _domainFilter = 'ALL';
  String _deptFilter = 'ALL';
  bool _loading = true;
  bool _loadingSuggestions = false;
  String? _loadError;
  List<ConnectionSummary> _items = [];
  List<_SuggestedPerson> _suggestions = [];
  final Set<String> _processingIds = <String>{};
  final Set<String> _connectingSuggestionIds = <String>{};
  final Set<String> _sentSuggestionIds = <String>{};

  @override
  void initState() {
    super.initState();
    if (widget.initialConnectionsForTest != null) {
      _items = List<ConnectionSummary>.from(widget.initialConnectionsForTest!);
      _loading = false;
      final hasIncoming = _items.any((c) => c.status == 'PENDING' && c.isIncoming);
      final hasConnected = _items.any((c) => c.status == 'ACCEPTED');
      if (hasIncoming && !hasConnected) _section = 'incoming';
    } else {
      _load();
    }
  }

  @override
  void didUpdateWidget(covariant AttendeeConnectedView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialConnectionsForTest == null &&
        widget.events.length != oldWidget.events.length) {
      _loadSuggestions();
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final list = await VimsApiService.listConnections();
      if (!mounted) return;
      setState(() {
        _items = list;
        _loadError = null;
      });
    } catch (e) {
      if (mounted) {
        setState(() => _loadError = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
    if (mounted && widget.initialConnectionsForTest == null) {
      await _loadSuggestions();
    }
  }

  Future<void> _loadSuggestions() async {
    if (widget.initialConnectionsForTest != null) return;
    if (mounted) setState(() => _loadingSuggestions = true);
    try {
      List<HistoryEventItem> sourceEvents = List<HistoryEventItem>.from(widget.events);
      if (sourceEvents.isEmpty) {
        try {
          final history = await VimsApiService.getMyHistory();
          sourceEvents = List<HistoryEventItem>.from(history.events);
        } catch (_) {}
      }
      if (sourceEvents.isEmpty) {
        if (mounted) {
          setState(() {
            _suggestions = [];
            _loadingSuggestions = false;
          });
        }
        return;
      }

      // Prioritize live events first so suggestions feel immediately relevant
      sourceEvents.sort((a, b) => (b.isLive ? 1 : 0).compareTo(a.isLive ? 1 : 0));
      final targetEvents = sourceEvents.take(4).toList();

      final results = await Future.wait(
        targetEvents.map(
          (ev) => VimsApiService.listEventAttendees(ev.eventId)
              .then((members) => MapEntry(ev, members))
              .catchError((_) => MapEntry(ev, <DirectoryMember>[])),
        ),
      );

      final existingPeerIds = _items
          .where((c) => c.status == 'ACCEPTED' || c.status == 'PENDING')
          .map((c) => c.peerId)
          .toSet();
      final seenIds = <String>{};
      final out = <_SuggestedPerson>[];

      for (final entry in results) {
        final ev = entry.key;
        for (final m in entry.value) {
          if (m.id.isEmpty || seenIds.contains(m.id)) continue;
          if (m.connectionStatus != 'NONE') continue;
          if (existingPeerIds.contains(m.id)) continue;
          seenIds.add(m.id);
          out.add(
            _SuggestedPerson(
              member: m,
              eventId: ev.eventId,
              eventName: ev.name,
              isLiveEvent: ev.isLive,
            ),
          );
        }
      }

      if (!mounted) return;
      setState(() => _suggestions = out);
    } finally {
      if (mounted) setState(() => _loadingSuggestions = false);
    }
  }

  Future<void> _connectSuggestion(_SuggestedPerson s) async {
    final id = s.member.id;
    if (_connectingSuggestionIds.contains(id) || _sentSuggestionIds.contains(id)) return;
    setState(() => _connectingSuggestionIds.add(id));
    try {
      await VimsApiService.sendConnectionRequest(id, s.eventId);
      if (!mounted) return;
      setState(() {
        _sentSuggestionIds.add(id);
      });
      VimsSonner.success(context, 'Connection request sent to ${s.member.fullName}!');
      widget.onConnectionsChanged?.call();
      await _load();
    } catch (e) {
      if (!mounted) return;
      VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _connectingSuggestionIds.remove(id));
    }
  }

  void _openSuggestionFlashCard(_SuggestedPerson s) {
    final m = s.member;
    final alreadySent = _sentSuggestionIds.contains(m.id);
    final summary = ConnectionSummary(
      id: m.id,
      peerId: m.id,
      fullName: m.fullName,
      designation: m.designation,
      company: m.company,
      phone: '',
      email: '',
      city: '',
      industry: m.industry,
      eventName: s.eventName,
      status: alreadySent ? 'PENDING' : 'NONE',
      isIncoming: false,
      isLiveEvent: s.isLiveEvent,
    );
    showConnectionFlashCardPopup(
      context,
      summary,
      onConnect: alreadySent ? null : () => _connectSuggestion(s),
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
          eventName: s.eventName,
          connectionStatus: alreadySent ? 'PENDING' : 'NONE',
          peerId: m.id,
          onConnect: alreadySent ? null : () => _connectSuggestion(s),
        ),
      ),
    );
  }

  Future<void> _respond(ConnectionSummary c, String action) async {
    if (_processingIds.contains(c.id)) return;

    if (action == 'decline') {
      final confirmed = await showVimsConfirmPopup(
        context: context,
        title: 'Decline Connection Request?',
        message:
            'Decline the connection request from ${c.fullName}? Your contact details will remain private.',
        confirmLabel: 'Decline Request',
        accentColor: VimsColors.rose,
        icon: Icons.person_remove_outlined,
      );
      if (confirmed != true) return;
    } else if (action == 'withdraw') {
      final confirmed = await showVimsConfirmPopup(
        context: context,
        title: 'Withdraw Connection Request?',
        message: 'Withdraw your pending connection request sent to ${c.fullName}?',
        confirmLabel: 'Withdraw Request',
        cancelLabel: 'Keep Pending',
        accentColor: VimsColors.amber,
        confirmTextColor: VimsColors.midnight,
        icon: Icons.undo_rounded,
      );
      if (confirmed != true) return;
    }

    setState(() => _processingIds.add(c.id));
    try {
      if (widget.respondOverrideForTest != null) {
        await widget.respondOverrideForTest!(c.id, action);
        if (mounted) {
          final nextStatus = action == 'accept'
              ? 'ACCEPTED'
              : action == 'decline'
                  ? 'DECLINED'
                  : 'WITHDRAWN';
          setState(() {
            _items = _items
                .map((item) => item.id == c.id
                    ? ConnectionSummary(
                        id: item.id,
                        peerId: item.peerId,
                        fullName: item.fullName,
                        designation: item.designation,
                        company: item.company,
                        phone: nextStatus == 'ACCEPTED' ? item.phone : '',
                        email: nextStatus == 'ACCEPTED' ? item.email : '',
                        city: nextStatus == 'ACCEPTED' ? item.city : '',
                        industry: nextStatus == 'ACCEPTED' ? item.industry : '',
                        eventName: item.eventName,
                        status: nextStatus,
                        isIncoming: item.isIncoming,
                        isLiveEvent: item.isLiveEvent,
                      )
                    : item)
                .toList();
          });
        }
      } else {
        await VimsApiService.respondConnection(c.id, action);
        await _load();
      }
      widget.onConnectionsChanged?.call();
      if (!mounted) return;
      final message = action == 'accept'
          ? 'Connected with ${c.fullName}!'
          : action == 'decline'
              ? 'Declined connection request from ${c.fullName}.'
              : 'Withdrew connection request to ${c.fullName}.';
      VimsSonner.show(
        context,
        message,
        tone: action == 'accept' ? SonnerTone.success : SonnerTone.warning,
      );
    } catch (e) {
      if (!mounted) return;
      VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _processingIds.remove(c.id));
    }
  }

  void _openChat(ConnectionSummary peer) {
    if (peer.status != 'ACCEPTED') return;
    pushVimsPage(
      context,
      VimsPrivateChatPage(
        peerId: peer.peerId,
        peerName: peer.fullName,
        peerSubtitle: [peer.designation, peer.company].where((s) => s.isNotEmpty).join(' · '),
      ),
    );
  }

  void _openConnectedProfile(ConnectionSummary c) {
    if (c.status != 'ACCEPTED') return;
    pushVimsPage(
      context,
      VimsMemberProfilePage(
        fullName: c.fullName,
        initials: c.initials,
        designation: c.designation,
        company: c.company,
        industry: c.industry,
        city: c.city,
        phone: c.phone,
        email: c.email,
        eventName: c.eventName,
        connectionStatus: 'ACCEPTED',
        peerId: c.peerId,
      ),
    );
  }

  bool _matchesQuery(ConnectionSummary c) {
    final q = _query.trim().toLowerCase();
    if (q.isEmpty) return true;
    return c.fullName.toLowerCase().contains(q) ||
        c.company.toLowerCase().contains(q) ||
        c.designation.toLowerCase().contains(q) ||
        c.eventName.toLowerCase().contains(q);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final connectedList = _items.where((c) => c.status == 'ACCEPTED').toList();
    final incomingList = _items.where((c) => c.status == 'PENDING' && c.isIncoming).toList();
    final sentList = _items.where((c) => !c.isIncoming).toList();

    final domains = connectedList
        .map((c) => c.industry.trim())
        .where((s) => s.isNotEmpty)
        .toSet()
        .toList()
      ..sort();
    final depts = connectedList
        .map((c) => c.designation.trim())
        .where((s) => s.isNotEmpty)
        .toSet()
        .toList()
      ..sort();
    final safeDomain =
        (_domainFilter == 'ALL' || domains.contains(_domainFilter))
            ? _domainFilter
            : 'ALL';
    final safeDept =
        (_deptFilter == 'ALL' || depts.contains(_deptFilter))
            ? _deptFilter
            : 'ALL';

    final activeSource = _section == 'incoming'
        ? incomingList
        : _section == 'sent'
            ? sentList
            : connectedList;
    final filtered = activeSource.where((c) {
      if (_section == 'connected') {
        if (safeDomain != 'ALL' && c.industry.trim() != safeDomain) return false;
        if (safeDept != 'ALL' && c.designation.trim() != safeDept) return false;
      }
      return _matchesQuery(c);
    }).toList();

    return RefreshIndicator(
      onRefresh: _load,
      color: VimsColors.gold,
      child: ListView(
        controller: widget.scrollController,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
        children: [
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Connections',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    _sectionPill('connected', 'Connected (${connectedList.length})'),
                    const SizedBox(width: 6),
                    _sectionPill(
                      'incoming',
                      'Requests (${incomingList.length})',
                      highlight: incomingList.isNotEmpty,
                    ),
                    const SizedBox(width: 6),
                    _sectionPill('sent', 'Sent (${sentList.length})'),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _searchCtrl,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search_rounded, size: 20),
                    hintText: 'Search...',
                    suffixIcon: _query.isNotEmpty
                        ? IconButton(
                            onPressed: () {
                              _searchCtrl.clear();
                              setState(() => _query = '');
                            },
                            icon: const Icon(Icons.close_rounded, size: 18),
                          )
                        : null,
                  ),
                  onChanged: (v) => setState(() => _query = v),
                ),
                if (_section == 'connected' && connectedList.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  if (domains.isNotEmpty || depts.isNotEmpty) ...[
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            key: ValueKey('att_dom_${domains.length}_$safeDomain'),
                            initialValue: safeDomain,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'Domain / Industry',
                              contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                            ),
                            items: [
                              const DropdownMenuItem(
                                  value: 'ALL',
                                  child: Text('All Domains', overflow: TextOverflow.ellipsis)),
                              ...domains.map((d) => DropdownMenuItem(
                                  value: d, child: Text(d, overflow: TextOverflow.ellipsis))),
                            ],
                            onChanged: (v) => setState(() => _domainFilter = v ?? 'ALL'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            key: ValueKey('att_dept_${depts.length}_$safeDept'),
                            initialValue: safeDept,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'Department / Role',
                              contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                            ),
                            items: [
                              const DropdownMenuItem(
                                  value: 'ALL',
                                  child: Text('All Roles', overflow: TextOverflow.ellipsis)),
                              ...depts.map((d) => DropdownMenuItem(
                                  value: d, child: Text(d, overflow: TextOverflow.ellipsis))),
                            ],
                            onChanged: (v) => setState(() => _deptFilter = v ?? 'ALL'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                  ],
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: filtered.isEmpty
                          ? null
                          : () {
                              exportFilteredPeopleExcel(
                                filtered
                                    .map((c) => {
                                          'fullName': c.fullName,
                                          'company': c.company,
                                          'designation': c.designation,
                                          'industry': c.industry,
                                          'email': c.email,
                                          'phone': c.phone,
                                          'city': c.city,
                                          'eventName': c.eventName,
                                        })
                                    .toList(),
                                filename: 'vims-my-connections.xls',
                                sheetTitle: 'My VIMS Connections',
                              );
                              VimsSonner.show(
                                context,
                                'Exported ${filtered.length} connection(s) to Excel!',
                              );
                            },
                      icon: const Icon(Icons.download_rounded, size: 17),
                      label: Text(
                        'Export Connections Excel (${filtered.length})',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                      ),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: VimsColors.teal,
                        side: BorderSide(color: VimsColors.teal.withValues(alpha: 0.55)),
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                ],
                if (_loadError != null) ...[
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
                            _loadError!,
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                          ),
                        ),
                        TextButton(
                          onPressed: _load,
                          child: const Text('Retry', style: TextStyle(fontWeight: FontWeight.w800)),
                        ),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                if (_loading)
                  const VimsListSkeleton(count: 4, showAvatar: true, showTrailingPill: true)
                else if (filtered.isEmpty)
                  _buildEmptyOrInlineSuggestions(
                    isDark: isDark,
                    hasFilters: _query.trim().isNotEmpty ||
                        safeDomain != 'ALL' ||
                        safeDept != 'ALL',
                  )
                else
                  ...filtered.map((c) => _buildConnectionCard(c, isDark)),
              ],
            ),
          ),

          // Always show Connection Suggestions at the bottom when user already has connections
          // (or when viewing Requests / Sent tabs), so scrolling down reveals people to connect with!
          if (!_loading &&
              !(filtered.isEmpty &&
                  _section == 'connected' &&
                  _query.trim().isEmpty &&
                  safeDomain == 'ALL' &&
                  safeDept == 'ALL') &&
              (_loadingSuggestions || _visibleSuggestions().isNotEmpty)) ...[
            const SizedBox(height: 14),
            _buildSuggestionsFooterCard(isDark),
          ],
        ],
      ),
    );
  }

  List<_SuggestedPerson> _visibleSuggestions() {
    final existingPeerIds = _items
        .where((c) => c.status == 'ACCEPTED' || c.status == 'PENDING')
        .map((c) => c.peerId)
        .toSet();
    final q = _query.trim().toLowerCase();
    return _suggestions.where((s) {
      if (existingPeerIds.contains(s.member.id)) return false;
      if (q.isEmpty) return true;
      return s.member.fullName.toLowerCase().contains(q) ||
          s.member.company.toLowerCase().contains(q) ||
          s.member.designation.toLowerCase().contains(q) ||
          s.eventName.toLowerCase().contains(q);
    }).toList();
  }

  Widget _buildEmptyOrInlineSuggestions({
    required bool isDark,
    required bool hasFilters,
  }) {
    if (hasFilters) {
      return VimsEmptyStateCard(
        compact: true,
        icon: Icons.search_off_rounded,
        accentColor: VimsColors.gold,
        title: _query.trim().isNotEmpty
            ? 'No results for "${_query.trim()}"'
            : 'No connections match these filters',
        subtitle: 'Try clearing your search or domain/role filters to see everyone.',
        actionLabel: 'Clear Filters',
        actionIcon: Icons.refresh_rounded,
        onAction: () {
          _searchCtrl.clear();
          setState(() {
            _query = '';
            _domainFilter = 'ALL';
            _deptFilter = 'ALL';
          });
        },
      );
    }

    if (_section == 'incoming') {
      return VimsEmptyStateCard(
        compact: true,
        icon: Icons.mark_email_read_outlined,
        accentColor: VimsColors.amber,
        title: 'No pending requests',
        subtitle: 'When someone from your event wants to connect with you, their request appears right here.',
        actionLabel: widget.onGoEvents != null ? 'Browse Event Directory' : null,
        actionIcon: Icons.groups_rounded,
        onAction: widget.onGoEvents,
      );
    }

    if (_section == 'sent') {
      return VimsEmptyStateCard(
        compact: true,
        icon: Icons.send_outlined,
        accentColor: VimsColors.tealLight,
        title: 'No sent requests yet',
        subtitle: 'Tap Connect on suggested attendees below or inside your event directory to start networking.',
        actionLabel: widget.onGoEvents != null ? 'Explore Event Members' : null,
        actionIcon: Icons.person_add_alt_1_rounded,
        onAction: widget.onGoEvents,
      );
    }

    // Connected tab with 0 connections: show Connection Suggestions right here instead of an empty screen!
    final suggestions = _visibleSuggestions();
    if (_loadingSuggestions) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _suggestionsHeaderRow(count: 0, loading: true),
          const SizedBox(height: 10),
          const VimsListSkeleton(count: 3, showAvatar: true, showTrailingPill: true),
        ],
      );
    }

    if (suggestions.isNotEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              color: VimsColors.teal.withValues(alpha: isDark ? 0.14 : 0.08),
              border: Border.all(color: VimsColors.tealLight.withValues(alpha: 0.30)),
            ),
            child: Row(
              children: [
                const Icon(Icons.auto_awesome_rounded, color: VimsColors.tealLight, size: 18),
                const SizedBox(width: 9),
                Expanded(
                  child: Text(
                    'Start building your network — people from your events are ready to connect!',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                      color: isDark ? VimsColors.sand : VimsColors.navy,
                    ),
                  ),
                ),
              ],
            ),
          ),
          _suggestionsHeaderRow(count: suggestions.length),
          const SizedBox(height: 10),
          ...suggestions.take(10).map((s) => _buildSuggestionCard(s, isDark)),
          if (widget.onGoEvents != null) ...[
            const SizedBox(height: 4),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: widget.onGoEvents,
                icon: const Icon(Icons.groups_rounded, size: 16),
                label: const Text(
                  'Browse Full Event Directory →',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                  side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.38)),
                  padding: const EdgeInsets.symmetric(vertical: 11),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                ),
              ),
            ),
          ],
        ],
      );
    }

    // Fallback only if user hasn't joined any event with other attendees yet
    return VimsEmptyStateCard(
      icon: Icons.people_outline_rounded,
      accentColor: VimsColors.tealLight,
      title: 'Discover people to connect with',
      subtitle: 'Join an event community or scan an event QR to see suggested attendees here.',
      actionLabel: widget.onGoDiscover != null
          ? 'Discover Events'
          : (widget.onGoEvents != null ? 'Browse Event Directory' : null),
      actionIcon: Icons.explore_rounded,
      onAction: widget.onGoDiscover ?? widget.onGoEvents,
      secondaryLabel: widget.onGoScan != null ? 'Scan Event QR' : null,
      onSecondary: widget.onGoScan,
    );
  }

  Widget _buildSuggestionsFooterCard(bool isDark) {
    final suggestions = _visibleSuggestions();
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _suggestionsHeaderRow(
            count: suggestions.length,
            loading: _loadingSuggestions,
            showBrowseAction: true,
          ),
          const SizedBox(height: 4),
          const Text(
            'People from your events you can connect with',
            style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
          ),
          const SizedBox(height: 12),
          if (_loadingSuggestions && suggestions.isEmpty)
            const VimsListSkeleton(count: 3, showAvatar: true, showTrailingPill: true)
          else
            ...suggestions.take(8).map((s) => _buildSuggestionCard(s, isDark)),
        ],
      ),
    );
  }

  Widget _suggestionsHeaderRow({
    required int count,
    bool loading = false,
    bool showBrowseAction = false,
  }) {
    return Row(
      children: [
        Container(
          width: 28,
          height: 28,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(9),
            color: VimsColors.gold.withValues(alpha: 0.16),
          ),
          child: const Icon(Icons.person_add_alt_1_rounded, color: VimsColors.gold, size: 15),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            loading ? 'Suggested Connections' : 'Suggested Connections ($count)',
            style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
          ),
        ),
        if (showBrowseAction && widget.onGoEvents != null)
          TextButton(
            onPressed: widget.onGoEvents,
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: const Text(
              'Directory →',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
            ),
          ),
      ],
    );
  }

  Widget _buildSuggestionCard(_SuggestedPerson s, bool isDark) {
    final m = s.member;
    final busy = _connectingSuggestionIds.contains(m.id);
    final sent = _sentSuggestionIds.contains(m.id);
    final roleLine = [m.designation, m.company].where((x) => x.isNotEmpty).join(' · ');

    return VimsPressScale(
      onTap: () => _openSuggestionFlashCard(s),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
          border: Border.all(
            color: isDark ? VimsColors.gold.withValues(alpha: 0.18) : VimsColors.sandBorder,
          ),
        ),
        child: Row(
          children: [
            CircleAvatar(
              radius: 21,
              backgroundColor: VimsColors.navy,
              child: Text(
                m.initials,
                style: const TextStyle(
                  color: VimsColors.sand,
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    m.fullName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                  ),
                  if (roleLine.isNotEmpty)
                    Text(
                      roleLine,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                    ),
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      Icon(
                        Icons.circle,
                        size: 6,
                        color: s.isLiveEvent ? VimsColors.emerald : VimsColors.gold,
                      ),
                      const SizedBox(width: 5),
                      Expanded(
                        child: Text(
                          s.eventName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: isDark ? VimsColors.tealLight : VimsColors.teal,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            if (sent)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(11),
                  color: VimsColors.amber.withValues(alpha: 0.16),
                  border: Border.all(color: VimsColors.amber.withValues(alpha: 0.45)),
                ),
                child: const Text(
                  'Sent ✓',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.amber,
                  ),
                ),
              )
            else
              ElevatedButton.icon(
                onPressed: busy ? null : () => _connectSuggestion(s),
                icon: Icon(
                  busy ? Icons.hourglass_top_rounded : Icons.person_add_alt_1_rounded,
                  size: 14,
                ),
                label: Text(
                  busy ? '…' : 'Connect',
                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _sectionPill(String key, String label, {bool highlight = false}) {
    final active = _section == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _section = key),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 5),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            color: active
                ? VimsColors.teal
                : highlight
                    ? VimsColors.amber.withValues(alpha: 0.14)
                    : Colors.transparent,
            border: Border.all(
              color: active
                  ? VimsColors.teal
                  : highlight
                      ? VimsColors.amber.withValues(alpha: 0.55)
                      : VimsColors.gold.withValues(alpha: 0.25),
            ),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w800,
              color: active
                  ? Colors.white
                  : highlight
                      ? VimsColors.amber
                      : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildConnectionCard(ConnectionSummary c, bool isDark) {
    final isAccepted = c.status == 'ACCEPTED';
    final isPendingIncoming = c.status == 'PENDING' && c.isIncoming;
    final isPendingOutgoing = c.status == 'PENDING' && !c.isIncoming;
    final isBusy = _processingIds.contains(c.id);

    final Color badgeColor = isAccepted
        ? VimsColors.emerald
        : c.status == 'DECLINED'
            ? const Color(0xFFF43F5E)
            : c.status == 'WITHDRAWN'
                ? VimsColors.mutedDark
                : VimsColors.amber;

    return VimsPressScale(
      onTap: () => showConnectionFlashCardPopup(
        context,
        c,
        onChat: isAccepted ? () => _openChat(c) : null,
        onOpenFullProfile: isAccepted ? () => _openConnectedProfile(c) : null,
        onAccept: isPendingIncoming ? () => _respond(c, 'accept') : null,
        onDecline: isPendingIncoming ? () => _respond(c, 'decline') : null,
        onWithdraw: isPendingOutgoing ? () => _respond(c, 'withdraw') : null,
      ),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
          border: Border.all(
            color: isPendingIncoming
                ? VimsColors.amber.withValues(alpha: 0.40)
                : (isDark ? VimsColors.gold.withValues(alpha: 0.16) : VimsColors.sandBorder),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 20,
                  backgroundColor: isAccepted ? VimsColors.teal : VimsColors.navy,
                  child: Text(
                    c.initials,
                    style: const TextStyle(
                      color: VimsColors.sand,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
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
                              c.fullName,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(999),
                              color: badgeColor.withValues(alpha: 0.16),
                            ),
                            child: Text(
                              isAccepted ? 'CONNECTED' : c.status,
                              style: TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                                color: badgeColor,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (c.designation.isNotEmpty || c.company.isNotEmpty)
                        Text(
                          [c.designation, c.company].where((s) => s.isNotEmpty).join(' · '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                        ),
                      // Privacy enforcement: phone/email appear ONLY after ACCEPTED
                      if (isAccepted && (c.eventName.isNotEmpty || c.phone.isNotEmpty))
                        Text(
                          [c.eventName, c.phone].where((s) => s.isNotEmpty).join(' · '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                        )
                      else if (!isAccepted && c.eventName.isNotEmpty)
                        Text(
                          c.eventName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                        ),
                    ],
                  ),
                ),
                if (isAccepted) ...[
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: () => _openChat(c),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.navy,
                      foregroundColor: VimsColors.sand,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    child: const Text('Chat',
                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                  ),
                ] else if (isPendingOutgoing) ...[
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: isBusy ? null : () => _respond(c, 'withdraw'),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: VimsColors.amber,
                      side: BorderSide(color: VimsColors.amber.withValues(alpha: 0.50)),
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      minimumSize: Size.zero,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                    ),
                    child: Text(
                      isBusy ? '…' : 'Withdraw',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ],
            ),
            if (isPendingIncoming) ...[
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: isBusy ? null : () => _respond(c, 'accept'),
                      icon: const Icon(Icons.check_rounded, size: 16),
                      label: Text(
                        isBusy ? 'Processing…' : 'Accept',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.teal,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 9),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: isBusy ? null : () => _respond(c, 'decline'),
                      icon: const Icon(Icons.close_rounded, size: 16),
                      label: const Text(
                        'Decline',
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                      ),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFFF43F5E),
                        side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.45)),
                        padding: const EdgeInsets.symmetric(vertical: 9),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
