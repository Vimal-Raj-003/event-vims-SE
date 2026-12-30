import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_theme.dart';

/// "People to Connect" — All event members (Discover + Already Connected profiles)
class AttendeeConnectView extends StatefulWidget {
  final List<HistoryEventItem> events;

  const AttendeeConnectView({super.key, required this.events});

  @override
  State<AttendeeConnectView> createState() => _AttendeeConnectViewState();
}

class _AttendeeConnectViewState extends State<AttendeeConnectView> {
  String? _selectedEventId;
  String _filter = 'all'; // all | discover | connected
  final _searchCtrl = TextEditingController();
  bool _loading = false;
  List<DirectoryMember> _members = [];

  @override
  void initState() {
    super.initState();
    if (widget.events.isNotEmpty) {
      _selectedEventId = widget.events.first.eventId;
      _load();
    }
  }

  @override
  void didUpdateWidget(covariant AttendeeConnectView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_selectedEventId == null && widget.events.isNotEmpty) {
      _selectedEventId = widget.events.first.eventId;
      _load();
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final eid = _selectedEventId;
    if (eid == null) return;
    setState(() => _loading = true);
    try {
      final list = await VimsApiService.listEventAttendees(eid, q: _searchCtrl.text);
      if (mounted) {
        // Show unconnected & pending first, followed by already connected members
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
    final eid = _selectedEventId;
    if (eid == null) return;
    try {
      await VimsApiService.sendConnectionRequest(m.id, eid);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Connection request sent to ${m.fullName}!')),
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    }
  }

  void _openProfileSheet(DirectoryMember m) {
    final eventName = widget.events
        .where((e) => e.eventId == _selectedEventId)
        .map((e) => e.name)
        .firstOrNull;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => _MemberProfileSheet(
        member: m,
        eventName: eventName ?? '',
        onConnect: m.connectionStatus == 'NONE'
            ? () {
                Navigator.pop(context);
                _connect(m);
              }
            : null,
        onOpenChat: m.isConnected
            ? () {
                Navigator.pop(context);
                _openChat(m);
              }
            : null,
      ),
    );
  }

  void _openChat(DirectoryMember peer) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => _QuickChatSheet(peerId: peer.id, peerName: peer.fullName),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final connectedCount = _members.where((m) => m.isConnected).length;
    final discoverCount = _members.length - connectedCount;

    final visibleMembers = _members.where((m) {
      if (_filter == 'discover') return !m.isConnected;
      if (_filter == 'connected') return m.isConnected;
      return true;
    }).toList();

    return RefreshIndicator(
      onRefresh: _load,
      color: VimsColors.gold,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
        children: [
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'People to Connect',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 2),
                const Text(
                  'All event members & your connected profiles',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 12),
                if (widget.events.isNotEmpty)
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: widget.events.map((e) {
                        final active = e.eventId == _selectedEventId;
                        return Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ChoiceChip(
                            label: Text(
                              '${e.name}${e.isLive ? ' · LIVE' : ''}',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                                color: active ? Colors.white : null,
                              ),
                            ),
                            selected: active,
                            selectedColor: VimsColors.navy,
                            onSelected: (_) {
                              setState(() => _selectedEventId = e.eventId);
                              _load();
                            },
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                const SizedBox(height: 12),
                TextField(
                  controller: _searchCtrl,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search_rounded, size: 20),
                    hintText: 'Search name, company, or industry…',
                  ),
                  onChanged: (_) => _load(),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    _filterChip('all', 'All (${_members.length})'),
                    const SizedBox(width: 6),
                    _filterChip('discover', 'To Connect ($discoverCount)'),
                    const SizedBox(width: 6),
                    _filterChip('connected', 'Connected ($connectedCount)'),
                  ],
                ),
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
                        _filter == 'discover'
                            ? 'You have already connected with everyone in this event! Switch to "All" or "Connected" to view their profiles.'
                            : _filter == 'connected'
                                ? 'No connected members in this event yet.'
                                : 'No members found in this event yet.',
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                      ),
                    ),
                  )
                else
                  ...visibleMembers.map(
                    (m) => _buildMemberCard(m, isDark),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _filterChip(String key, String label) {
    final active = _filter == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _filter = key),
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
                  if (m.industry.isNotEmpty || m.city.isNotEmpty)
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

class _MemberProfileSheet extends StatelessWidget {
  final DirectoryMember member;
  final String eventName;
  final VoidCallback? onConnect;
  final VoidCallback? onOpenChat;

  const _MemberProfileSheet({
    required this.member,
    required this.eventName,
    this.onConnect,
    this.onOpenChat,
  });

  void _copy(BuildContext context, String label, String value) {
    Clipboard.setData(ClipboardData(text: value));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('$label copied: $value')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final isConnected = member.isConnected;

    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 16,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(
            child: Container(
              width: 38,
              height: 4,
              margin: const EdgeInsets.only(bottom: 16),
              decoration: BoxDecoration(
                color: VimsColors.mutedDark.withValues(alpha: 0.35),
                borderRadius: BorderRadius.circular(99),
              ),
            ),
          ),
          Row(
            children: [
              CircleAvatar(
                radius: 28,
                backgroundColor: isConnected ? VimsColors.teal : VimsColors.navy,
                child: Text(
                  member.initials,
                  style: const TextStyle(
                    color: VimsColors.sand,
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      member.fullName,
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                    if (member.designation.isNotEmpty || member.company.isNotEmpty)
                      Text(
                        [member.designation, member.company].where((s) => s.isNotEmpty).join(' · '),
                        style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                      ),
                    const SizedBox(height: 4),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: isConnected
                            ? VimsColors.emerald.withValues(alpha: 0.16)
                            : member.connectionStatus == 'PENDING'
                                ? VimsColors.amber.withValues(alpha: 0.16)
                                : VimsColors.gold.withValues(alpha: 0.16),
                      ),
                      child: Text(
                        isConnected
                            ? 'Connected Member'
                            : member.connectionStatus == 'PENDING'
                                ? 'Request Pending'
                                : 'Event Member',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                          color: isConnected
                              ? VimsColors.emerald
                              : member.connectionStatus == 'PENDING'
                                  ? VimsColors.amber
                                  : VimsColors.gold,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close_rounded),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
              border: Border.all(
                color: isDark ? VimsColors.gold.withValues(alpha: 0.18) : VimsColors.sandBorder,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (member.company.isNotEmpty)
                  _infoRow(context, Icons.business_rounded, 'Company', member.company),
                if (member.designation.isNotEmpty)
                  _infoRow(context, Icons.badge_outlined, 'Role', member.designation),
                if (member.industry.isNotEmpty)
                  _infoRow(context, Icons.category_outlined, 'Industry', member.industry),
                if (member.city.isNotEmpty)
                  _infoRow(context, Icons.location_on_outlined, 'City', member.city),
                if (eventName.isNotEmpty)
                  _infoRow(context, Icons.event_rounded, 'Event', eventName),
                if (isConnected && member.phone.isNotEmpty)
                  _infoRow(
                    context,
                    Icons.phone_outlined,
                    'Phone',
                    member.phone,
                    copyable: true,
                  ),
                if (isConnected && member.email.isNotEmpty)
                  _infoRow(
                    context,
                    Icons.email_outlined,
                    'Email',
                    member.email,
                    copyable: true,
                  ),
                if (!isConnected)
                  const Padding(
                    padding: EdgeInsets.only(top: 6),
                    child: Text(
                      'Connect with this member to unlock their phone and email.',
                      style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              if (onOpenChat != null)
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: onOpenChat,
                    icon: const Icon(Icons.chat_bubble_outline_rounded, size: 17),
                    label: const Text(
                      'Message',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 13),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                ),
              if (onConnect != null)
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: onConnect,
                    icon: const Icon(Icons.person_add_alt_1_rounded, size: 17),
                    label: const Text(
                      'Send Connection Request',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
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
        ],
      ),
    );
  }

  Widget _infoRow(
    BuildContext context,
    IconData icon,
    String label,
    String value, {
    bool copyable = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: [
          Icon(icon, size: 16, color: VimsColors.gold),
          const SizedBox(width: 10),
          SizedBox(
            width: 68,
            child: Text(
              label,
              style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
            ),
          ),
          if (copyable)
            InkWell(
              onTap: () => _copy(context, label, value),
              borderRadius: BorderRadius.circular(8),
              child: const Padding(
                padding: EdgeInsets.all(4),
                child: Icon(Icons.copy_rounded, size: 15, color: VimsColors.tealLight),
              ),
            ),
        ],
      ),
    );
  }
}

class _QuickChatSheet extends StatefulWidget {
  final String peerId;
  final String peerName;
  const _QuickChatSheet({required this.peerId, required this.peerName});

  @override
  State<_QuickChatSheet> createState() => _QuickChatSheetState();
}

class _QuickChatSheetState extends State<_QuickChatSheet> {
  final _msgCtrl = TextEditingController();
  List<Map<String, dynamic>> _msgs = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final list = await VimsApiService.getChatMessages(widget.peerId);
      if (mounted) setState(() => _msgs = list);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final body = _msgCtrl.text.trim();
    if (body.isEmpty) return;
    _msgCtrl.clear();
    await VimsApiService.sendChatMessage(widget.peerId, body);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 16,
      ),
      child: SizedBox(
        height: 420,
        child: Column(
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Chat · ${widget.peerName}',
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                ),
                IconButton(
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const Divider(),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator(color: VimsColors.gold))
                  : _msgs.isEmpty
                      ? const Center(
                          child: Text('Say hello!', style: TextStyle(color: VimsColors.mutedDark)))
                      : ListView.builder(
                          itemCount: _msgs.length,
                          itemBuilder: (_, i) {
                            final m = _msgs[i];
                            final isMe = m['isMe'] == true;
                            return Align(
                              alignment: isMe ? Alignment.centerRight : Alignment.centerLeft,
                              child: Container(
                                margin: const EdgeInsets.symmetric(vertical: 4),
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(14),
                                  color: isMe ? VimsColors.teal : VimsColors.navy,
                                ),
                                child: Text(
                                  (m['body'] ?? '').toString(),
                                  style: const TextStyle(color: Colors.white, fontSize: 12.5),
                                ),
                              ),
                            );
                          },
                        ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _msgCtrl,
                    decoration: const InputDecoration(hintText: 'Type a message…'),
                    onSubmitted: (_) => _send(),
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: _send,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: const Text('Send', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
