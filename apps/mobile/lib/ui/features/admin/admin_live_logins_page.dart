import 'dart:async';
import 'package:flutter/material.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_skeletons.dart';
import '../../core/vims_theme.dart';

/// Standalone Super Admin "Logins" & Live DB Changes Monitor Page.
/// Auto-polls PostgreSQL via GET /api/v1/admin/live-logins every 4 seconds.
class AdminLiveLoginsPage extends StatefulWidget {
  final VoidCallback? onBack;

  const AdminLiveLoginsPage({super.key, this.onBack});

  @override
  State<AdminLiveLoginsPage> createState() => _AdminLiveLoginsPageState();
}

class _AdminLiveLoginsPageState extends State<AdminLiveLoginsPage> {
  Timer? _timer;
  bool _liveEnabled = true;
  bool _loading = true;
  String? _error;
  String _viewTab = 'logins'; // 'logins' | 'db'
  String _portalFilter = 'ALL'; // ALL | attendee | organiser | super_admin
  String _search = '';
  final _searchCtrl = TextEditingController();

  Map<String, dynamic> _counts = const {};
  List<Map<String, dynamic>> _logins = const [];
  List<Map<String, dynamic>> _dbChanges = const [];
  String _lastUpdated = '';

  @override
  void initState() {
    super.initState();
    _fetch();
    _startTimer();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _startTimer() {
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 4), (_) {
      if (mounted && _liveEnabled) {
        _fetch(silent: true);
      }
    });
  }

  Future<void> _fetch({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final res = await VimsApiService.getAdminLiveLogins();
      if (!mounted) return;
      final counts = Map<String, dynamic>.from((res['dbCounts'] as Map?) ?? const {});
      final logins = ((res['logins'] as List?) ?? const [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      final changes = ((res['recentDbChanges'] as List?) ?? const [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      final now = DateTime.now();
      final hh = now.hour.toString().padLeft(2, '0');
      final mm = now.minute.toString().padLeft(2, '0');
      final ss = now.second.toString().padLeft(2, '0');
      setState(() {
        _counts = counts;
        _logins = logins;
        _dbChanges = changes;
        _lastUpdated = '$hh:$mm:$ss';
        _error = null;
      });
    } catch (e) {
      if (mounted && !silent) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted && !silent) setState(() => _loading = false);
    }
  }

  Color _portalColor(String portal) {
    final p = portal.toLowerCase();
    if (p.contains('admin')) return const Color(0xFFF43F5E);
    if (p.contains('org')) return VimsColors.gold;
    return VimsColors.tealLight;
  }

  String _portalLabel(String portal) {
    final p = portal.toLowerCase();
    if (p.contains('admin')) return 'Super Admin';
    if (p.contains('org')) return 'Organiser';
    return 'Attendee';
  }

  String _formatTime(String raw) {
    final dt = DateTime.tryParse(raw);
    if (dt == null) return raw;
    final local = dt.toLocal();
    final diff = DateTime.now().difference(local);
    final h12 = local.hour % 12 == 0 ? 12 : local.hour % 12;
    final mm = local.minute.toString().padLeft(2, '0');
    final ss = local.second.toString().padLeft(2, '0');
    final ap = local.hour >= 12 ? 'PM' : 'AM';
    final clock = '$h12:$mm:$ss $ap';
    if (diff.inSeconds < 60) return 'Just now · $clock';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago · $clock';
    return '${local.day}/${local.month} · $clock';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final q = _search.trim().toLowerCase();

    final filteredLogins = _logins.where((row) {
      if (_portalFilter != 'ALL' &&
          (row['portal'] ?? '').toString().toLowerCase() != _portalFilter) {
        return false;
      }
      if (q.isEmpty) return true;
      return (row['fullName'] ?? '').toString().toLowerCase().contains(q) ||
          (row['email'] ?? '').toString().toLowerCase().contains(q) ||
          (row['mobile'] ?? '').toString().toLowerCase().contains(q) ||
          (row['portal'] ?? '').toString().toLowerCase().contains(q) ||
          (row['action'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    final filteredChanges = _dbChanges.where((row) {
      if (_portalFilter != 'ALL' &&
          !(row['portal'] ?? '').toString().toLowerCase().contains(_portalFilter.replaceAll('super_', ''))) {
        return false;
      }
      if (q.isEmpty) return true;
      return (row['title'] ?? '').toString().toLowerCase().contains(q) ||
          (row['detail'] ?? '').toString().toLowerCase().contains(q) ||
          (row['table'] ?? '').toString().toLowerCase().contains(q) ||
          (row['action'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return VimsFullPageScaffold(
      title: 'Logins',
      subtitle: _lastUpdated.isNotEmpty
          ? 'Live PostgreSQL · Updated $_lastUpdated'
          : 'Live PostgreSQL Login & DB Monitor',
      onBack: widget.onBack,
      actions: [
        TextButton.icon(
          onPressed: () => setState(() => _liveEnabled = !_liveEnabled),
          icon: Icon(
            Icons.circle,
            size: 9,
            color: _liveEnabled ? VimsColors.emerald : VimsColors.mutedDark,
          ),
          label: Text(
            _liveEnabled ? 'LIVE' : 'PAUSED',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: _liveEnabled ? VimsColors.emerald : VimsColors.mutedDark,
            ),
          ),
        ),
        IconButton(
          onPressed: _fetch,
          tooltip: 'Refresh Now',
          icon: const Icon(Icons.refresh_rounded, size: 20),
        ),
      ],
      body: RefreshIndicator(
        onRefresh: _fetch,
        color: VimsColors.gold,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 36),
          children: [
            if (_error != null) ...[
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(14),
                  color: VimsColors.rose.withValues(alpha: 0.14),
                  border: Border.all(color: VimsColors.rose.withValues(alpha: 0.4)),
                ),
                child: Text(
                  _error!,
                  style: const TextStyle(
                    color: Color(0xFFF43F5E),
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],

            // Live DB Table Counts
            GridView.count(
              crossAxisCount: 3,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 8,
              crossAxisSpacing: 8,
              childAspectRatio: 1.55,
              children: [
                _statCard('Today Logins', '${_counts['todayLogins'] ?? 0}', VimsColors.emerald),
                _statCard('Total Logins', '${_counts['totalLogins'] ?? 0}', VimsColors.tealLight),
                _statCard('Users', '${_counts['users'] ?? 0}', Colors.white),
                _statCard('Organisers', '${_counts['organisers'] ?? 0}', VimsColors.gold),
                _statCard('Attendees', '${_counts['attendees'] ?? 0}', VimsColors.tealLight),
                _statCard('Events', '${_counts['events'] ?? 0}', VimsColors.amber),
              ],
            ),
            const SizedBox(height: 12),

            // View Switcher: Live Logins vs Live DB Changes
            VimsGlassCard(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      _viewPill('logins', 'Live Logins (${filteredLogins.length})'),
                      const SizedBox(width: 8),
                      _viewPill('db', 'Live DB Changes (${filteredChanges.length})'),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      _filterChip('ALL', 'All Portals'),
                      _filterChip('attendee', 'Attendee'),
                      _filterChip('organiser', 'Organiser'),
                      _filterChip('super_admin', 'Super Admin'),
                    ],
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _searchCtrl,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.search_rounded, size: 19),
                      hintText: 'Search name, email, portal, or table…',
                      suffixIcon: _search.isNotEmpty
                          ? IconButton(
                              onPressed: () {
                                _searchCtrl.clear();
                                setState(() => _search = '');
                              },
                              icon: const Icon(Icons.close_rounded, size: 18),
                            )
                          : null,
                    ),
                    onChanged: (v) => setState(() => _search = v),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            if (_loading)
              const VimsListSkeleton(count: 5, showAvatar: true, showTrailingPill: false)
            else if (_viewTab == 'logins') ...[
              if (filteredLogins.isEmpty)
                VimsEmptyStateCard(
                  compact: true,
                  icon: Icons.bolt_rounded,
                  accentColor: VimsColors.tealLight,
                  title: _search.isNotEmpty || _portalFilter != 'ALL'
                      ? 'No logins match your filter'
                      : 'No live logins recorded yet',
                  subtitle: _search.isNotEmpty || _portalFilter != 'ALL'
                      ? 'Reset your portal filter or search query to see all recent sign-ins.'
                      : 'Sign in from any portal to watch live sessions appear here automatically.',
                  actionLabel: _search.isNotEmpty || _portalFilter != 'ALL'
                      ? 'Reset Filters'
                      : 'Refresh Now',
                  actionIcon: Icons.refresh_rounded,
                  onAction: () {
                    if (_search.isNotEmpty || _portalFilter != 'ALL') {
                      _searchCtrl.clear();
                      setState(() {
                        _search = '';
                        _portalFilter = 'ALL';
                      });
                    } else {
                      _fetch();
                    }
                  },
                )
              else
                ...filteredLogins.map((row) {
                  final portal = (row['portal'] ?? 'attendee').toString();
                  final color = _portalColor(portal);
                  final name = (row['fullName'] ?? '').toString().trim();
                  final email = (row['email'] ?? '').toString();
                  final mobile = (row['mobile'] ?? '').toString();
                  final action = (row['action'] ?? 'LOGIN').toString();
                  final slug = (row['eventSlug'] ?? '').toString();
                  final ts = (row['createdAt'] ?? '').toString();

                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
                      border: Border.all(color: color.withValues(alpha: 0.30)),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(10),
                            color: color.withValues(alpha: 0.16),
                          ),
                          child: Icon(
                            portal.contains('admin')
                                ? Icons.shield_rounded
                                : portal.contains('org')
                                    ? Icons.event_available_rounded
                                    : Icons.person_rounded,
                            color: color,
                            size: 19,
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
                                    child: Text(
                                      name.isNotEmpty ? name : email,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                          fontSize: 13.5, fontWeight: FontWeight.w800),
                                    ),
                                  ),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 7, vertical: 2),
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(999),
                                      color: color.withValues(alpha: 0.18),
                                    ),
                                    child: Text(
                                      _portalLabel(portal),
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.w800,
                                        color: color,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 2),
                              Text(
                                [email, if (mobile.isNotEmpty) mobile].join(' · '),
                                style: const TextStyle(
                                    fontSize: 11.5, color: VimsColors.mutedDark),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                '$action${slug.isNotEmpty ? ' ($slug)' : ''} · ${_formatTime(ts)}',
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  color: color,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                }),
            ] else ...[
              if (filteredChanges.isEmpty)
                const VimsGlassCard(
                  child: Center(
                    child: Text(
                      'No recent database changes found.',
                      style: TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
                    ),
                  ),
                )
              else
                ...filteredChanges.map((row) {
                  final table = (row['table'] ?? '').toString();
                  final action = (row['action'] ?? '').toString();
                  final title = (row['title'] ?? '').toString();
                  final detail = (row['detail'] ?? '').toString();
                  final portal = (row['portal'] ?? 'attendee').toString();
                  final ts = (row['createdAt'] ?? '').toString();
                  final color = _portalColor(portal);

                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
                      border: Border.all(color: VimsColors.gold.withValues(alpha: 0.18)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(6),
                                color: color.withValues(alpha: 0.16),
                              ),
                              child: Text(
                                table,
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  color: color,
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                action,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w800,
                                  color: VimsColors.gold,
                                ),
                              ),
                            ),
                            Text(
                              _formatTime(ts),
                              style: const TextStyle(
                                fontSize: 10,
                                color: VimsColors.mutedDark,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 5),
                        Text(
                          title,
                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                        ),
                        if (detail.isNotEmpty)
                          Text(
                            detail,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                                fontSize: 11.5, color: VimsColors.mutedDark),
                          ),
                      ],
                    ),
                  );
                }),
            ],
          ],
        ),
      ),
    );
  }

  Widget _statCard(String label, String val, Color color) {
    return VimsGlassCard(
      radius: 14,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            val,
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: color),
          ),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 10, color: VimsColors.mutedDark),
          ),
        ],
      ),
    );
  }

  Widget _viewPill(String value, String label) {
    final active = _viewTab == value;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _viewTab = value),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 9),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(11),
            color: active ? VimsColors.teal : Colors.transparent,
            border: Border.all(
              color: active ? VimsColors.teal : VimsColors.gold.withValues(alpha: 0.24),
            ),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            overflow: TextOverflow.ellipsis,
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

  Widget _filterChip(String value, String label) {
    final active = _portalFilter == value;
    return ChoiceChip(
      label: Text(
        label,
        style: TextStyle(
          fontSize: 11.5,
          fontWeight: FontWeight.w700,
          color: active ? Colors.white : null,
        ),
      ),
      selected: active,
      selectedColor: VimsColors.teal,
      onSelected: (_) => setState(() => _portalFilter = value),
    );
  }
}
