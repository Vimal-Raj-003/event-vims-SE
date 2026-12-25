import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';

class NetworkScreen extends StatefulWidget {
  final String eventId;
  final String eventName;

  const NetworkScreen({
    super.key,
    required this.eventId,
    required this.eventName,
  });

  @override
  State<NetworkScreen> createState() => _NetworkScreenState();
}

class _NetworkScreenState extends State<NetworkScreen> {
  String _category = 'All';
  String _search = '';
  bool _loading = true;
  List<PreviewAttendee> _attendees = [];
  final Set<String> _sentIds = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final list = await ApiService.fetchPreviewAttendees(
      widget.eventId,
      category: _category,
      search: _search,
    );
    if (mounted) {
      setState(() {
        _attendees = list;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 110),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Event Community', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          Text(
            '${widget.eventName} · Event-isolated community',
            style: const TextStyle(fontSize: 12.5, color: AppColors.textMuted),
          ),
          const SizedBox(height: 14),
          TextField(
            onChanged: (v) {
              _search = v;
              _load();
            },
            decoration: InputDecoration(
              hintText: 'Search name, role, or company…',
              prefixIcon: const Icon(Icons.search_rounded),
              filled: true,
              fillColor: AppColors.card,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(16),
                borderSide: const BorderSide(color: AppColors.border),
              ),
            ),
          ),
          const SizedBox(height: 12),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: ['All', ...kEventCategories].map((c) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(c),
                    selected: _category == c,
                    onSelected: (_) {
                      setState(() => _category = c);
                      _load();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 14),
          if (_loading)
            const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
          else if (_attendees.isEmpty)
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(color: AppColors.card, borderRadius: BorderRadius.circular(20)),
              child: const Text(
                'No attendees yet in this category. Share your event QR code!',
                textAlign: TextAlign.center,
                style: TextStyle(color: AppColors.textMuted),
              ),
            )
          else
            ..._attendees.map((p) {
              final sent = _sentIds.contains(p.id);
              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(20),
                  boxShadow: [
                    BoxShadow(
                      color: const Color(0xFF1E3A8A).withOpacity(0.05),
                      blurRadius: 8,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 22,
                      backgroundColor: AppColors.primarySoft,
                      child: Text(
                        p.name.isNotEmpty ? p.name[0].toUpperCase() : 'A',
                        style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.primary),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${p.name} ${p.isTopRated ? '⭐' : ''}',
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                          ),
                          Text(
                            '${p.designation.isNotEmpty ? p.designation : p.industry}${p.company.isNotEmpty ? ' · ${p.company}' : ''}',
                            style: const TextStyle(fontSize: 12.5, color: AppColors.textMuted),
                          ),
                          const Text(
                            '🔒 Full card unlocks after connect',
                            style: TextStyle(fontSize: 11, color: AppColors.primary),
                          ),
                        ],
                      ),
                    ),
                    ElevatedButton(
                      onPressed: () => setState(() => _sentIds.add(p.id)),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: sent ? AppColors.emeraldSoft : AppColors.primary,
                        foregroundColor: sent ? AppColors.emerald : Colors.white,
                        shape: const StadiumBorder(),
                        elevation: 0,
                      ),
                      child: Text(sent ? 'Sent ✓' : 'Connect', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }
}
