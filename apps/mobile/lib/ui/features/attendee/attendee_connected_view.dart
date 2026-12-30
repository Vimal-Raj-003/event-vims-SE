import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_theme.dart';

/// "Connected People" â€” Instant Search + Private 1-to-1 Chat & Full Unlocked Profiles
class AttendeeConnectedView extends StatefulWidget {
  const AttendeeConnectedView({super.key});

  @override
  State<AttendeeConnectedView> createState() => _AttendeeConnectedViewState();
}

class _AttendeeConnectedViewState extends State<AttendeeConnectedView> {
  final _searchCtrl = TextEditingController();
  String _query = '';
  bool _loading = true;
  List<ConnectionSummary> _items = [];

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
    pushVimsPage(
      context,
      VimsPrivateChatPage(
        peerId: peer.peerId,
        peerName: peer.fullName,
        peerSubtitle: [peer.designation, peer.company].where((s) => s.isNotEmpty).join(' Â· '),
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
        phone: c.phone,
        email: c.email,
        eventName: c.eventName,
        connectionStatus: 'ACCEPTED',
        peerId: c.peerId,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final q = _query.trim().toLowerCase();
    final filtered = _items.where((c) {
      if (q.isEmpty) return true;
      return c.fullName.toLowerCase().contains(q) ||
          c.company.toLowerCase().contains(q) ||
          c.designation.toLowerCase().contains(q) ||
          c.eventName.toLowerCase().contains(q);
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
                  'Search anyone you connected with to view details or chat privately',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _searchCtrl,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search_rounded, size: 20),
                    hintText: 'Search by name, company, or roleâ€¦',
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
                const SizedBox(height: 14),
                if (_loading)
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Center(child: CircularProgressIndicator(color: VimsColors.gold)),
                  )
                else if (filtered.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 18),
                    child: Center(
                      child: Text(
                        _query.isNotEmpty
                            ? 'No connected person matched "$_query".'
                            : 'No connected people yet. Send connection requests from Events!',
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                      ),
                    ),
                  )
                else
                  ...filtered.map(
                    (c) => InkWell(
                      onTap: c.status == 'ACCEPTED' ? () => _openConnectedProfile(c) : null,
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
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
                                          c.status == 'ACCEPTED' ? 'CONNECTED' : c.status,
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
                                        .join(' Â· '),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                        fontSize: 11.5, color: VimsColors.mutedDark),
                                  ),
                                  if (c.status == 'ACCEPTED' &&
                                      (c.phone.isNotEmpty || c.eventName.isNotEmpty))
                                    Text(
                                      [c.eventName, c.phone]
                                          .where((s) => s.isNotEmpty)
                                          .join(' Â· '),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                          fontSize: 11, color: VimsColors.mutedDark),
                                    ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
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
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

