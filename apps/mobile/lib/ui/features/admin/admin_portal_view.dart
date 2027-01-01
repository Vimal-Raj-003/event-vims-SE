import 'dart:async';
import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../../data/services/vims_excel_export.dart';
import '../../core/liquid_nav_bar.dart';
import '../../core/vims_glass_auth.dart';
import '../../core/vims_pages.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_skeletons.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';
import 'admin_live_logins_page.dart';

/// Full-featured Super Admin Portal matching the original VIMS Admin SUPER UI:
/// Top Bar: VIMS Admin + SUPER badge | Bell (live pending count -> full-page Notifications) + VS Avatar
/// Bottom 5 Tabs: Home (Overview) | Organisers | Approvals | Events | Audit
class AdminPortalView extends StatefulWidget {
  final VimsUserSession? session;
  final bool isDark;
  final ValueChanged<bool>? onToggleDark;
  final ValueChanged<VimsUserSession> onLoggedIn;
  final VoidCallback onLogout;
  final VoidCallback onSwitchPortal;
  final ValueChanged<String>? onSelectPortal;

  const AdminPortalView({
    super.key,
    required this.session,
    this.isDark = true,
    this.onToggleDark,
    required this.onLoggedIn,
    required this.onLogout,
    required this.onSwitchPortal,
    this.onSelectPortal,
  });

  @override
  State<AdminPortalView> createState() => _AdminPortalViewState();
}

class _AdminPortalViewState extends State<AdminPortalView> {
  int _tab = 0; // 0: Home/Overview, 1: Organisers & Users, 2: Approvals & Apps, 3: Events, 4: Audit
  int _peopleSubTab = 0; // 0: Organisers, 1: Users
  int _approvalsSubTab = 0; // 0: Event Requests, 1: Organiser Applications
  bool _showNotificationsPage = false;
  bool _busy = false;
  bool _refreshing = false;
  bool _hasLoadedOnce = false;
  String? _error;
  String? _loadError;
  bool _obscurePass = true;
  Timer? _autoRefreshTimer;
  final _mainScrollCtrl = ScrollController();

  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _orgSearchCtrl = TextEditingController();
  final _userSearchCtrl = TextEditingController();
  final _eventSearchCtrl = TextEditingController();
  String _orgSearch = '';
  String _userSearch = '';
  String _eventSearch = '';
  bool _exportingReport = false;
  String _userRoleFilter = 'ALL'; // ALL | ATTENDEE | ORGANISER | ADMIN
  String _userStatusFilter = 'ALL'; // ALL | ACTIVE | SUSPENDED | BLOCKED
  String _appStatusFilter = 'PENDING'; // PENDING | ALL | APPROVED | REJECTED
  String _eventFilter = 'ALL'; // ALL | PENDING | LIVE | REJECTED

  final Set<String> _processingIds = <String>{};
  int? _lastPendingCount;

  Map<String, dynamic>? _overview;
  Map<String, dynamic>? _analytics;
  List<Map<String, dynamic>> _events = [];
  List<Map<String, dynamic>> _organisers = [];
  List<Map<String, dynamic>> _orgApps = [];
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _adminAttendees = [];

  // Exports tab filters
  String _exportEventId = 'ALL'; // ALL or eventId
  String _exportDomain = 'ALL'; // ALL or industry/domain
  String _exportDept = 'ALL'; // ALL or designation/role
  String _qrExportEventId = 'ALL'; // ALL or eventId

  @override
  void initState() {
    super.initState();
    if (widget.session?.role == 'super_admin') {
      _loadAll();
      _startAutoRefresh();
    }
  }

  @override
  void didUpdateWidget(covariant AdminPortalView oldWidget) {
    super.didUpdateWidget(oldWidget);
    final wasAdmin = oldWidget.session?.role == 'super_admin';
    final isAdmin = widget.session?.role == 'super_admin';
    final tokenChanged = oldWidget.session?.token != widget.session?.token;
    if (isAdmin && (!wasAdmin || tokenChanged)) {
      _hasLoadedOnce = false;
      _overview = null;
      _loadError = null;
      _loadAll();
      _startAutoRefresh();
    } else if (wasAdmin && !isAdmin) {
      _autoRefreshTimer?.cancel();
      _hasLoadedOnce = false;
      _overview = null;
      _analytics = null;
      _events = [];
      _organisers = [];
      _orgApps = [];
      _users = [];
      _adminAttendees = [];
      _lastPendingCount = null;
      _loadError = null;
    }
  }

  @override
  void dispose() {
    _autoRefreshTimer?.cancel();
    _mainScrollCtrl.dispose();
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _orgSearchCtrl.dispose();
    _userSearchCtrl.dispose();
    _eventSearchCtrl.dispose();
    super.dispose();
  }

  void _startAutoRefresh() {
    _autoRefreshTimer?.cancel();
    _autoRefreshTimer = Timer.periodic(const Duration(seconds: 6), (_) {
      if (mounted && widget.session?.role == 'super_admin') {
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
      final res = await VimsApiService.superAdminLogin(_emailCtrl.text.trim(), _passCtrl.text);
      final s = VimsUserSession(
        token: (res['accessToken'] ?? '').toString(),
        role: 'super_admin',
        email: _emailCtrl.text.trim(),
        name: 'Super Admin',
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
    if (widget.session?.role != 'super_admin') return;
    if (!silent) {
      setState(() {
        _refreshing = true;
        _loadError = null;
      });
    }
    try {
      final results = await Future.wait([
        VimsApiService.getAdminOverview(),
        VimsApiService.getAdminEvents(),
        VimsApiService.getAdminOrganisers(),
        VimsApiService.getAdminOrganiserApplications(),
        VimsApiService.getAdminUsers(),
        VimsApiService.getAdminAnalytics().catchError((_) => <String, dynamic>{}),
        VimsApiService.getAdminAttendees().catchError((_) => <Map<String, dynamic>>[]),
      ]);
      if (!mounted) return;
      final analytics = results[5] as Map<String, dynamic>;
      final adminAtts = results[6] as List<Map<String, dynamic>>;
      final nextEvents = results[1] as List<Map<String, dynamic>>;
      final nextOrgApps = results[3] as List<Map<String, dynamic>>;
      final nextPendingEvents =
          nextEvents.where((e) => (e['status'] ?? '') == 'PENDING_APPROVAL').length;
      final nextPendingOrgApps = nextOrgApps
          .where((a) => (a['status'] ?? '').toString().toUpperCase() == 'PENDING')
          .length;
      final nextPendingTotal = nextPendingEvents + nextPendingOrgApps;
      final prevPending = _lastPendingCount;
      _lastPendingCount = nextPendingTotal;

      setState(() {
        _overview = results[0] as Map<String, dynamic>;
        _events = nextEvents;
        _organisers = results[2] as List<Map<String, dynamic>>;
        _orgApps = nextOrgApps;
        _users = results[4] as List<Map<String, dynamic>>;
        _adminAttendees = adminAtts;
        if (analytics.isNotEmpty) _analytics = analytics;
        _hasLoadedOnce = true;
        _loadError = null;
      });

      if (prevPending != null && nextPendingTotal > prevPending && mounted) {
        final added = nextPendingTotal - prevPending;
        VimsSonner.info(
          context,
          '$added new approval request${added > 1 ? 's' : ''} received ($nextPendingTotal pending)',
          actionLabel: 'Review',
          onAction: () {
            if (!mounted) return;
            setState(() {
              _showNotificationsPage = false;
              _tab = 2;
            });
          },
        );
      }
    } catch (e) {
      if (mounted && (!silent || !_hasLoadedOnce)) {
        setState(() => _loadError = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted && !silent) setState(() => _refreshing = false);
    }
  }

  bool _isCurrentAdminUser(Map<String, dynamic> user) {
    final myEmail = (widget.session?.email ?? '').trim().toLowerCase();
    final targetEmail = (user['email'] ?? '').toString().trim().toLowerCase();
    return myEmail.isNotEmpty && targetEmail == myEmail;
  }

  List<Map<String, dynamic>> get _nonAdminUsers => _users.where((u) {
        final caps = (u['capabilities'] as Map?) ?? const {};
        final role = (u['defaultPortal'] ?? u['role'] ?? '').toString().toUpperCase();
        return caps['admin'] != true &&
            !role.contains('ADMIN') &&
            !_isCurrentAdminUser(u);
      }).toList();

  String _formatDateLabel(dynamic raw) {
    if (raw == null) return '—';
    final s = raw.toString().trim();
    if (s.isEmpty) return '—';
    final dt = DateTime.tryParse(s);
    if (dt == null) return s.length > 16 ? s.substring(0, 16) : s;
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '${dt.day.toString().padLeft(2, '0')} ${months[dt.month - 1]} ${dt.year} · $hh:$mm';
  }

  Future<bool> _approveOrganiserApp(Map<String, dynamic> app) async {
    final id = (app['id'] ?? '').toString();
    if (id.isEmpty || _processingIds.contains(id)) return false;
    final applicant = (app['contactName'] ?? (app['user'] as Map?)?['fullName'] ?? 'Applicant').toString();
    final orgName = (app['organisation'] ?? app['organisationName'] ?? '').toString();

    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Approve Organiser Application?',
      message:
          'Approve $applicant ($orgName) as an Organiser? They will be able to sign in to the Organiser Portal and submit events for approval.',
      confirmLabel: 'Approve Organiser',
      accentColor: VimsColors.teal,
      icon: Icons.verified_user_rounded,
    );
    if (confirmed != true) return false;

    setState(() => _processingIds.add(id));
    try {
      final res = await VimsApiService.approveAdminOrganiserApplication(id);
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, (res['message'] ?? 'Approved "$orgName" as Organiser!').toString());
      }
      return true;
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
      return false;
    } finally {
      if (mounted) setState(() => _processingIds.remove(id));
    }
  }

  Future<bool> _rejectOrganiserApp(Map<String, dynamic> app, {String? presetReason}) async {
    final id = (app['id'] ?? '').toString();
    if (id.isEmpty || _processingIds.contains(id)) return false;
    final applicant = (app['contactName'] ?? (app['user'] as Map?)?['fullName'] ?? 'Applicant').toString();
    final orgName = (app['organisation'] ?? app['organisationName'] ?? '').toString();

    String? finalReason = presetReason?.trim();
    if (finalReason == null) {
      final reasonCtrl = TextEditingController();
      String? validationError;
      finalReason = await showVimsGlassDialog<String>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (dCtx, setDialogState) {
            final valid = reasonCtrl.text.trim().length >= 3;
            return VimsPopupSurface(
              borderTint: VimsColors.rose,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.cancel_outlined, color: Color(0xFFF43F5E), size: 22),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text('Reject Organiser Application?',
                            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Text('$applicant · $orgName',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  TextField(
                    controller: reasonCtrl,
                    maxLines: 3,
                    onChanged: (_) => setDialogState(() {
                      if (reasonCtrl.text.trim().length >= 3) validationError = null;
                    }),
                    decoration: InputDecoration(
                      labelText: 'Rejection Reason (required, min 3 chars)',
                      hintText: 'Explain why this organiser application is rejected…',
                      errorText: validationError,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => Navigator.of(ctx).pop(null),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          child: const Text('Cancel', style: TextStyle(fontWeight: FontWeight.w700)),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ElevatedButton(
                          onPressed: () {
                            final trimmed = reasonCtrl.text.trim();
                            if (trimmed.length < 3) {
                              setDialogState(() {
                                validationError =
                                    'Please enter a rejection reason (at least 3 characters).';
                              });
                              return;
                            }
                            Navigator.of(ctx).pop(trimmed);
                          },
                          style: ElevatedButton.styleFrom(
                            backgroundColor:
                                valid ? VimsColors.rose : VimsColors.rose.withValues(alpha: 0.45),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          child: const Text('Confirm Rejection',
                              style: TextStyle(fontWeight: FontWeight.w800)),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        ),
      );
      reasonCtrl.dispose();
    }

    if (finalReason == null || finalReason.trim().length < 3) return false;

    setState(() => _processingIds.add(id));
    try {
      await VimsApiService.rejectAdminOrganiserApplication(id, reason: finalReason.trim());
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, 'Rejected organiser application for "$orgName".');
      }
      return true;
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
      return false;
    } finally {
      if (mounted) setState(() => _processingIds.remove(id));
    }
  }

  Future<void> _openOrganiserAppDetail(Map<String, dynamic> app) async {
    final changed = await pushVimsPage<bool>(
      context,
      AdminOrganiserApplicationDetailPage(
        application: app,
        formattedDate: _formatDateLabel(app['createdAt']),
        onApprove: () => _approveOrganiserApp(app),
        onReject: (reason) => _rejectOrganiserApp(app, presetReason: reason),
      ),
    );
    if (changed == true && mounted) {
      await _loadAll(silent: true);
    }
  }

  Future<bool> _changeUserStatus(Map<String, dynamic> user, String targetStatus) async {
    final id = (user['id'] ?? '').toString();
    if (id.isEmpty || _processingIds.contains(id)) return false;
    if (_isCurrentAdminUser(user) && targetStatus != 'ACTIVE') {
      if (mounted) {
        VimsSonner.show(context, 'You cannot block or suspend your own admin account.');
      }
      return false;
    }

    final name = (user['fullName'] ?? user['email'] ?? 'User').toString();
    final normalized = targetStatus.toUpperCase();
    final isActivate = normalized == 'ACTIVE';
    final actionVerb = normalized == 'BLOCKED'
        ? 'Block'
        : normalized == 'SUSPENDED'
            ? 'Suspend'
            : 'Activate / Unblock';

    final reasonCtrl = TextEditingController();
    final result = await showVimsGlassDialog<({bool confirmed, String reason})>(
      context: context,
      builder: (ctx) => VimsPopupSurface(
        borderTint: isActivate
            ? VimsColors.emerald
            : normalized == 'SUSPENDED'
                ? VimsColors.amber
                : VimsColors.rose,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('$actionVerb User Account?',
                style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
            const SizedBox(height: 10),
            Text(
              '$name (${user['email'] ?? ''})',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            Text(
              isActivate
                  ? 'Restore full login access for this user account?'
                  : 'This immediately blocks new logins and revokes active refresh sessions for this account.',
              style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark),
            ),
            if (!isActivate) ...[
              const SizedBox(height: 12),
              TextField(
                controller: reasonCtrl,
                maxLines: 2,
                decoration: InputDecoration(
                  labelText: '$actionVerb Reason (optional)',
                  hintText: 'Audit log reason…',
                ),
              ),
            ],
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.of(ctx).pop(null),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: const Text('Cancel', style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton(
                    onPressed: () => Navigator.of(ctx).pop(
                      (confirmed: true, reason: reasonCtrl.text.trim()),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isActivate
                          ? VimsColors.emerald
                          : normalized == 'SUSPENDED'
                              ? VimsColors.amber
                              : VimsColors.rose,
                      foregroundColor:
                          normalized == 'SUSPENDED' ? VimsColors.midnight : Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text('Confirm $actionVerb',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    reasonCtrl.dispose();
    if (result == null || !result.confirmed) return false;

    setState(() => _processingIds.add(id));
    try {
      if (normalized == 'BLOCKED') {
        await VimsApiService.blockAdminUser(id, reason: result.reason);
      } else if (normalized == 'ACTIVE') {
        await VimsApiService.unblockAdminUser(id);
      } else {
        await VimsApiService.setAdminUserStatus(id, normalized, reason: result.reason);
      }
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, 'Updated "$name" status to $normalized.');
      }
      return true;
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
      return false;
    } finally {
      if (mounted) setState(() => _processingIds.remove(id));
    }
  }

  Future<void> _openUserDetail(Map<String, dynamic> user) async {
    final changed = await pushVimsPage<bool>(
      context,
      AdminUserDetailPage(
        user: user,
        isCurrentAdmin: _isCurrentAdminUser(user),
        joinedLabel: _formatDateLabel(user['createdAt']),
        lastLoginLabel: _formatDateLabel(user['lastLoginAt']),
        onChangeStatus: (nextStatus) => _changeUserStatus(user, nextStatus),
      ),
    );
    if (changed == true && mounted) {
      await _loadAll(silent: true);
    }
  }

  Future<void> _approveAndShowQr(Map<String, dynamic> ev) async {
    try {
      await VimsApiService.reviewAdminEvent(ev['id'].toString(), 'approve');
      await _loadAll(silent: true);
      if (!mounted) return;
      VimsSonner.show(context, 'Approved "${ev['name']}" — Event is LIVE!');
      _showEventQrSheet(ev);
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _rejectEvent(Map<String, dynamic> ev) async {
    final reasonCtrl = TextEditingController();
    String? validationError;
    final submitted = await pushVimsPage<String>(
      context,
      VimsFullPageScaffold(
        title: 'Decline Event Request',
        subtitle: (ev['name'] ?? '').toString(),
        body: StatefulBuilder(
          builder: (pageCtx, setPageState) {
            final trimmedLen = reasonCtrl.text.trim().length;
            final valid = trimmedLen >= 3;
            return ListView(
              padding: const EdgeInsets.fromLTRB(16, 18, 16, 36),
              children: [
                VimsGlassCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text((ev['name'] ?? '').toString(),
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 3),
                      Text('${ev['organiserName'] ?? ''} · ${ev['venue'] ?? ''}',
                          style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                      const SizedBox(height: 14),
                      TextField(
                        controller: reasonCtrl,
                        maxLines: 3,
                        onChanged: (_) => setPageState(() {
                          if (reasonCtrl.text.trim().length >= 3) validationError = null;
                        }),
                        decoration: InputDecoration(
                          labelText: 'Rejection Reason (required, min 3 chars)',
                          hintText: 'Explain why this event request is being declined…',
                          errorText: validationError,
                        ),
                      ),
                      const SizedBox(height: 16),
                      ElevatedButton(
                        onPressed: () {
                          final trimmed = reasonCtrl.text.trim();
                          if (trimmed.length < 3) {
                            setPageState(() {
                              validationError =
                                  'Please enter a rejection reason (at least 3 characters).';
                            });
                            return;
                          }
                          Navigator.of(pageCtx).pop(trimmed);
                        },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: valid ? VimsColors.rose : VimsColors.rose.withValues(alpha: 0.45),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                        child: const Text('Confirm Decline', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
    reasonCtrl.dispose();
    if (submitted == null || submitted.trim().length < 3) return;
    try {
      await VimsApiService.reviewAdminEvent(
        ev['id'].toString(),
        'reject',
        reason: submitted.trim(),
      );
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, 'Declined "${ev['name']}".');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  Future<void> _confirmDeleteOrganiser(Map<String, dynamic> org) async {
    final orgName = (org['name'] ?? 'Organiser').toString();
    final orgCompany = (org['organisation'] ?? '').toString();
    final eventCount = org['eventCount'] ?? 0;
    final reasonCtrl = TextEditingController();
    bool confirmedCheck = false;

    final result = await showVimsGlassDialog<({bool confirmed, String reason})>(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (ctx, setDialogState) => VimsPopupSurface(
          borderTint: VimsColors.rose,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.delete_forever_rounded, color: Color(0xFFF43F5E), size: 22),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Delete Organiser Permanently?',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                '$orgName${orgCompany.isNotEmpty ? ' ($orgCompany)' : ''} · $eventCount active event(s).',
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              const Text(
                'This permanently removes the organiser account. Organisers with active events cannot be deleted until those events are archived.',
                style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: reasonCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Deletion Reason (optional)',
                  hintText: 'Audit log reason…',
                ),
              ),
              const SizedBox(height: 8),
              CheckboxListTile(
                value: confirmedCheck,
                onChanged: (v) => setDialogState(() => confirmedCheck = v ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                activeColor: VimsColors.rose,
                title: const Text(
                  'I confirm permanent deletion of this organiser.',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(dialogCtx).pop(null),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: const Text('Cancel', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: confirmedCheck
                          ? () => Navigator.of(dialogCtx).pop(
                                (confirmed: true, reason: reasonCtrl.text.trim()),
                              )
                          : null,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.rose,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: const Text('Delete Organiser',
                          style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    reasonCtrl.dispose();
    if (result == null || !result.confirmed) return;

    try {
      await VimsApiService.deleteAdminOrganiser(
        org['id'].toString(),
        reason: result.reason,
      );
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, 'Organiser "$orgName" deleted.');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  void _showEventQrSheet(Map<String, dynamic> ev) {
    final slug = (ev['slug'] ?? '').toString();
    final url = '${detectWebOrigin()}/?portal=attendee&event=$slug';
    pushVimsPage(
      context,
      VimsEventQrPage(
        eventName: (ev['name'] ?? 'Event QR').toString(),
        venue: (ev['venue'] ?? '').toString(),
        organiserName: (ev['organiserName'] ?? '').toString(),
        qrUrl: url,
      ),
    );
  }

  void _openAdminProfileSheet() {
    pushVimsPage(
      context,
      VimsAccountPage(
        name: 'VConnect Super Admin',
        email: widget.session?.email ?? 'admin@vims.events',
        subtitle: 'Platform Governance',
        roleLabel: 'Super Admin Console',
        badgeColor: VimsColors.rose,
        currentPortal: 'super_admin',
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

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (widget.session?.role != 'super_admin') {
      return Scaffold(
        backgroundColor: Colors.transparent,
        appBar: _buildAdminHeader(isDark, signedIn: false, pendingCount: 0),
        body: VimsGlassAuthShell(
          topOrbColor: VimsColors.rose,
          bottomOrbColor: VimsColors.gold,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 18, 16, 40),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                VimsPopIn(
                  delayMs: 0,
                  child: VimsCurvyGlassBanner(
                    accentColor: VimsColors.rose,
                    gradientColors: [
                      VimsColors.midnight.withValues(alpha: 0.94),
                      const Color(0xFF1F1633).withValues(alpha: 0.90),
                      const Color(0xFF3A1228).withValues(alpha: 0.86),
                    ],
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: VimsColors.rose.withValues(alpha: 0.22),
                            border: Border.all(color: VimsColors.rose.withValues(alpha: 0.50)),
                          ),
                          child: const Text(
                            'SUPER ADMIN',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1.2,
                              color: Color(0xFFFDA4AF),
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        const Text(
                          'Super Admin Access',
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
                    borderTint: VimsColors.rose,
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
                            labelText: 'Admin Email',
                            prefixIcon: Icon(Icons.admin_panel_settings_outlined, size: 19),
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
                          label: _busy ? 'Signing in…' : 'Access Platform Console →',
                          onPressed: _busy ? null : _login,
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
                            '← Back to Login',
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
    final pendingEvents = _events.where((e) => (e['status'] ?? '') == 'PENDING_APPROVAL').toList();
    final pendingOrgApps =
        _orgApps.where((a) => (a['status'] ?? '').toString().toUpperCase() == 'PENDING').toList();
    final totalPendingCount = pendingEvents.length + pendingOrgApps.length;
    final liveCount = _events.where((e) => (e['status'] ?? '') == 'PUBLISHED').length;

    // Full-page Instagram-style Admin Notifications (with ← Back to Overview)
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
                border: Border(bottom: BorderSide(color: VimsColors.gold.withValues(alpha: 0.16))),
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
                      child: Text('Admin Notifications',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    ),
                    IconButton(onPressed: _loadAll, icon: const Icon(Icons.refresh_rounded, size: 20)),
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
                if (pendingEvents.isEmpty && pendingOrgApps.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 40),
                    child: Center(
                      child: Text('All caught up — no pending approvals right now.',
                          style: TextStyle(color: VimsColors.mutedDark)),
                    ),
                  )
                else ...[
                  if (pendingOrgApps.isNotEmpty) ...[
                    Text('Organiser Applications (${pendingOrgApps.length})',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 8),
                    ...pendingOrgApps.map((a) => _buildOrganiserAppCard(a, isDark)),
                    const SizedBox(height: 12),
                  ],
                  if (pendingEvents.isNotEmpty) ...[
                    Text('Event Requests (${pendingEvents.length})',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 8),
                    ...pendingEvents.map((e) => _buildPendingRequestCard(e, isDark)),
                  ],
                ],
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: _buildAdminHeader(isDark, signedIn: true, pendingCount: totalPendingCount),
      body: Stack(
        children: [
          Positioned.fill(
            child: RefreshIndicator(
              onRefresh: _loadAll,
              color: VimsColors.gold,
              child: ListView(
                controller: _mainScrollCtrl,
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 116),
                children: [
                  if (_tab != 0)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: TextButton.icon(
                          key: const ValueKey('admin-back-to-overview'),
                          onPressed: () => setState(() => _tab = 0),
                          icon: Icon(
                            Icons.chevron_left_rounded,
                            size: 18,
                            color: isDark ? VimsColors.sand : VimsColors.navy,
                          ),
                          label: Text(
                            'Back to Overview',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: isDark ? VimsColors.sand : VimsColors.navy,
                            ),
                          ),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            backgroundColor: isDark
                                ? Colors.white.withValues(alpha: 0.06)
                                : Colors.white.withValues(alpha: 0.85),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(999),
                              side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.28)),
                            ),
                          ),
                        ),
                      ),
                    ),
                  if (_loadError != null)
                    Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        color: VimsColors.rose.withValues(alpha: 0.14),
                        border: Border.all(color: VimsColors.rose.withValues(alpha: 0.4)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.error_outline_rounded, color: Color(0xFFF43F5E), size: 18),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(_loadError!,
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                          ),
                          TextButton(
                            onPressed: _loadAll,
                            child: const Text('Retry', style: TextStyle(fontWeight: FontWeight.w800)),
                          ),
                        ],
                      ),
                    ),
                  if (_tab == 0) _buildOverviewTab(stats, pendingEvents, pendingOrgApps, liveCount, isDark),
                  if (_tab == 1) _buildOrganisersTab(isDark),
                  if (_tab == 2) _buildApprovalsTab(pendingEvents, pendingOrgApps, isDark),
                  if (_tab == 3) _buildAllEventsTab(isDark),
                  if (_tab == 4) _buildExportsTab(isDark),
                ],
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
                setState(() => _tab = i);
                if (_mainScrollCtrl.hasClients && _mainScrollCtrl.offset > 0) {
                  _mainScrollCtrl.animateTo(
                    0,
                    duration: const Duration(milliseconds: 300),
                    curve: Curves.easeOutCubic,
                  );
                }
              },
              items: [
                const LiquidNavItem(label: 'Home', icon: Icons.home_rounded),
                const LiquidNavItem(label: 'Organisers', icon: Icons.groups_rounded),
                LiquidNavItem(
                  label: 'Approvals',
                  icon: Icons.verified_rounded,
                  badge: totalPendingCount,
                ),
                const LiquidNavItem(label: 'Events', icon: Icons.event_note_rounded),
                const LiquidNavItem(label: 'Exports', icon: Icons.download_rounded),
              ],
            ),
          ),
        ],
      ),
    );
  }

  PreferredSizeWidget _buildAdminHeader(
    bool isDark, {
    required bool signedIn,
    required int pendingCount,
  }) {
    return PreferredSize(
      preferredSize: const Size.fromHeight(56),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          color: isDark ? VimsColors.midnight.withValues(alpha: 0.94) : VimsColors.cream,
          border: Border(bottom: BorderSide(color: VimsColors.gold.withValues(alpha: 0.16))),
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
                    onTap: () => signedIn ? setState(() => _tab = 0) : widget.onSwitchPortal(),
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
                            children: const [
                              TextSpan(text: 'VConnect '),
                              TextSpan(text: 'Admin', style: TextStyle(color: Color(0xFFF43F5E))),
                            ],
                          ),
                        ),
                        const SizedBox(width: 7),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: VimsColors.rose.withValues(alpha: 0.20),
                            border: Border.all(color: VimsColors.rose.withValues(alpha: 0.50)),
                          ),
                          child: const Text(
                            'SUPER',
                            style: TextStyle(
                              fontSize: 9,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.6,
                              color: Color(0xFFFB7185),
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
                    const SizedBox(width: 2),
                    TextButton.icon(
                      onPressed: () => pushVimsPage(context, const AdminLiveLoginsPage()),
                      icon: const Icon(Icons.bolt_rounded, size: 15, color: VimsColors.emerald),
                      label: const Text(
                        'Logins',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w800,
                          color: VimsColors.emerald,
                        ),
                      ),
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        backgroundColor: VimsColors.emerald.withValues(alpha: 0.14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
                      ),
                    ),
                    const SizedBox(width: 4),
                    IconButton(
                      onPressed: () => setState(() => _showNotificationsPage = true),
                      tooltip: 'Pending Approvals',
                      icon: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          const Icon(Icons.notifications_none_rounded, size: 22),
                          if (pendingCount > 0)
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
                                  '$pendingCount',
                                  style: const TextStyle(
                                      color: Colors.white, fontSize: 9, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    GestureDetector(
                      onTap: _openAdminProfileSheet,
                      child: const CircleAvatar(
                        radius: 16,
                        backgroundColor: VimsColors.rose,
                        child: Text('VS',
                            style: TextStyle(
                                color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800)),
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

  // ── TAB 0: PLATFORM GOVERNANCE OVERVIEW (MATCHING SCREENSHOT 4!) ──
  Widget _buildOverviewTab(
    Map stats,
    List<Map<String, dynamic>> pendingEvents,
    List<Map<String, dynamic>> pendingOrgApps,
    int liveCount,
    bool isDark,
  ) {
    final activeOrgs = _organisers.where((o) => (o['status'] ?? 'ACTIVE') == 'ACTIVE').length;
    final totalPending = pendingEvents.length + pendingOrgApps.length;
    final kpiLoading = !_hasLoadedOnce && _overview == null && _loadError == null;
    final kpiPrimaryText = isDark ? Colors.white : VimsColors.navy;
    final kpiPendingColor = isDark ? VimsColors.amber : const Color(0xFFB45309);
    final kpiLiveColor = isDark ? VimsColors.tealLight : VimsColors.teal;
    final mutedTone = isDark ? VimsColors.mutedDark : const Color(0xFF475569);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Hero Banner
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(999),
                      color: VimsColors.emerald.withValues(alpha: 0.14),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.circle, size: 7, color: VimsColors.emerald),
                        const SizedBox(width: 5),
                        Text('SUPER ADMIN CONSOLE',
                            style: TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.7,
                                color: isDark ? VimsColors.sand : VimsColors.navy)),
                      ],
                    ),
                  ),
                  OutlinedButton(
                    onPressed: _loadAll,
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                      minimumSize: Size.zero,
                    ),
                    child: Text(_refreshing ? '…' : 'Refresh',
                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              const Text('Platform Governance',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              Text('Review organiser applications, approve events & govern user accounts.',
                  style: TextStyle(fontSize: 12, color: mutedTone)),
              if (kpiLoading) ...[
                const SizedBox(height: 10),
                const ClipRRect(
                  borderRadius: BorderRadius.all(Radius.circular(999)),
                  child: LinearProgressIndicator(
                    minHeight: 3,
                    color: VimsColors.gold,
                    backgroundColor: Colors.transparent,
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 4 Governance KPIs (High-contrast across both Light and Dark themes)
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.65,
          children: [
            _kpi(
              'PENDING',
              kpiLoading ? '…' : '$totalPending',
              kpiPendingColor,
              isDark: isDark,
              subtitle: kpiLoading
                  ? 'Loading…'
                  : '${pendingEvents.length} events · ${pendingOrgApps.length} org apps',
              onTap: () => setState(() {
                _tab = 2;
                _approvalsSubTab = pendingOrgApps.isNotEmpty && pendingEvents.isEmpty ? 1 : 0;
              }),
            ),
            _kpi(
              'LIVE EVENTS',
              kpiLoading ? '…' : '$liveCount',
              kpiLiveColor,
              isDark: isDark,
              subtitle: kpiLoading
                  ? 'Loading…'
                  : 'of ${stats['totalEvents'] ?? _events.length} total',
              onTap: () => setState(() => _tab = 3),
            ),
            _kpi(
              'ORGANISERS',
              kpiLoading ? '…' : '${stats['totalOrganisers'] ?? _organisers.length}',
              kpiPrimaryText,
              isDark: isDark,
              subtitle: kpiLoading ? 'Loading…' : '$activeOrgs active',
              onTap: () => setState(() {
                _tab = 1;
                _peopleSubTab = 0;
              }),
            ),
            _kpi(
              'USERS',
              kpiLoading ? '…' : '${_nonAdminUsers.length}',
              kpiPrimaryText,
              isDark: isDark,
              subtitle: kpiLoading ? 'Loading…' : '${stats['totalAttendees'] ?? 0} attendees',
              onTap: () => setState(() {
                _tab = 1;
                _peopleSubTab = 1;
              }),
            ),
          ],
        ),
        const SizedBox(height: 12),

        // Quick Action Buttons Rows
        Row(
          children: [
            Expanded(
              child: ElevatedButton.icon(
                onPressed: () => setState(() {
                  _tab = 2;
                  _approvalsSubTab = 1;
                }),
                icon: const Icon(Icons.assignment_ind_rounded, size: 16),
                label: Text(
                  'Org Apps (${pendingOrgApps.length})',
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => setState(() {
                  _tab = 1;
                  _peopleSubTab = 1;
                }),
                icon: const Icon(Icons.manage_accounts_rounded, size: 16),
                label: Text(
                  'Users (${_nonAdminUsers.length})',
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                ),
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),

        if (_analytics != null && _analytics!.isNotEmpty) ...[
          _buildLiveEventsMonitorCard(_analytics!, isDark),
          const SizedBox(height: 14),
          _buildPlatformAnalyticsCard(_analytics!),
          const SizedBox(height: 16),
        ],

        if (pendingOrgApps.isNotEmpty) ...[
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Organiser Applications',
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                    Text('Approve or reject new organiser sign-ups',
                        style: TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
                  ],
                ),
              ),
              TextButton(
                onPressed: () => setState(() {
                  _tab = 2;
                  _approvalsSubTab = 1;
                }),
                child: const Text('Review All →', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
          const SizedBox(height: 8),
          ...pendingOrgApps.take(2).map((a) => _buildOrganiserAppCard(a, isDark)),
          const SizedBox(height: 14),
        ],

        // Live Event Requests Section
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Event Requests', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                  Text('Accept to create event & generate QR',
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(999),
                color: VimsColors.amber.withValues(alpha: 0.16),
              ),
              child: Text('${pendingEvents.length} Pending',
                  style: const TextStyle(
                      fontSize: 10.5, fontWeight: FontWeight.w800, color: VimsColors.amber)),
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (pendingEvents.isEmpty)
          VimsEmptyStateCard(
            compact: true,
            icon: Icons.verified_rounded,
            accentColor: VimsColors.emerald,
            title: 'No pending event requests',
            subtitle: 'All submitted organiser events have been reviewed.',
            actionLabel: 'View Platform Events',
            actionIcon: Icons.event_note_rounded,
            onAction: () => setState(() => _tab = 3),
          )
        else
          ...pendingEvents.take(3).map((e) => _buildPendingRequestCard(e, isDark)),

        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Expanded(
              child: Text('Platform Events',
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
            ),
            TextButton(
              onPressed: () => setState(() => _tab = 3),
              child: const Text('View All →', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
            ),
          ],
        ),
        ..._events.take(4).map((e) => _buildPlatformEventRow(e, isDark)),
      ],
    );
  }

  Widget _buildPendingRequestCard(Map<String, dynamic> e, bool isDark) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(18),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
        border: Border.all(color: VimsColors.amber.withValues(alpha: 0.40)),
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
                  color: VimsColors.amber.withValues(alpha: 0.18),
                ),
                child: const Text('Pending Approval',
                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: VimsColors.amber)),
              ),
              const SizedBox(width: 8),
              Text('${e['attendeeCount'] ?? 0} attendees',
                  style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
            ],
          ),
          const SizedBox(height: 8),
          Text((e['name'] ?? '').toString(),
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          Text('${e['organiserName'] ?? ''} · ${e['organisation'] ?? ''}',
              style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          Text((e['venue'] ?? '').toString(),
              style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: ElevatedButton(
                  onPressed: () => _approveAndShowQr(e),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: const Text('Accept & Generate QR',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton(
                  onPressed: () => _rejectEvent(e),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFF43F5E),
                    side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.45)),
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: const Text('Reject', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPlatformEventRow(Map<String, dynamic> e, bool isDark) {
    final status = (e['status'] ?? '').toString();
    final isLive = status == 'PUBLISHED';
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
        border: Border.all(color: VimsColors.gold.withValues(alpha: 0.16)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text((e['name'] ?? '').toString(),
                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                Text('${e['organiserName'] ?? ''} · ${e['venue'] ?? ''}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
                const SizedBox(height: 3),
                Text('$status · ${e['attendeeCount'] ?? 0} attendees',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      color: isLive ? VimsColors.emerald : VimsColors.amber,
                    )),
              ],
            ),
          ),
          if (isLive) ...[
            IconButton(
              onPressed: () => _exportSpecificEventReport(e),
              icon: const Icon(Icons.download_rounded, size: 20, color: VimsColors.tealLight),
              tooltip: 'Export Event Organiser + Attendees .xlsx',
            ),
            IconButton(
              onPressed: () => _openEditEventDialog(e),
              icon: const Icon(Icons.edit_outlined, size: 19, color: VimsColors.sand),
              tooltip: 'Edit Event',
            ),
            IconButton(
              onPressed: () => _showEventQrSheet(e),
              icon: const Icon(Icons.qr_code_2_rounded, color: VimsColors.gold),
              tooltip: 'Show Event QR',
            ),
          ] else if (status == 'PENDING_APPROVAL') ...[
            IconButton(
              onPressed: () => _openEditEventDialog(e),
              icon: const Icon(Icons.edit_outlined, size: 19, color: VimsColors.sand),
              tooltip: 'Edit Event',
            ),
            ElevatedButton(
              onPressed: () => _approveAndShowQr(e),
              style: ElevatedButton.styleFrom(
                backgroundColor: VimsColors.teal,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                minimumSize: Size.zero,
              ),
              child: const Text('Accept', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
            ),
          ] else ...[
            IconButton(
              onPressed: () => _exportSpecificEventReport(e),
              icon: const Icon(Icons.download_rounded, size: 20, color: VimsColors.tealLight),
              tooltip: 'Export Event .xlsx',
            ),
            IconButton(
              onPressed: () => _openEditEventDialog(e),
              icon: const Icon(Icons.edit_outlined, size: 19, color: VimsColors.sand),
              tooltip: 'Edit Event',
            ),
          ],
        ],
      ),
    );
  }

  // ── TAB 1: ORGANISERS DIRECTORY & UNIFIED USERS MANAGEMENT ──
  Widget _buildOrganisersTab(bool isDark) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSegmentedToggle(
          leftLabel: 'Organisers (${_organisers.length})',
          rightLabel: 'Users (${_nonAdminUsers.length})',
          activeIndex: _peopleSubTab,
          onSelect: (idx) => setState(() => _peopleSubTab = idx),
          isDark: isDark,
        ),
        const SizedBox(height: 12),
        if (_peopleSubTab == 0) _buildOrganisersDirectoryCard(isDark) else _buildUsersManagementCard(isDark),
      ],
    );
  }

  Widget _buildSegmentedToggle({
    required String leftLabel,
    required String rightLabel,
    required int activeIndex,
    required ValueChanged<int> onSelect,
    required bool isDark,
  }) {
    return Container(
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
              onTap: () => onSelect(0),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(10),
                  color: activeIndex == 0 ? VimsColors.teal : Colors.transparent,
                ),
                alignment: Alignment.center,
                child: Text(
                  leftLabel,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: activeIndex == 0 ? Colors.white : VimsColors.mutedDark,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: GestureDetector(
              onTap: () => onSelect(1),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(10),
                  color: activeIndex == 1 ? VimsColors.teal : Colors.transparent,
                ),
                alignment: Alignment.center,
                child: Text(
                  rightLabel,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: activeIndex == 1 ? Colors.white : VimsColors.mutedDark,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildOrganisersDirectoryCard(bool isDark) {
    final q = _orgSearch.trim().toLowerCase();
    final list = _organisers.where((o) {
      if (q.isEmpty) return true;
      return (o['name'] ?? '').toString().toLowerCase().contains(q) ||
          (o['organisation'] ?? '').toString().toLowerCase().contains(q) ||
          (o['email'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Organisers (${list.length})',
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
              IconButton(
                onPressed: _exportingReport ? null : () => _exportAdminReport('organisers'),
                tooltip: 'Export Organisers .xlsx',
                icon: const Icon(Icons.download_rounded, size: 20, color: VimsColors.tealLight),
              ),
              ElevatedButton.icon(
                onPressed: _openAddOrganiserDialog,
                icon: const Icon(Icons.add_rounded, size: 16),
                label: const Text('Add', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.gold,
                  foregroundColor: VimsColors.midnight,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                  minimumSize: Size.zero,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _orgSearchCtrl,
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search_rounded, size: 20),
              hintText: 'Search organiser name, org, or email…',
            ),
            onChanged: (v) => setState(() => _orgSearch = v),
          ),
          const SizedBox(height: 12),
          if (list.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 20),
              child: Center(
                child: Text('No organisers match your search.',
                    style: TextStyle(color: VimsColors.mutedDark)),
              ),
            )
          else
            ...list.map((o) {
              final suspended = (o['status'] ?? 'ACTIVE').toString().toUpperCase() == 'SUSPENDED';
              final emailText = (o['email'] ?? '').toString();
              final statusColor = suspended ? const Color(0xFFF43F5E) : VimsColors.emerald;
              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(14),
                  color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
                  border: Border.all(color: VimsColors.gold.withValues(alpha: 0.16)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            (o['name'] ?? '').toString(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: statusColor.withValues(alpha: 0.16),
                          ),
                          child: Text(
                            suspended ? 'SUSPENDED' : 'ACTIVE',
                            style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: statusColor,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '${o['organisation'] ?? ''} · ${o['eventCount'] ?? 0} events',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 11.5,
                        color: isDark ? VimsColors.mutedDark : const Color(0xFF475569),
                      ),
                    ),
                    const SizedBox(height: 3),
                    Tooltip(
                      message: emailText,
                      child: Text(
                        emailText,
                        maxLines: 1,
                        softWrap: false,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: isDark ? VimsColors.tealLight : VimsColors.teal,
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Divider(height: 1, color: VimsColors.gold.withValues(alpha: 0.14)),
                    const SizedBox(height: 4),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        TextButton(
                          onPressed: () async {
                            try {
                              await VimsApiService.toggleAdminOrganiser(
                                o['id'].toString(),
                                suspended ? 'ACTIVE' : 'SUSPENDED',
                              );
                              _loadAll(silent: true);
                            } catch (e) {
                              if (mounted) {
                                VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
                              }
                            }
                          },
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          child: Text(
                            suspended ? 'Activate' : 'Suspend',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: suspended ? VimsColors.emerald : const Color(0xFFF43F5E),
                            ),
                          ),
                        ),
                        const SizedBox(width: 4),
                        IconButton(
                          onPressed: () => _openEditOrganiserDialog(o),
                          tooltip: 'Edit Organiser',
                          visualDensity: VisualDensity.compact,
                          icon: Icon(
                            Icons.edit_outlined,
                            size: 19,
                            color: isDark ? VimsColors.sand : VimsColors.navy,
                          ),
                        ),
                        IconButton(
                          onPressed: () => _confirmDeleteOrganiser(o),
                          tooltip: 'Delete Organiser',
                          visualDensity: VisualDensity.compact,
                          icon: const Icon(
                            Icons.delete_outline_rounded,
                            size: 20,
                            color: Color(0xFFF43F5E),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }

  Widget _buildUsersManagementCard(bool isDark) {
    final q = _userSearch.trim().toLowerCase();
    final filtered = _nonAdminUsers.where((u) {
      final status = (u['status'] ?? 'ACTIVE').toString().toUpperCase();
      if (_userStatusFilter != 'ALL' && status != _userStatusFilter) return false;

      final caps = (u['capabilities'] as Map?) ?? const {};
      final isAttendee = caps['attendee'] == true;
      final isOrganiser = caps['organiser'] == true;
      if (_userRoleFilter == 'ATTENDEE' && !isAttendee) return false;
      if (_userRoleFilter == 'ORGANISER' && !isOrganiser) return false;

      if (q.isEmpty) return true;
      return (u['fullName'] ?? '').toString().toLowerCase().contains(q) ||
          (u['email'] ?? '').toString().toLowerCase().contains(q) ||
          (u['mobile'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Users Management (${filtered.length})',
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
              IconButton(
                onPressed: _loadAll,
                tooltip: 'Refresh Users',
                icon: const Icon(Icons.refresh_rounded, size: 19),
              ),
            ],
          ),
          const Text('Search accounts, inspect details, and govern access status.',
              style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
          const SizedBox(height: 10),
          TextField(
            controller: _userSearchCtrl,
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search_rounded, size: 20),
              hintText: 'Search name, email, or mobile…',
              suffixIcon: _userSearch.isNotEmpty
                  ? IconButton(
                      onPressed: () {
                        _userSearchCtrl.clear();
                        setState(() => _userSearch = '');
                      },
                      icon: const Icon(Icons.close_rounded, size: 18),
                    )
                  : null,
            ),
            onChanged: (v) => setState(() => _userSearch = v),
          ),
          const SizedBox(height: 10),
          const Text('Role Filter',
              style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark)),
          const SizedBox(height: 6),
          Row(
            children: ['ALL', 'ATTENDEE', 'ORGANISER'].map((r) {
              final active = _userRoleFilter == r;
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: GestureDetector(
                    onTap: () => setState(() => _userRoleFilter = r),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(9),
                        color: active ? VimsColors.navy : Colors.transparent,
                        border: Border.all(
                          color: active ? VimsColors.navy : VimsColors.gold.withValues(alpha: 0.24),
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        r == 'ALL'
                            ? 'All'
                            : r == 'ATTENDEE'
                                ? 'Attendee'
                                : 'Organiser',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 10,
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
          const SizedBox(height: 8),
          const Text('Status Filter',
              style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark)),
          const SizedBox(height: 6),
          Row(
            children: ['ALL', 'ACTIVE', 'SUSPENDED', 'BLOCKED'].map((st) {
              final active = _userStatusFilter == st;
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: GestureDetector(
                    onTap: () => setState(() => _userStatusFilter = st),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(9),
                        color: active ? VimsColors.teal : Colors.transparent,
                        border: Border.all(
                          color: active ? VimsColors.teal : VimsColors.gold.withValues(alpha: 0.24),
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        st == 'ALL'
                            ? 'All'
                            : st == 'ACTIVE'
                                ? 'Active'
                                : st == 'SUSPENDED'
                                    ? 'Suspended'
                                    : 'Blocked',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 10,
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
          const SizedBox(height: 12),
          if (_refreshing && _users.isEmpty)
            const VimsListSkeleton(count: 4, showAvatar: false, showTrailingPill: true)
          else if (filtered.isEmpty)
            VimsEmptyStateCard(
              compact: true,
              icon: Icons.manage_search_rounded,
              accentColor: VimsColors.gold,
              title: 'No matching users',
              subtitle: 'No accounts matched your current search or role/status filters.',
              actionLabel: 'Reset Filters',
              actionIcon: Icons.refresh_rounded,
              onAction: () {
                _userSearchCtrl.clear();
                setState(() {
                  _userSearch = '';
                  _userRoleFilter = 'ALL';
                  _userStatusFilter = 'ALL';
                });
              },
            )
          else
            ...filtered.map((u) => _buildUserRowCard(u, isDark)),
        ],
      ),
    );
  }

  Widget _buildUserRowCard(Map<String, dynamic> u, bool isDark) {
    final status = (u['status'] ?? 'ACTIVE').toString().toUpperCase();
    final isSelf = _isCurrentAdminUser(u);
    final caps = (u['capabilities'] as Map?) ?? const {};
    final roles = <String>[
      if (caps['admin'] == true) 'ADMIN',
      if (caps['organiser'] == true) 'ORGANISER',
      if (caps['attendee'] == true) 'ATTENDEE',
    ];
    if (roles.isEmpty) roles.add('USER');

    final Color statusColor = status == 'ACTIVE'
        ? VimsColors.emerald
        : status == 'SUSPENDED'
            ? VimsColors.amber
            : const Color(0xFFF43F5E);

    return GestureDetector(
      onTap: () => _openUserDetail(u),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
          border: Border.all(
            color: status == 'ACTIVE'
                ? VimsColors.gold.withValues(alpha: 0.16)
                : statusColor.withValues(alpha: 0.42),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          (u['fullName'] ?? 'Unnamed User').toString(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
                        ),
                      ),
                      if (isSelf) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            color: VimsColors.gold.withValues(alpha: 0.20),
                          ),
                          child: const Text(
                            'YOU',
                            style: TextStyle(
                              fontSize: 9,
                              fontWeight: FontWeight.w800,
                              color: VimsColors.gold,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(999),
                    color: statusColor.withValues(alpha: 0.16),
                  ),
                  child: Text(
                    status,
                    style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: statusColor),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 3),
            Tooltip(
              message: (u['email'] ?? '').toString(),
              child: Text(
                (u['email'] ?? '').toString(),
                maxLines: 1,
                softWrap: false,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: isDark ? VimsColors.tealLight : VimsColors.teal,
                ),
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                ...roles.map(
                  (role) => Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(8),
                      color: VimsColors.navy.withValues(alpha: 0.55),
                      border: Border.all(color: VimsColors.gold.withValues(alpha: 0.20)),
                    ),
                    child: Text(
                      role,
                      style: const TextStyle(
                        fontSize: 9.5,
                        fontWeight: FontWeight.w800,
                        color: VimsColors.sand,
                      ),
                    ),
                  ),
                ),
                Text(
                  'Joined ${_formatDateLabel(u['createdAt']).split(' · ').first}',
                  style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${u['eventsAttended'] ?? 0} attended · ${u['eventsOwned'] ?? 0} hosted',
                  style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark),
                ),
                const Text(
                  'Inspect & Manage →',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.gold,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  // ── TAB 2: PENDING APPROVALS QUEUE (EVENT REQUESTS + ORGANISER APPLICATIONS) ──
  Widget _buildApprovalsTab(
    List<Map<String, dynamic>> pendingEvents,
    List<Map<String, dynamic>> pendingOrgApps,
    bool isDark,
  ) {
    final filteredApps = _orgApps.where((a) {
      final st = (a['status'] ?? '').toString().toUpperCase();
      if (_appStatusFilter == 'ALL') return true;
      return st == _appStatusFilter;
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _buildSegmentedToggle(
          leftLabel: 'Event Requests (${pendingEvents.length})',
          rightLabel: 'Organiser Apps (${pendingOrgApps.length})',
          activeIndex: _approvalsSubTab,
          onSelect: (idx) => setState(() => _approvalsSubTab = idx),
          isDark: isDark,
        ),
        const SizedBox(height: 14),
        if (_approvalsSubTab == 0) ...[
          Text('Approval Requests (${pendingEvents.length})',
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          const Text('Accept requests, generate QR & share instantly',
              style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          const SizedBox(height: 12),
          if (pendingEvents.isEmpty)
            VimsEmptyStateCard(
              compact: true,
              icon: Icons.verified_rounded,
              accentColor: VimsColors.emerald,
              title: 'All event requests reviewed',
              subtitle: 'New event submissions from organisers will appear here for approval.',
              actionLabel: 'Browse All Events',
              actionIcon: Icons.event_note_rounded,
              onAction: () => setState(() => _tab = 3),
            )
          else
            ...pendingEvents.map((e) => _buildPendingRequestCard(e, isDark)),
        ] else ...[
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Organiser Applications (${filteredApps.length})',
                        style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    const Text('Review applicant details before granting organiser portal access.',
                        style: TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
                  ],
                ),
              ),
              IconButton(
                onPressed: _loadAll,
                tooltip: 'Refresh Applications',
                icon: const Icon(Icons.refresh_rounded, size: 20),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: ['PENDING', 'ALL', 'APPROVED', 'REJECTED'].map((st) {
              final active = _appStatusFilter == st;
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: GestureDetector(
                    onTap: () => setState(() => _appStatusFilter = st),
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
                        st == 'PENDING'
                            ? 'Pending'
                            : st == 'ALL'
                                ? 'All'
                                : st == 'APPROVED'
                                    ? 'Approved'
                                    : 'Rejected',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 10.5,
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
          const SizedBox(height: 12),
          if (_refreshing && _orgApps.isEmpty)
            const VimsListSkeleton(count: 3, showAvatar: true, showTrailingPill: true)
          else if (filteredApps.isEmpty)
            VimsEmptyStateCard(
              compact: true,
              icon: Icons.assignment_turned_in_rounded,
              accentColor: VimsColors.emerald,
              title: _appStatusFilter == 'PENDING'
                  ? 'No pending organiser applications'
                  : 'No applications in this filter',
              subtitle: _appStatusFilter == 'PENDING'
                  ? 'You are all caught up on organiser onboarding requests.'
                  : 'Switch to All to inspect past approved or rejected applications.',
              actionLabel: _appStatusFilter != 'ALL' ? 'Show All Applications' : 'Refresh',
              actionIcon: Icons.refresh_rounded,
              onAction: () {
                if (_appStatusFilter != 'ALL') {
                  setState(() => _appStatusFilter = 'ALL');
                } else {
                  _loadAll();
                }
              },
            )
          else
            ...filteredApps.map((a) => _buildOrganiserAppCard(a, isDark)),
        ],
      ],
    );
  }

  Widget _buildOrganiserAppCard(Map<String, dynamic> app, bool isDark) {
    final id = (app['id'] ?? '').toString();
    final status = (app['status'] ?? 'PENDING').toString().toUpperCase();
    final isPending = status == 'PENDING';
    final isBusy = _processingIds.contains(id);
    final applicantName =
        (app['contactName'] ?? (app['user'] as Map?)?['fullName'] ?? 'Applicant').toString();
    final orgName = (app['organisation'] ?? app['organisationName'] ?? '').toString();
    final email = (app['contactEmail'] ?? (app['user'] as Map?)?['email'] ?? '').toString();
    final mobile = (app['contactMobile'] ?? '').toString();
    final rejectionReason = (app['rejectionReason'] ?? '').toString().trim();

    final Color badgeColor = status == 'APPROVED'
        ? VimsColors.emerald
        : status == 'REJECTED'
            ? const Color(0xFFF43F5E)
            : VimsColors.amber;

    return GestureDetector(
      onTap: () => _openOrganiserAppDetail(app),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(18),
          color: isDark ? Colors.white.withValues(alpha: 0.04) : Colors.white,
          border: Border.all(color: badgeColor.withValues(alpha: 0.38)),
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
                    color: badgeColor.withValues(alpha: 0.18),
                  ),
                  child: Text(
                    status,
                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: badgeColor),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    _formatDateLabel(app['createdAt']),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark),
                  ),
                ),
                const Text(
                  'Details →',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: VimsColors.gold),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              applicantName,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
            ),
            Text(
              orgName,
              style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: VimsColors.sand),
            ),
            const SizedBox(height: 3),
            Text(
              '$email${mobile.isNotEmpty ? ' · $mobile' : ''}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
            ),
            if (status == 'REJECTED' && rejectionReason.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                'Reason: $rejectionReason',
                style: const TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFFFB7185),
                ),
              ),
            ],
            if (isPending) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    flex: 2,
                    child: ElevatedButton(
                      onPressed: isBusy ? null : () => _approveOrganiserApp(app),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.teal,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      child: Text(
                        isBusy ? 'Processing…' : 'Approve Organiser',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: isBusy ? null : () => _rejectOrganiserApp(app),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFFF43F5E),
                        side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.45)),
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      child: const Text('Reject', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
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

  Future<void> _exportAdminReport(String kind) async {
    if (_exportingReport) return;
    setState(() => _exportingReport = true);
    try {
      if (kind == 'events') {
        await VimsApiService.downloadAdminEventsExcel();
      } else if (kind == 'organisers') {
        await VimsApiService.downloadAdminOrganisersExcel();
      } else {
        await VimsApiService.downloadAdminAttendeesExcel();
      }
      if (mounted) {
        VimsSonner.show(
          context,
          kind == 'events'
              ? 'Platform Events Excel report downloaded!'
              : kind == 'organisers'
                  ? 'All Organisers Excel report downloaded!'
                  : 'Platform Attendees Excel report downloaded!',
        );
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _exportingReport = false);
    }
  }

  Future<void> _exportSpecificEventReport(Map<String, dynamic> ev) async {
    if (_exportingReport) return;
    setState(() => _exportingReport = true);
    try {
      await VimsApiService.downloadAdminSpecificEventExcel(
        ev['id'].toString(),
        (ev['slug'] ?? ev['name'] ?? 'event').toString(),
      );
      if (mounted) {
        VimsSonner.show(context, 'Downloaded Organiser + Attendees report for "${ev['name']}"!');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _exportingReport = false);
    }
  }

  Future<void> _openAddOrganiserDialog() async {
    final nameCtrl = TextEditingController();
    final orgCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final mobileCtrl = TextEditingController(text: '+91');
    final passCtrl = TextEditingController();
    final ok = await showVimsGlassDialog<bool>(
      context: context,
      builder: (ctx) => VimsPopupSurface(
        borderTint: VimsColors.gold,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Add New Organiser',
                  style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Full Name *')),
              const SizedBox(height: 8),
              TextField(controller: orgCtrl, decoration: const InputDecoration(labelText: 'Organisation *')),
              const SizedBox(height: 8),
              TextField(controller: emailCtrl, decoration: const InputDecoration(labelText: 'Email *')),
              const SizedBox(height: 8),
              TextField(controller: mobileCtrl, decoration: const InputDecoration(labelText: 'Mobile')),
              const SizedBox(height: 8),
              TextField(controller: passCtrl, obscureText: true, decoration: const InputDecoration(labelText: 'Password (min 8 chars) *')),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(ctx).pop(false),
                      child: const Text('Cancel'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () => Navigator.of(ctx).pop(true),
                      style: ElevatedButton.styleFrom(backgroundColor: VimsColors.teal, foregroundColor: Colors.white),
                      child: const Text('Create', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    if (ok == true) {
      try {
        await VimsApiService.createAdminOrganiser(
          name: nameCtrl.text,
          organisation: orgCtrl.text,
          email: emailCtrl.text,
          mobile: mobileCtrl.text,
          password: passCtrl.text,
        );
        await _loadAll(silent: true);
        if (mounted) VimsSonner.show(context, 'Organiser "${nameCtrl.text.trim()}" created!');
      } catch (e) {
        if (mounted) VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
    nameCtrl.dispose();
    orgCtrl.dispose();
    emailCtrl.dispose();
    mobileCtrl.dispose();
    passCtrl.dispose();
  }

  Future<void> _openEditOrganiserDialog(Map<String, dynamic> o) async {
    final nameCtrl = TextEditingController(text: (o['name'] ?? '').toString());
    final orgCtrl = TextEditingController(text: (o['organisation'] ?? '').toString());
    final emailCtrl = TextEditingController(text: (o['email'] ?? '').toString());
    final mobileCtrl = TextEditingController(text: (o['mobile'] ?? '').toString());
    final ok = await showVimsGlassDialog<bool>(
      context: context,
      builder: (ctx) => VimsPopupSurface(
        borderTint: VimsColors.teal,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Edit Organiser Details',
                  style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
              const SizedBox(height: 8),
              TextField(controller: orgCtrl, decoration: const InputDecoration(labelText: 'Organisation')),
              const SizedBox(height: 8),
              TextField(controller: emailCtrl, decoration: const InputDecoration(labelText: 'Email')),
              const SizedBox(height: 8),
              TextField(controller: mobileCtrl, decoration: const InputDecoration(labelText: 'Mobile')),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(ctx).pop(false),
                      child: const Text('Cancel'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () => Navigator.of(ctx).pop(true),
                      style: ElevatedButton.styleFrom(backgroundColor: VimsColors.teal, foregroundColor: Colors.white),
                      child: const Text('Save', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    if (ok == true) {
      try {
        await VimsApiService.updateAdminOrganiser(
          o['id'].toString(),
          name: nameCtrl.text,
          organisation: orgCtrl.text,
          email: emailCtrl.text,
          mobile: mobileCtrl.text,
        );
        await _loadAll(silent: true);
        if (mounted) VimsSonner.show(context, 'Organiser updated!');
      } catch (e) {
        if (mounted) VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
    nameCtrl.dispose();
    orgCtrl.dispose();
    emailCtrl.dispose();
    mobileCtrl.dispose();
  }

  Future<void> _openAddEventDialog() async {
    final nameCtrl = TextEditingController();
    final venueCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final capCtrl = TextEditingController(text: '200');
    String selectedOrgId = _organisers.isNotEmpty ? _organisers.first['id'].toString() : '';

    final ok = await showVimsGlassDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dCtx, setDialogState) => VimsPopupSurface(
          borderTint: VimsColors.gold,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Create & Publish Event',
                    style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                if (_organisers.isNotEmpty)
                  DropdownButtonFormField<String>(
                    value: selectedOrgId,
                    decoration: const InputDecoration(labelText: 'Organiser'),
                    items: _organisers
                        .map((o) => DropdownMenuItem(
                              value: o['id'].toString(),
                              child: Text('${o['organisation']} (${o['name']})', overflow: TextOverflow.ellipsis),
                            ))
                        .toList(),
                    onChanged: (v) => setDialogState(() => selectedOrgId = v ?? selectedOrgId),
                  ),
                const SizedBox(height: 8),
                TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Event Name *')),
                const SizedBox(height: 8),
                TextField(controller: venueCtrl, decoration: const InputDecoration(labelText: 'Venue *')),
                const SizedBox(height: 8),
                TextField(controller: capCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Expected Capacity')),
                const SizedBox(height: 8),
                TextField(controller: descCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Description')),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(child: OutlinedButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel'))),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () => Navigator.of(ctx).pop(true),
                        style: ElevatedButton.styleFrom(backgroundColor: VimsColors.teal, foregroundColor: Colors.white),
                        child: const Text('Create', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
    if (ok == true && nameCtrl.text.trim().isNotEmpty && venueCtrl.text.trim().isNotEmpty) {
      try {
        final now = DateTime.now().add(const Duration(days: 1));
        await VimsApiService.createAdminEvent({
          'name': nameCtrl.text.trim(),
          'venue': venueCtrl.text.trim(),
          'description': descCtrl.text.trim(),
          'expectedCount': int.tryParse(capCtrl.text.trim()) ?? 200,
          if (selectedOrgId.isNotEmpty) 'organiserId': selectedOrgId,
          'startAt': now.toIso8601String(),
          'endAt': now.add(const Duration(hours: 6)).toIso8601String(),
        });
        await _loadAll(silent: true);
        if (mounted) VimsSonner.show(context, 'Event created & published!');
      } catch (e) {
        if (mounted) VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
    nameCtrl.dispose();
    venueCtrl.dispose();
    descCtrl.dispose();
    capCtrl.dispose();
  }

  Future<void> _openEditEventDialog(Map<String, dynamic> ev) async {
    final nameCtrl = TextEditingController(text: (ev['name'] ?? '').toString());
    final venueCtrl = TextEditingController(text: (ev['venue'] ?? '').toString());
    final descCtrl = TextEditingController(text: (ev['description'] ?? '').toString());
    final capCtrl = TextEditingController(text: (ev['expectedCount'] ?? '').toString());
    String status = (ev['status'] ?? 'PUBLISHED').toString();

    final ok = await showVimsGlassDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dCtx, setDialogState) => VimsPopupSurface(
          borderTint: VimsColors.teal,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Edit Event Details',
                    style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Event Name')),
                const SizedBox(height: 8),
                TextField(controller: venueCtrl, decoration: const InputDecoration(labelText: 'Venue')),
                const SizedBox(height: 8),
                TextField(controller: capCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Expected Capacity')),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  value: ['PUBLISHED', 'PENDING_APPROVAL', 'DRAFT', 'REJECTED'].contains(status) ? status : 'PUBLISHED',
                  decoration: const InputDecoration(labelText: 'Status'),
                  items: const ['PUBLISHED', 'PENDING_APPROVAL', 'DRAFT', 'REJECTED']
                      .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                      .toList(),
                  onChanged: (v) => setDialogState(() => status = v ?? status),
                ),
                const SizedBox(height: 8),
                TextField(controller: descCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Description')),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(child: OutlinedButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel'))),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () => Navigator.of(ctx).pop(true),
                        style: ElevatedButton.styleFrom(backgroundColor: VimsColors.teal, foregroundColor: Colors.white),
                        child: const Text('Save', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
    if (ok == true) {
      try {
        await VimsApiService.updateAdminEvent(ev['id'].toString(), {
          'name': nameCtrl.text.trim(),
          'venue': venueCtrl.text.trim(),
          'description': descCtrl.text.trim(),
          if (int.tryParse(capCtrl.text.trim()) != null) 'expectedCount': int.parse(capCtrl.text.trim()),
          'status': status,
        });
        await _loadAll(silent: true);
        if (mounted) VimsSonner.show(context, 'Event updated!');
      } catch (e) {
        if (mounted) VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
    nameCtrl.dispose();
    venueCtrl.dispose();
    descCtrl.dispose();
    capCtrl.dispose();
  }

  Future<void> _confirmArchiveEvent(Map<String, dynamic> ev) async {
    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Archive Event?',
      message:
          'Archive "${ev['name']}"? Archived events are hidden from public discovery and active listings.',
      confirmLabel: 'Archive Event',
      accentColor: VimsColors.rose,
      icon: Icons.archive_outlined,
    );
    if (confirmed != true) return;
    try {
      await VimsApiService.archiveAdminEvent(ev['id'].toString());
      await _loadAll(silent: true);
      if (mounted) {
        VimsSonner.show(context, 'Archived "${ev['name']}".');
      }
    } catch (e) {
      if (mounted) {
        VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  // ── TAB 3: ALL PLATFORM EVENTS & REPORTS ──
  Widget _buildAllEventsTab(bool isDark) {
    final q = _eventSearch.trim().toLowerCase();
    final filtered = _events.where((e) {
      final st = (e['status'] ?? '').toString();
      if (_eventFilter == 'PENDING' && st != 'PENDING_APPROVAL') return false;
      if (_eventFilter == 'LIVE' && st != 'PUBLISHED') return false;
      if (_eventFilter == 'REJECTED' && st != 'REJECTED') return false;
      if (q.isEmpty) return true;
      return (e['name'] ?? '').toString().toLowerCase().contains(q) ||
          (e['venue'] ?? '').toString().toLowerCase().contains(q) ||
          (e['organiserName'] ?? '').toString().toLowerCase().contains(q) ||
          (e['organisation'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Reports & Excel Exports',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              const Text('Download real-time platform event and attendee datasets (.xlsx)',
                  style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark)),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: _exportingReport ? null : () => _exportAdminReport('events'),
                      icon: const Icon(Icons.table_chart_outlined, size: 16),
                      label: const Text('Events .xlsx', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.teal,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _exportingReport ? null : () => _exportAdminReport('attendees'),
                      icon: const Icon(Icons.people_alt_outlined, size: 16),
                      label: const Text('Attendees .xlsx', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: _exportingReport ? null : () => _exportAdminReport('organisers'),
                  icon: const Icon(Icons.business_center_outlined, size: 16),
                  label: const Text('All Organisers Report (.xlsx)',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text('All Platform Events (${filtered.length})',
                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                  ),
                  ElevatedButton.icon(
                    onPressed: _openAddEventDialog,
                    icon: const Icon(Icons.add_rounded, size: 16),
                    label: const Text('Add Event', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.gold,
                      foregroundColor: VimsColors.midnight,
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      minimumSize: Size.zero,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _eventSearchCtrl,
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search_rounded, size: 20),
                  hintText: 'Search event name, venue, or organiser…',
                  suffixIcon: _eventSearch.isNotEmpty
                      ? IconButton(
                          onPressed: () {
                            _eventSearchCtrl.clear();
                            setState(() => _eventSearch = '');
                          },
                          icon: const Icon(Icons.close_rounded, size: 18),
                        )
                      : null,
                ),
                onChanged: (v) => setState(() => _eventSearch = v),
              ),
              const SizedBox(height: 10),
              Row(
                children: ['ALL', 'PENDING', 'LIVE', 'REJECTED'].map((k) {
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
                            k == 'ALL' ? 'All' : k == 'PENDING' ? 'Pending' : k == 'LIVE' ? 'Live' : 'Rejected',
                            style: TextStyle(
                              fontSize: 10.5,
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
              const SizedBox(height: 12),
              if (filtered.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Center(
                    child: Text('No events match your current search & filter.',
                        style: TextStyle(color: VimsColors.mutedDark)),
                  ),
                )
              else
                ...filtered.map(
                  (e) => Row(
                    children: [
                      Expanded(child: _buildPlatformEventRow(e, isDark)),
                      if ((e['status'] ?? '') != 'DELETED')
                        IconButton(
                          onPressed: () => _confirmArchiveEvent(e),
                          tooltip: 'Archive Event',
                          icon: const Icon(Icons.archive_outlined, size: 19, color: VimsColors.mutedDark),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  // ── TAB 4: EXPORTS (Events, Event QR Codes, Event-wise & Filtered Attendees) ──
  Widget _buildExportsTab(bool isDark) {
    final activeEvents = _events
        .where((e) => (e['status'] ?? '').toString().toUpperCase() != 'DELETED')
        .toList();
    final eventIds = activeEvents.map((e) => (e['id'] ?? '').toString()).toSet();
    final safeExportEventId = (_exportEventId == 'ALL' || eventIds.contains(_exportEventId))
        ? _exportEventId
        : 'ALL';
    final safeQrEventId = (_qrExportEventId == 'ALL' || eventIds.contains(_qrExportEventId))
        ? _qrExportEventId
        : 'ALL';

    final eventScopedAtts = safeExportEventId == 'ALL'
        ? _adminAttendees
        : _adminAttendees.where((a) => (a['eventId'] ?? '').toString() == safeExportEventId).toList();

    final domains = <String>{
      for (final a in eventScopedAtts)
        if ((a['industry'] ?? '').toString().trim().isNotEmpty)
          (a['industry'] ?? '').toString().trim(),
    }.toList()
      ..sort();
    final depts = <String>{
      for (final a in eventScopedAtts)
        if ((a['designation'] ?? '').toString().trim().isNotEmpty)
          (a['designation'] ?? '').toString().trim(),
    }.toList()
      ..sort();

    final safeDomain = (_exportDomain == 'ALL' || domains.contains(_exportDomain))
        ? _exportDomain
        : 'ALL';
    final safeDept = (_exportDept == 'ALL' || depts.contains(_exportDept))
        ? _exportDept
        : 'ALL';

    final filteredAttendees = eventScopedAtts.where((a) {
      if (safeDomain != 'ALL' &&
          (a['industry'] ?? '').toString().trim().toLowerCase() != safeDomain.toLowerCase()) {
        return false;
      }
      if (safeDept != 'ALL' &&
          (a['designation'] ?? '').toString().trim().toLowerCase() != safeDept.toLowerCase()) {
        return false;
      }
      return true;
    }).toList();

    final qrTargetEvents = safeQrEventId == 'ALL'
        ? activeEvents
        : activeEvents.where((e) => (e['id'] ?? '').toString() == safeQrEventId).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // 1. Event QR Codes Excel Export (QR Image + Event Name)
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.qr_code_2_rounded, color: VimsColors.gold, size: 20),
                  SizedBox(width: 8),
                  Text('Export Event QR Codes',
                      style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                ],
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: safeQrEventId,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Event'),
                items: [
                  DropdownMenuItem(
                    value: 'ALL',
                    child: Text('All Events (${activeEvents.length})',
                        overflow: TextOverflow.ellipsis),
                  ),
                  ...activeEvents.map(
                    (e) => DropdownMenuItem(
                      value: (e['id'] ?? '').toString(),
                      child: Text((e['name'] ?? '').toString(), overflow: TextOverflow.ellipsis),
                    ),
                  ),
                ],
                onChanged: (v) => setState(() => _qrExportEventId = v ?? 'ALL'),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: qrTargetEvents.isEmpty
                      ? null
                      : () {
                          final fname = safeQrEventId == 'ALL'
                              ? 'vims-all-event-qrs.xls'
                              : 'vims-${(qrTargetEvents.first['slug'] ?? 'event')}-qr.xls';
                          exportEventQrsExcel(qrTargetEvents, filename: fname);
                          VimsSonner.success(
                              context, 'Exported ${qrTargetEvents.length} Event QR(s) to Excel!');
                        },
                  icon: const Icon(Icons.qr_code_rounded, size: 18),
                  label: Text(
                    'Download QR Excel (${qrTargetEvents.length})',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.gold,
                    foregroundColor: VimsColors.midnight,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // 2. Attendees Export (All or Event-wise + Domain & Department/Role filters)
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Row(
                children: [
                  Icon(Icons.people_alt_rounded, color: VimsColors.tealLight, size: 20),
                  SizedBox(width: 8),
                  Text('Export Attendees',
                      style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                ],
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: safeExportEventId,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Event'),
                items: [
                  DropdownMenuItem(
                    value: 'ALL',
                    child: Text('All Events (${_adminAttendees.length} attendees)',
                        overflow: TextOverflow.ellipsis),
                  ),
                  ...activeEvents.map(
                    (e) => DropdownMenuItem(
                      value: (e['id'] ?? '').toString(),
                      child: Text(
                        '${e['name'] ?? ''} (${e['attendeeCount'] ?? 0})',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                ],
                onChanged: (v) => setState(() {
                  _exportEventId = v ?? 'ALL';
                  _exportDomain = 'ALL';
                  _exportDept = 'ALL';
                }),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: safeDomain,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Domain / Industry'),
                      items: [
                        const DropdownMenuItem(value: 'ALL', child: Text('All Domains')),
                        ...domains.map(
                          (d) => DropdownMenuItem(
                            value: d,
                            child: Text(d, overflow: TextOverflow.ellipsis),
                          ),
                        ),
                      ],
                      onChanged: (v) => setState(() => _exportDomain = v ?? 'ALL'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: safeDept,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Department / Role'),
                      items: [
                        const DropdownMenuItem(value: 'ALL', child: Text('All Roles')),
                        ...depts.map(
                          (d) => DropdownMenuItem(
                            value: d,
                            child: Text(d, overflow: TextOverflow.ellipsis),
                          ),
                        ),
                      ],
                      onChanged: (v) => setState(() => _exportDept = v ?? 'ALL'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: _exportingReport
                      ? null
                      : () async {
                          final hasFilter = safeDomain != 'ALL' || safeDept != 'ALL';
                          if (hasFilter) {
                            if (filteredAttendees.isEmpty) {
                              VimsSonner.error(context, 'No attendees match selected filters.');
                              return;
                            }
                            exportFilteredPeopleExcel(
                              filteredAttendees,
                              filename: 'vims-attendees-filtered.xls',
                              sheetTitle: 'Filtered Attendees',
                            );
                            VimsSonner.success(
                              context,
                              'Exported ${filteredAttendees.length} filtered attendee(s)!',
                            );
                            return;
                          }
                          setState(() => _exportingReport = true);
                          try {
                            await VimsApiService.downloadAdminAttendeesExcel(
                              eventId: safeExportEventId == 'ALL' ? null : safeExportEventId,
                            );
                            if (mounted) {
                              VimsSonner.success(context, 'Attendees Excel downloaded!');
                            }
                          } catch (e) {
                            if (mounted) {
                              VimsSonner.error(context, e.toString().replaceFirst('Exception: ', ''));
                            }
                          } finally {
                            if (mounted) setState(() => _exportingReport = false);
                          }
                        },
                  icon: const Icon(Icons.download_rounded, size: 18),
                  label: Text(
                    'Download Attendees Excel (${filteredAttendees.length})',
                    style: const TextStyle(fontWeight: FontWeight.w800),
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
        ),
        const SizedBox(height: 12),

        // 3. Platform Exports (All Events & All Organisers)
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Platform Reports',
                  style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _exportingReport
                          ? null
                          : () async {
                              setState(() => _exportingReport = true);
                              try {
                                await VimsApiService.downloadAdminEventsExcel();
                                if (mounted) VimsSonner.success(context, 'Events Excel downloaded!');
                              } catch (e) {
                                if (mounted) {
                                  VimsSonner.error(
                                      context, e.toString().replaceFirst('Exception: ', ''));
                                }
                              } finally {
                                if (mounted) setState(() => _exportingReport = false);
                              }
                            },
                      icon: const Icon(Icons.event_note_rounded, size: 16),
                      label: const Text('All Events', style: TextStyle(fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _exportingReport
                          ? null
                          : () async {
                              setState(() => _exportingReport = true);
                              try {
                                await VimsApiService.downloadAdminOrganisersExcel();
                                if (mounted) {
                                  VimsSonner.success(context, 'Organisers Excel downloaded!');
                                }
                              } catch (e) {
                                if (mounted) {
                                  VimsSonner.error(
                                      context, e.toString().replaceFirst('Exception: ', ''));
                                }
                              } finally {
                                if (mounted) setState(() => _exportingReport = false);
                              }
                            },
                      icon: const Icon(Icons.groups_rounded, size: 16),
                      label: const Text('Organisers', style: TextStyle(fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildLiveEventsMonitorCard(Map<String, dynamic> analytics, bool isDark) {
    final liveList = ((analytics['liveEvents'] as List?) ?? const [])
        .whereType<Map>()
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(shape: BoxShape.circle, color: VimsColors.emerald),
              ),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  'Live Events Happening (${liveList.length})',
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
          const SizedBox(height: 3),
          const Text('Monitor live attendance & export specific event Organiser + Attendees reports',
              style: TextStyle(fontSize: 11, color: VimsColors.mutedDark)),
          const SizedBox(height: 10),
          if (liveList.isEmpty)
            const Text('No published live events right now.',
                style: TextStyle(fontSize: 12, color: VimsColors.mutedDark))
          else
            ...liveList.take(4).map((e) {
              final nowLive = e['isHappeningNow'] == true;
              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(11),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(14),
                  color: VimsColors.emerald.withValues(alpha: isDark ? 0.09 : 0.07),
                  border: Border.all(color: VimsColors.emerald.withValues(alpha: 0.34)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            nowLive ? '● LIVE NOW · ${e['name']}' : '● LIVE · ${e['name']}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                          ),
                          Text(
                            '${e['organisation'] ?? ''} · ${e['venue'] ?? ''}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                          ),
                          Text(
                            '${e['attendeeCount'] ?? 0} attendees · ${e['checkedInCount'] ?? 0} checked-in · ${e['connectionCount'] ?? 0} conns',
                            style: const TextStyle(
                                fontSize: 10.5, fontWeight: FontWeight.w700, color: VimsColors.tealLight),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: () => _exportSpecificEventReport(e),
                      tooltip: 'Export Organiser + Attendees .xlsx',
                      icon: const Icon(Icons.download_rounded, size: 20, color: VimsColors.gold),
                    ),
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }

  Widget _buildPlatformAnalyticsCard(Map<String, dynamic> analytics) {
    final trend = ((analytics['registrationTrend'] as List?) ?? const [])
        .whereType<Map>()
        .toList();
    final orgStats = ((analytics['organiserStats'] as List?) ?? const [])
        .whereType<Map>()
        .toList();
    final attByEvent = ((analytics['attendeeByEvent'] as List?) ?? const [])
        .whereType<Map>()
        .toList();
    int maxTrend = 1;
    for (final t in trend) {
      final c = (t['count'] as num?)?.toInt() ?? 0;
      if (c > maxTrend) maxTrend = c;
    }
    int maxOrgScore = 1;
    for (final o in orgStats) {
      final s = ((o['attendeeCount'] as num?)?.toInt() ?? 0) + (((o['eventCount'] as num?)?.toInt() ?? 0) * 2);
      if (s > maxOrgScore) maxOrgScore = s;
    }
    int maxEvAtt = 1;
    for (final e in attByEvent) {
      final c = (e['attendeeCount'] as num?)?.toInt() ?? 0;
      if (c > maxEvAtt) maxEvAtt = c;
    }

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Platform Analytics',
                style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(999),
                  color: VimsColors.emerald.withValues(alpha: 0.16),
                ),
                child: Text(
                  '${analytics['activeUsers'] ?? 0} Active Users',
                  style: const TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    color: VimsColors.emerald,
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
              _metricPill('Live: ${analytics['publishedEvents'] ?? analytics['liveEvents'] ?? 0}', VimsColors.tealLight),
              _metricPill('Upcoming: ${analytics['upcomingEvents'] ?? 0}', VimsColors.gold),
              _metricPill('Past: ${analytics['pastEvents'] ?? 0}', VimsColors.mutedDark),
              _metricPill('Pending: ${analytics['pendingEvents'] ?? 0}', VimsColors.amber),
              _metricPill('Rejected: ${analytics['rejectedEvents'] ?? 0}', VimsColors.rose),
              _metricPill('Checked-In: ${analytics['totalCheckedIn'] ?? 0}', VimsColors.emerald),
              _metricPill('Connections: ${analytics['totalConnections'] ?? 0}', VimsColors.royal),
            ],
          ),
          if (trend.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              '7-Day Attendee Registration Trend',
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w800,
                color: VimsColors.mutedDark,
              ),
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
                                colors: [VimsColors.rose, VimsColors.gold],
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
          if (orgStats.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Organiser Performance Analytics',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark),
            ),
            const SizedBox(height: 6),
            ...orgStats.take(4).map((o) {
              final evCnt = (o['eventCount'] as num?)?.toInt() ?? 0;
              final attCnt = (o['attendeeCount'] as num?)?.toInt() ?? 0;
              final frac = ((attCnt + evCnt * 2) / maxOrgScore).clamp(0.08, 1.0);
              return Padding(
                padding: const EdgeInsets.only(bottom: 7),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            (o['organisation'] ?? o['name'] ?? '').toString(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                          ),
                        ),
                        Text('$evCnt ev · $attCnt att',
                            style: const TextStyle(fontSize: 10.5, color: VimsColors.mutedDark)),
                      ],
                    ),
                    const SizedBox(height: 3),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(
                        value: frac,
                        minHeight: 7,
                        backgroundColor: Colors.white.withValues(alpha: 0.08),
                        valueColor: const AlwaysStoppedAnimation<Color>(VimsColors.gold),
                      ),
                    ),
                  ],
                ),
              );
            }),
          ],
          if (attByEvent.isNotEmpty) ...[
            const SizedBox(height: 12),
            const Text(
              'Attendee Turnout by Event',
              style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: VimsColors.mutedDark),
            ),
            const SizedBox(height: 6),
            ...attByEvent.take(4).map((e) {
              final attCnt = (e['attendeeCount'] as num?)?.toInt() ?? 0;
              final ciCnt = (e['checkedInCount'] as num?)?.toInt() ?? 0;
              final frac = (attCnt / maxEvAtt).clamp(0.06, 1.0);
              return Padding(
                padding: const EdgeInsets.only(bottom: 7),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            (e['name'] ?? '').toString(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                          ),
                        ),
                        Text('$attCnt reg · $ciCnt in',
                            style: const TextStyle(fontSize: 10.5, color: VimsColors.tealLight)),
                      ],
                    ),
                    const SizedBox(height: 3),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(
                        value: frac,
                        minHeight: 7,
                        backgroundColor: Colors.white.withValues(alpha: 0.08),
                        valueColor: const AlwaysStoppedAnimation<Color>(VimsColors.teal),
                      ),
                    ),
                  ],
                ),
              );
            }),
          ],
        ],
      ),
    );
  }

  Widget _metricPill(String label, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(999),
        color: color.withValues(alpha: 0.14),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: color),
      ),
    );
  }

  Widget _kpi(
    String label,
    String val,
    Color color, {
    bool isDark = true,
    String subtitle = '',
    VoidCallback? onTap,
  }) {
    final labelColor = isDark ? VimsColors.mutedDark : const Color(0xFF475569);
    return VimsGlassCard(
      radius: 18,
      padding: const EdgeInsets.all(13),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: TextStyle(
                  fontSize: 9.5, fontWeight: FontWeight.w800, letterSpacing: 0.6, color: labelColor)),
          Text(val, style: TextStyle(fontSize: 25, fontWeight: FontWeight.w800, color: color)),
          if (subtitle.isNotEmpty)
            Text(subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 10.5, color: labelColor)),
        ],
      ),
    );
  }
}

/// Dedicated Super Admin Organiser Application Inspection & Review Page
class AdminOrganiserApplicationDetailPage extends StatefulWidget {
  final Map<String, dynamic> application;
  final String formattedDate;
  final Future<bool> Function() onApprove;
  final Future<bool> Function(String reason) onReject;

  const AdminOrganiserApplicationDetailPage({
    super.key,
    required this.application,
    required this.formattedDate,
    required this.onApprove,
    required this.onReject,
  });

  @override
  State<AdminOrganiserApplicationDetailPage> createState() =>
      _AdminOrganiserApplicationDetailPageState();
}

class _AdminOrganiserApplicationDetailPageState extends State<AdminOrganiserApplicationDetailPage> {
  final _reasonCtrl = TextEditingController();
  bool _busy = false;
  bool _showRejectBox = false;
  String? _reasonError;

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _handleApprove() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final ok = await widget.onApprove();
      if (ok && mounted) Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _handleReject() async {
    if (_busy) return;
    final trimmed = _reasonCtrl.text.trim();
    if (trimmed.length < 3) {
      setState(() {
        _reasonError = 'Please enter a rejection reason (at least 3 characters).';
      });
      return;
    }
    final confirmed = await showVimsConfirmPopup(
      context: context,
      title: 'Confirm Application Rejection?',
      message: 'Reject this organiser application with reason:\n"$trimmed"',
      confirmLabel: 'Confirm Reject',
      accentColor: VimsColors.rose,
      icon: Icons.cancel_outlined,
    );
    if (confirmed != true) return;

    setState(() {
      _busy = true;
      _reasonError = null;
    });
    try {
      final ok = await widget.onReject(trimmed);
      if (ok && mounted) Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = widget.application;
    final status = (app['status'] ?? 'PENDING').toString().toUpperCase();
    final isPending = status == 'PENDING';
    final applicantName =
        (app['contactName'] ?? (app['user'] as Map?)?['fullName'] ?? 'Applicant').toString();
    final orgName = (app['organisation'] ?? app['organisationName'] ?? '').toString();
    final email = (app['contactEmail'] ?? (app['user'] as Map?)?['email'] ?? '').toString();
    final mobile = (app['contactMobile'] ?? '').toString();
    final website = (app['website'] ?? app['websiteUrl'] ?? '').toString().trim();
    final notes = (app['description'] ?? app['notes'] ?? '').toString().trim();
    final rejectionReason = (app['rejectionReason'] ?? '').toString().trim();

    final Color badgeColor = status == 'APPROVED'
        ? VimsColors.emerald
        : status == 'REJECTED'
            ? const Color(0xFFF43F5E)
            : VimsColors.amber;

    return VimsFullPageScaffold(
      title: 'Organiser Application',
      subtitle: orgName,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3.5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: badgeColor.withValues(alpha: 0.18),
                      ),
                      child: Text(
                        status,
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: badgeColor),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Submitted ${widget.formattedDate}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(applicantName, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                const SizedBox(height: 2),
                Text(orgName,
                    style: const TextStyle(
                        fontSize: 14, fontWeight: FontWeight.w700, color: VimsColors.sand)),
                const SizedBox(height: 14),
                _detailRow('Contact Email', email),
                _detailRow('Mobile Number', mobile.isEmpty ? 'Not provided' : mobile),
                if (website.isNotEmpty) _detailRow('Website', website),
                if (notes.isNotEmpty) _detailRow('About / Notes', notes),
                if (status == 'REJECTED' && rejectionReason.isNotEmpty)
                  _detailRow('Rejection Reason', rejectionReason, highlightColor: const Color(0xFFFB7185)),
              ],
            ),
          ),
          const SizedBox(height: 14),
          if (isPending)
            VimsGlassCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Review Decision',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  const Text(
                    'Approving grants Organiser Portal access immediately. Rejection preserves the reason for audit history.',
                    style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                  ),
                  const SizedBox(height: 14),
                  ElevatedButton.icon(
                    onPressed: _busy ? null : _handleApprove,
                    icon: const Icon(Icons.verified_rounded, size: 18),
                    label: Text(_busy ? 'Processing…' : 'Approve Application',
                        style: const TextStyle(fontWeight: FontWeight.w800)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (!_showRejectBox)
                    OutlinedButton.icon(
                      onPressed: _busy ? null : () => setState(() => _showRejectBox = true),
                      icon: const Icon(Icons.cancel_outlined, size: 18),
                      label: const Text('Reject Application',
                          style: TextStyle(fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFFF43F5E),
                        side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.45)),
                        padding: const EdgeInsets.symmetric(vertical: 13),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    )
                  else ...[
                    TextField(
                      controller: _reasonCtrl,
                      maxLines: 3,
                      onChanged: (_) {
                        if (_reasonCtrl.text.trim().length >= 3 && _reasonError != null) {
                          setState(() => _reasonError = null);
                        }
                      },
                      decoration: InputDecoration(
                        labelText: 'Rejection Reason (required, min 3 chars)',
                        hintText: 'Explain why this organiser application is rejected…',
                        errorText: _reasonError,
                      ),
                    ),
                    const SizedBox(height: 10),
                    ElevatedButton(
                      onPressed: _busy ? null : _handleReject,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.rose,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 13),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: Text(_busy ? 'Processing…' : 'Submit Rejection',
                          style: const TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ],
                ],
              ),
            )
          else
            VimsGlassCard(
              child: Text(
                'This application has already been $status. Processed applications cannot be re-submitted.',
                style: const TextStyle(fontSize: 12.5, color: VimsColors.mutedDark),
              ),
            ),
        ],
      ),
    );
  }

  Widget _detailRow(String label, String value, {Color? highlightColor}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label.toUpperCase(),
            style: const TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.5,
              color: VimsColors.mutedDark,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w700,
              color: highlightColor,
            ),
          ),
        ],
      ),
    );
  }
}

/// Dedicated Super Admin Unified User Detail & Account Governance Page
class AdminUserDetailPage extends StatefulWidget {
  final Map<String, dynamic> user;
  final bool isCurrentAdmin;
  final String joinedLabel;
  final String lastLoginLabel;
  final Future<bool> Function(String targetStatus) onChangeStatus;

  const AdminUserDetailPage({
    super.key,
    required this.user,
    required this.isCurrentAdmin,
    required this.joinedLabel,
    required this.lastLoginLabel,
    required this.onChangeStatus,
  });

  @override
  State<AdminUserDetailPage> createState() => _AdminUserDetailPageState();
}

class _AdminUserDetailPageState extends State<AdminUserDetailPage> {
  bool _busy = false;

  Future<void> _triggerStatus(String nextStatus) async {
    if (_busy || (widget.isCurrentAdmin && nextStatus != 'ACTIVE')) return;
    setState(() => _busy = true);
    try {
      final ok = await widget.onChangeStatus(nextStatus);
      if (ok && mounted) Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = widget.user;
    final status = (u['status'] ?? 'ACTIVE').toString().toUpperCase();
    final name = (u['fullName'] ?? 'Unnamed User').toString();
    final email = (u['email'] ?? '').toString();
    final mobile = (u['mobile'] ?? '').toString();
    final blockedReason = (u['blockedReason'] ?? '').toString().trim();
    final emailVerified = u['emailVerified'] == true;
    final caps = (u['capabilities'] as Map?) ?? const {};
    final roles = <String>[
      if (caps['admin'] == true) 'ADMIN',
      if (caps['organiser'] == true) 'ORGANISER',
      if (caps['attendee'] == true) 'ATTENDEE',
    ];
    if (roles.isEmpty) roles.add('USER');

    final Color statusColor = status == 'ACTIVE'
        ? VimsColors.emerald
        : status == 'SUSPENDED'
            ? VimsColors.amber
            : const Color(0xFFF43F5E);

    return VimsFullPageScaffold(
      title: 'User Account Details',
      subtitle: email,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
        children: [
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3.5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(999),
                        color: statusColor.withValues(alpha: 0.18),
                      ),
                      child: Text(
                        status,
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: statusColor),
                      ),
                    ),
                    if (widget.isCurrentAdmin) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(999),
                          color: VimsColors.gold.withValues(alpha: 0.20),
                        ),
                        child: const Text(
                          'YOUR ACCOUNT',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: VimsColors.gold,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 12),
                Text(name, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                Text(email, style: const TextStyle(fontSize: 13, color: VimsColors.tealLight)),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: roles
                      .map(
                        (r) => Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(8),
                            color: VimsColors.navy.withValues(alpha: 0.65),
                            border: Border.all(color: VimsColors.gold.withValues(alpha: 0.25)),
                          ),
                          child: Text(
                            r,
                            style: const TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              color: VimsColors.sand,
                            ),
                          ),
                        ),
                      )
                      .toList(),
                ),
                const SizedBox(height: 16),
                _infoLine('Mobile', mobile.isEmpty ? 'Not provided' : mobile),
                _infoLine('Email Verification', emailVerified ? 'Verified' : 'Unverified'),
                _infoLine('Registered On', widget.joinedLabel),
                _infoLine('Last Login', widget.lastLoginLabel),
                _infoLine('Events Attended', '${u['eventsAttended'] ?? 0}'),
                _infoLine('Events Hosted', '${u['eventsOwned'] ?? 0}'),
                if (blockedReason.isNotEmpty)
                  _infoLine('Status Reason', blockedReason, valueColor: const Color(0xFFFB7185)),
              ],
            ),
          ),
          const SizedBox(height: 14),
          VimsGlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Account Access Controls',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                if (widget.isCurrentAdmin) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: VimsColors.gold.withValues(alpha: 0.12),
                      border: Border.all(color: VimsColors.gold.withValues(alpha: 0.32)),
                    ),
                    child: const Text(
                      'This is your active Super Admin account. Blocking or suspending your own account is disabled for safety.',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  ),
                  const SizedBox(height: 10),
                  const OutlinedButton(
                    onPressed: null,
                    child: Text('Self-Block / Suspend Disabled'),
                  ),
                ] else ...[
                  const Text(
                    'Blocking or suspending immediately revokes refresh tokens and logs an audit trail entry.',
                    style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                  ),
                  const SizedBox(height: 12),
                  if (status != 'ACTIVE')
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: ElevatedButton.icon(
                        onPressed: _busy ? null : () => _triggerStatus('ACTIVE'),
                        icon: const Icon(Icons.check_circle_outline_rounded, size: 18),
                        label: Text(
                          _busy
                              ? 'Updating…'
                              : status == 'BLOCKED'
                                  ? 'Unblock & Activate Account'
                                  : 'Activate Account',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.emerald,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                      ),
                    ),
                  if (status != 'SUSPENDED')
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: OutlinedButton.icon(
                        onPressed: _busy ? null : () => _triggerStatus('SUSPENDED'),
                        icon: const Icon(Icons.pause_circle_outline_rounded, size: 18),
                        label: const Text('Suspend Account',
                            style: TextStyle(fontWeight: FontWeight.w800)),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: VimsColors.amber,
                          side: BorderSide(color: VimsColors.amber.withValues(alpha: 0.55)),
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                        ),
                      ),
                    ),
                  if (status != 'BLOCKED')
                    ElevatedButton.icon(
                      onPressed: _busy ? null : () => _triggerStatus('BLOCKED'),
                      icon: const Icon(Icons.block_rounded, size: 18),
                      label: const Text('Block Account',
                          style: TextStyle(fontWeight: FontWeight.w800)),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.rose,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 13),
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

  Widget _infoLine(String label, String value, {Color? valueColor}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 9),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 126,
            child: Text(
              label,
              style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark, fontWeight: FontWeight.w600),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: valueColor),
            ),
          ),
        ],
      ),
    );
  }
}
