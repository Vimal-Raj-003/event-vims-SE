import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../models/auth_models.dart';
import '../../providers/auth_provider.dart';
import '../../services/auth_service.dart';

class OrganiserApplyScreen extends ConsumerStatefulWidget {
  const OrganiserApplyScreen({super.key});

  @override
  ConsumerState<OrganiserApplyScreen> createState() =>
      _OrganiserApplyScreenState();
}

class _OrganiserApplyScreenState extends ConsumerState<OrganiserApplyScreen> {
  final _orgNameCtrl = TextEditingController();
  final _contactNameCtrl = TextEditingController();
  final _contactEmailCtrl = TextEditingController();
  final _contactMobileCtrl = TextEditingController();
  final _websiteCtrl = TextEditingController();
  final _eventTypesCtrl = TextEditingController();
  final _scaleCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();

  OrganiserApplicationInfo? _existing;
  bool _loading = false;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final user = ref.read(authProvider).user;
    if (user != null) {
      _contactNameCtrl.text = user.name;
      _contactEmailCtrl.text = user.email;
      _contactMobileCtrl.text = user.mobile ?? '';
      _loadExisting();
    }
  }

  Future<void> _loadExisting() async {
    setState(() => _loading = true);
    try {
      final app =
          await ref.read(authServiceProvider).fetchMyOrganiserApplication();
      if (mounted) setState(() => _existing = app);
    } catch (_) {
      // ignore
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    _orgNameCtrl.dispose();
    _contactNameCtrl.dispose();
    _contactEmailCtrl.dispose();
    _contactMobileCtrl.dispose();
    _websiteCtrl.dispose();
    _eventTypesCtrl.dispose();
    _scaleCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_orgNameCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Please enter your organisation name.');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final created =
          await ref.read(authServiceProvider).submitOrganiserApplication(
                organisationName: _orgNameCtrl.text,
                contactName: _contactNameCtrl.text,
                contactEmail: _contactEmailCtrl.text,
                contactMobile: _contactMobileCtrl.text,
                website: _websiteCtrl.text,
                eventTypes: _eventTypesCtrl.text,
                expectedScale: _scaleCtrl.text,
                notes: _notesCtrl.text,
              );
      if (mounted) setState(() => _existing = created);
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final auth = ref.watch(authProvider);

    if (!auth.isAuthenticated) {
      return Scaffold(
        appBar: AppBar(title: const Text('Become an Organiser')),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: StatusPill(
                        label: 'Want to be an Organiser?',
                        color: VimsColors.navy,
                      ),
                    ),
                    const SizedBox(height: 14),
                    Text(
                      'Start with your VIMS Account',
                      style: theme.textTheme.headlineSmall?.copyWith(
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Create a VIMS account or sign in first, then submit your organisation details for Admin approval. Approved organisers keep full Attendee access.',
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 24),
                    FilledButton(
                      onPressed: () => context.push(
                        '/register?redirect=${Uri.encodeComponent('/organiser/apply')}&intent=organiser',
                      ),
                      child: const Text('Create Account & Continue'),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton(
                      onPressed: () => context.push(
                        '/login?redirect=${Uri.encodeComponent('/organiser/apply')}&intent=organiser',
                      ),
                      child: const Text('Login to Existing Account'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    if (auth.user!.capabilities.organiser || _existing?.status == 'APPROVED') {
      return Scaffold(
        appBar: AppBar(title: const Text('Organiser Access')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.verified_rounded,
                    size: 56, color: VimsColors.attendeeEmerald),
                const SizedBox(height: 12),
                Text(
                  'Organiser Access Approved',
                  style: theme.textTheme.titleLarge
                      ?.copyWith(fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 8),
                const Text(
                  'You can host and manage events while continuing to attend other events.',
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: () => context.go('/organiser/dashboard'),
                  child: const Text('Open Organiser Dashboard'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Register as an Organiser')),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 500),
                  child: ListView(
                    padding: const EdgeInsets.all(24),
                    children: [
                      if (_existing?.status == 'PENDING') ...[
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const StatusPill(
                                  label: 'Pending Approval',
                                  color: Colors.amber,
                                ),
                                const SizedBox(height: 12),
                                Text(
                                  'Application submitted for ${_existing!.organisationName}',
                                  style: theme.textTheme.titleMedium?.copyWith(
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                const Text(
                                  'Our Admin team is reviewing your request. Until approved, you have full Attendee access.',
                                ),
                                const SizedBox(height: 16),
                                FilledButton(
                                  onPressed: () => context.go('/attendee/home'),
                                  child: const Text('Back to Attendee Home'),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ] else ...[
                        if (_existing?.status == 'REJECTED') ...[
                          Container(
                            padding: const EdgeInsets.all(14),
                            margin: const EdgeInsets.only(bottom: 16),
                            decoration: BoxDecoration(
                              color: theme.colorScheme.errorContainer,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Text(
                              'Previous application rejected: ${_existing!.rejectionReason ?? 'Please update your details and re-apply.'}',
                              style: TextStyle(
                                color: theme.colorScheme.onErrorContainer,
                              ),
                            ),
                          ),
                        ],
                        if (_error != null) ...[
                          Text(
                            _error!,
                            style: TextStyle(color: theme.colorScheme.error),
                          ),
                          const SizedBox(height: 12),
                        ],
                        TextField(
                          controller: _orgNameCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Organisation / Company Name *',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _contactNameCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Contact Person Name *',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _contactEmailCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Contact Email *',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _contactMobileCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Contact Mobile *',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _websiteCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Website (optional)',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _eventTypesCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Types of Events (e.g. Conferences, Expos)',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _scaleCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Expected Attendee Scale (e.g. 200-500)',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _notesCtrl,
                          maxLines: 3,
                          decoration: const InputDecoration(
                            labelText: 'Additional Notes',
                          ),
                        ),
                        const SizedBox(height: 20),
                        FilledButton(
                          onPressed: _submitting ? null : _submit,
                          child: Text(
                            _submitting
                                ? 'Submitting…'
                                : 'Submit Organiser Application',
                            style: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
      ),
    );
  }
}
