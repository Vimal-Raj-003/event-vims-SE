import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/common_states.dart';
import '../../core/widgets/qr_scanner_sheet.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../models/auth_models.dart';
import '../../services/auth_service.dart';

class AttendeeLoginScreen extends ConsumerStatefulWidget {
  final String? initialEventId;

  const AttendeeLoginScreen({super.key, this.initialEventId});

  @override
  ConsumerState<AttendeeLoginScreen> createState() =>
      _AttendeeLoginScreenState();
}

class _AttendeeLoginScreenState extends ConsumerState<AttendeeLoginScreen> {
  final _emailController = TextEditingController();
  final _eventIdController = TextEditingController();

  int _tabIndex = 0; // 0 = Event ID, 1 = Browse, 2 = QR
  bool _submitting = false;
  String? _error;

  // Event ID tab
  List<PublicEventOption> _activeEvents = [];
  bool _loadingActiveEvents = false;
  String? _selectedActiveEventId;

  // Browse tab
  List<PublicOrganiserOption> _organisers = [];
  bool _loadingOrganisers = false;
  String? _selectedOrganiserId;
  List<PublicEventOption> _organiserEvents = [];
  bool _loadingOrgEvents = false;
  String? _selectedBrowseEventId;

  @override
  void initState() {
    super.initState();
    if (widget.initialEventId != null && widget.initialEventId!.isNotEmpty) {
      _eventIdController.text = widget.initialEventId!;
    }
    _loadActiveEvents();
  }

  @override
  void dispose() {
    _emailController.dispose();
    _eventIdController.dispose();
    super.dispose();
  }

  Future<void> _loadActiveEvents() async {
    if (_activeEvents.isNotEmpty) return;
    setState(() => _loadingActiveEvents = true);
    try {
      final list = await ref.read(authServiceProvider).fetchPublicActiveEvents();
      if (mounted) setState(() => _activeEvents = list);
    } catch (_) {
      // Allow manual Event ID entry even if public fetch fails
    } finally {
      if (mounted) setState(() => _loadingActiveEvents = false);
    }
  }

  Future<void> _loadOrganisers() async {
    if (_organisers.isNotEmpty) return;
    setState(() => _loadingOrganisers = true);
    try {
      final list = await ref.read(authServiceProvider).fetchPublicOrganisers();
      if (mounted) setState(() => _organisers = list);
    } catch (_) {
      // ignore
    } finally {
      if (mounted) setState(() => _loadingOrganisers = false);
    }
  }

  Future<void> _loadOrganiserEvents(String organiserId) async {
    setState(() {
      _selectedOrganiserId = organiserId;
      _selectedBrowseEventId = null;
      _organiserEvents = [];
      _loadingOrgEvents = true;
    });
    try {
      final list =
          await ref.read(authServiceProvider).fetchOrganiserEvents(organiserId);
      if (mounted) setState(() => _organiserEvents = list);
    } catch (_) {
      // ignore
    } finally {
      if (mounted) setState(() => _loadingOrgEvents = false);
    }
  }

  String get _resolvedEventId {
    if (_tabIndex == 1) return _selectedBrowseEventId ?? '';
    return _eventIdController.text.trim();
  }

  String get _resolvedEventName {
    final id = _resolvedEventId;
    for (final e in [..._activeEvents, ..._organiserEvents]) {
      if (e.id == id) return e.name;
    }
    return 'your event';
  }

  Future<void> _openQrScanner() async {
    final scannedId = await showQrScannerSheet(
      context,
      mode: QrScanMode.event,
    );
    if (scannedId != null && mounted) {
      if (scannedId.startsWith('qr:')) {
        context.push('/e/${scannedId.substring(3)}');
        return;
      }
      setState(() {
        _eventIdController.text = scannedId;
        _selectedActiveEventId =
            _activeEvents.any((e) => e.id == scannedId) ? scannedId : null;
        _tabIndex = 0;
      });
      showAppSnackBar(context, 'Event ID filled from QR code');
    }
  }

  Future<void> _submit() async {
    final email = _emailController.text.trim();
    final eventId = _resolvedEventId;
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _error = 'Please enter a valid email address.');
      return;
    }
    if (eventId.isEmpty) {
      setState(() => _error = 'Please select or enter an event first.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final res = await ref.read(authServiceProvider).requestAttendeeOtp(
            email: email,
            eventId: eventId,
          );
      final devOtp = (res['otp'] ?? res['otpToken'])?.toString();
      if (!mounted) return;
      final qp = <String, String>{
        'email': email,
        'eventId': eventId,
        'eventName': _resolvedEventName,
        if (devOtp != null && devOtp.isNotEmpty) 'devOtp': devOtp,
      };
      final uri = Uri(path: '/auth/attendee/verify', queryParameters: qp);
      context.push(uri.toString());
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(title: const Text('Attendee Portal')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 500),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                const Align(
                  alignment: Alignment.centerLeft,
                  child: StatusPill(
                    label: 'Attendee Portal · Email OTP',
                    color: VimsColors.attendeeEmerald,
                    showDot: true,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  'Join your event',
                  style: theme.textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Enter your email and pick how to find your event.',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 20),

                if (_error != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: VimsColors.danger.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: VimsColors.danger.withValues(alpha: 0.3),
                      ),
                    ),
                    child: Text(
                      _error!,
                      style: const TextStyle(
                        color: VimsColors.danger,
                        fontSize: 13,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                ],

                TextField(
                  controller: _emailController,
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  decoration: const InputDecoration(
                    labelText: 'Email Address',
                    hintText: 'you@example.com',
                    prefixIcon: Icon(Icons.email_outlined),
                  ),
                ),
                const SizedBox(height: 20),

                Text(
                  'How do you want to find your event?',
                  style: theme.textTheme.labelLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 10),

                SegmentedButton<int>(
                  segments: const [
                    ButtonSegment(
                      value: 0,
                      label: Text('Event ID'),
                      icon: Icon(Icons.tag_rounded, size: 16),
                    ),
                    ButtonSegment(
                      value: 1,
                      label: Text('Browse'),
                      icon: Icon(Icons.search_rounded, size: 16),
                    ),
                    ButtonSegment(
                      value: 2,
                      label: Text('Scan QR'),
                      icon: Icon(Icons.qr_code_scanner_rounded, size: 16),
                    ),
                  ],
                  selected: {_tabIndex},
                  onSelectionChanged: (s) {
                    final idx = s.first;
                    setState(() => _tabIndex = idx);
                    if (idx == 0) _loadActiveEvents();
                    if (idx == 1) _loadOrganisers();
                  },
                ),
                const SizedBox(height: 16),

                if (_tabIndex == 0) ...[
                  if (_loadingActiveEvents)
                    const LinearProgressIndicator()
                  else if (_activeEvents.isNotEmpty) ...[
                    DropdownButtonFormField<String>(
                      initialValue: _selectedActiveEventId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Pick a live or upcoming event',
                        prefixIcon: Icon(Icons.event_outlined),
                      ),
                      items: _activeEvents
                          .map(
                            (e) => DropdownMenuItem(
                              value: e.id,
                              child: Text(
                                '${e.name} (${e.bucket})',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        setState(() {
                          _selectedActiveEventId = val;
                          if (val != null) _eventIdController.text = val;
                        });
                      },
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextField(
                    controller: _eventIdController,
                    onChanged: (v) {
                      if (_selectedActiveEventId != null &&
                          v.trim() != _selectedActiveEventId) {
                        setState(() => _selectedActiveEventId = null);
                      }
                    },
                    decoration: const InputDecoration(
                      labelText: 'Or paste Event ID',
                      hintText: 'Event ID from invitation or QR',
                      prefixIcon: Icon(Icons.confirmation_number_outlined),
                    ),
                  ),
                ],

                if (_tabIndex == 1) ...[
                  if (_loadingOrganisers)
                    const LinearProgressIndicator()
                  else
                    DropdownButtonFormField<String>(
                      initialValue: _selectedOrganiserId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Select Organiser',
                        prefixIcon: Icon(Icons.business_outlined),
                      ),
                      items: _organisers
                          .map(
                            (o) => DropdownMenuItem(
                              value: o.id,
                              child: Text(
                                '${o.organisation} (${o.badgeLabel})',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        if (val != null) _loadOrganiserEvents(val);
                      },
                    ),
                  const SizedBox(height: 12),
                  if (_loadingOrgEvents)
                    const LinearProgressIndicator()
                  else
                    DropdownButtonFormField<String>(
                      initialValue: _selectedBrowseEventId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Select Event',
                        prefixIcon: Icon(Icons.event_outlined),
                      ),
                      items: _organiserEvents
                          .map(
                            (e) => DropdownMenuItem(
                              value: e.id,
                              child: Text(
                                '${e.name} · ${e.venue} (${e.bucket})',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: _selectedOrganiserId == null
                          ? null
                          : (val) =>
                              setState(() => _selectedBrowseEventId = val),
                    ),
                ],

                if (_tabIndex == 2) ...[
                  Card(
                    color: VimsColors.attendeeEmerald.withValues(alpha: 0.08),
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        children: [
                          const Icon(
                            Icons.qr_code_scanner_rounded,
                            size: 44,
                            color: VimsColors.attendeeEmerald,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            'Scan Event QR Code',
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Point your camera at the organiser\'s event poster or badge QR.',
                            textAlign: TextAlign.center,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                          const SizedBox(height: 14),
                          FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: VimsColors.attendeeEmerald,
                            ),
                            onPressed: _openQrScanner,
                            icon: const Icon(Icons.camera_alt_outlined, size: 18),
                            label: const Text('Open Camera Scanner'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],

                const SizedBox(height: 24),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: VimsColors.attendeeEmerald,
                  ),
                  onPressed: _submitting ? null : _submit,
                  child: _submitting
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Text('Send 6-Digit Login Code'),
                ),
                const SizedBox(height: 12),
                Text(
                  'Tip: Check your spam/junk folder if you do not see the OTP email.',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
