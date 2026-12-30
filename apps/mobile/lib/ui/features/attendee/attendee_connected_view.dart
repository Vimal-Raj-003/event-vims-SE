import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_theme.dart';

/// "Who I have connected with" — All / Live Event / Past Events + Accept + 1-to-1 Chat
class AttendeeConnectedView extends StatefulWidget {
  const AttendeeConnectedView({super.key});

  @override
  State<AttendeeConnectedView> createState() => _AttendeeConnectedViewState();
}

class _AttendeeConnectedViewState extends State<AttendeeConnectedView> {
  String _scope = 'all'; // all | live | past
  bool _loading = true;
  List<ConnectionSummary> _items = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final list = await VimsApiService.listConnections();
      if (mounted) setState(() => _items = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _respond(ConnectionSummary c, String action) async {
    await VimsApiService.respondConnection(c.id, action);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Connected with ${c.fullName}!')),
    );
    _load();
  }

  void _openChat(ConnectionSummary peer) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => _ChatSheet(peer: peer),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final filtered = _items.where((c) {
      if (_scope == 'live') return c.isLiveEvent;
      if (_scope == 'past') return !c.isLiveEvent;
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
                  'Connected People',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 2),
                const Text(
                  'People you have connected with & incoming requests',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    _scopeBtn('all', 'All'),
                    const SizedBox(width: 6),
                    _scopeBtn('live', 'Live Event'),
                    const SizedBox(width: 6),
                    _scopeBtn('past', 'Past Events'),
                  ],
                ),
                const SizedBox(height: 14),
                if (_loading)
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Center(child: CircularProgressIndicator(color: VimsColors.gold)),
                  )
                else if (filtered.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Center(
                      child: Text(
                        'No connected people in this view yet.',
                        style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                      ),
                    ),
                  )
                else
                  ...filtered.map(
                    (c) => Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(16),
                        color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                        border: Border.all(
                          color: isDark
                              ? VimsColors.gold.withValues(alpha: 0.16)
                              : VimsColors.sandBorder,
                        ),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 20,
                            backgroundColor: VimsColors.navy,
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
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 7, vertical: 2),
                                      decoration: BoxDecoration(
                                        borderRadius: BorderRadius.circular(999),
                                        color: c.status == 'ACCEPTED'
                                            ? VimsColors.emerald.withValues(alpha: 0.16)
                                            : VimsColors.amber.withValues(alpha: 0.18),
                                      ),
                                      child: Text(
                                        c.status,
                                        style: TextStyle(
                                          fontSize: 9.5,
                                          fontWeight: FontWeight.w800,
                                          color: c.status == 'ACCEPTED'
                                              ? VimsColors.emerald
                                              : VimsColors.amber,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                Text(
                                  [c.designation, c.company]
                                      .where((s) => s.isNotEmpty)
                                      .join(' · '),
                                  style:
                                      const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                                ),
                                Text(
                                  [c.eventName, c.phone].where((s) => s.isNotEmpty).join(' · '),
                                  style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                                ),
                              ],
                            ),
                          ),
                          if (c.status == 'PENDING' && c.isIncoming)
                            ElevatedButton(
                              onPressed: () => _respond(c, 'accept'),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: VimsColors.teal,
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(12)),
                              ),
                              child: const Text('Accept',
                                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                            )
                          else if (c.status == 'ACCEPTED')
                            ElevatedButton(
                              onPressed: () => _openChat(c),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: VimsColors.navy,
                                foregroundColor: VimsColors.sand,
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(12)),
                              ),
                              child: const Text('Chat',
                                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                            ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _scopeBtn(String key, String label) {
    final active = _scope == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _scope = key),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 9),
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
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: active ? Colors.white : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }
}

class _ChatSheet extends StatefulWidget {
  final ConnectionSummary peer;
  const _ChatSheet({required this.peer});

  @override
  State<_ChatSheet> createState() => _ChatSheetState();
}

class _ChatSheetState extends State<_ChatSheet> {
  final _msgCtrl = TextEditingController();
  List<Map<String, dynamic>> _msgs = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await VimsApiService.getChatMessages(widget.peer.peerId);
      if (mounted) setState(() => _msgs = list);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final body = _msgCtrl.text.trim();
    if (body.isEmpty) return;
    _msgCtrl.clear();
    await VimsApiService.sendChatMessage(widget.peer.peerId, body);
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
                  'Chat · ${widget.peer.fullName}',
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
