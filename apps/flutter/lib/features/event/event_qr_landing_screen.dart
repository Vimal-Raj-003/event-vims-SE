import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../services/auth_service.dart';

class EventQrLandingScreen extends ConsumerStatefulWidget {
  final String eventSlug;

  const EventQrLandingScreen({super.key, required this.eventSlug});

  @override
  ConsumerState<EventQrLandingScreen> createState() =>
      _EventQrLandingScreenState();
}

class _EventQrLandingScreenState extends ConsumerState<EventQrLandingScreen> {
  QrResolvedEvent? _event;
  bool _loading = true;
  String? _error;

  String get _shortHash {
    final clean = widget.eventSlug.trim();
    if (clean.contains('-')) {
      return clean.split('-').last.trim();
    }
    return clean;
  }

  @override
  void initState() {
    super.initState();
    _resolveEvent();
  }

  Future<void> _resolveEvent() async {
    if (_shortHash.isEmpty) {
      setState(() {
        _error = 'Invalid QR code link.';
        _loading = false;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final event =
          await ref.read(authServiceProvider).resolveEventQr(_shortHash);
      if (mounted) {
        setState(() {
          _event = event;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = extractApiError(
            e,
            fallback: 'This QR code is invalid or the event has ended.',
          );
          _loading = false;
        });
      }
    }
  }

  String _statusLabel(QrResolvedEvent event) {
    final now = DateTime.now();
    final start = DateTime.tryParse(event.startAt);
    final end = DateTime.tryParse(event.endAt);
    if (start != null && end != null) {
      if (now.isAfter(start) && now.isBefore(end)) return 'Live Now';
      if (now.isBefore(start)) return 'Upcoming Event';
      return 'Completed Event';
    }
    return 'Verified Event';
  }

  String _formatDate(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return 'Date TBA';
    return DateFormat('EEE, d MMM yyyy').format(dt);
  }

  String _formatTimeRange(String startIso, String endIso) {
    final start = DateTime.tryParse(startIso)?.toLocal();
    final end = DateTime.tryParse(endIso)?.toLocal();
    if (start == null) return '';
    final s = DateFormat('h:mm a').format(start);
    if (end == null) return s;
    return '$s – ${DateFormat('h:mm a').format(end)}';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Event Details'),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          onPressed: () =>
              context.canPop() ? context.pop() : context.go('/'),
        ),
      ),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null || _event == null
                ? _ErrorView(
                    message: _error ?? 'Event not found.',
                    onRetry: _resolveEvent,
                    onBrowse: () => context.go('/auth/attendee/login'),
                  )
                : _buildContent(context, theme, _event!),
      ),
    );
  }

  Widget _buildContent(
    BuildContext context,
    ThemeData theme,
    QrResolvedEvent event,
  ) {
    final status = _statusLabel(event);
    final dateText = _formatDate(event.startAt);
    final timeText = _formatTimeRange(event.startAt, event.endAt);

    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
          children: [
            // Editorial Midnight Navy Hero Banner
            Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(26),
                gradient: const LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [
                    VimsColors.midnight,
                    VimsColors.navy,
                    VimsColors.royal,
                  ],
                ),
                border: Border.all(
                  color: VimsColors.sand.withValues(alpha: 0.25),
                ),
                boxShadow: [
                  BoxShadow(
                    color: VimsColors.midnight.withValues(alpha: 0.22),
                    blurRadius: 24,
                    offset: const Offset(0, 10),
                  ),
                ],
              ),
              padding: const EdgeInsets.all(22),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(
                            color: VimsColors.sand.withValues(alpha: 0.25),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              width: 7,
                              height: 7,
                              decoration: const BoxDecoration(
                                color: Color(0xFF34D399),
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 7),
                            Text(
                              status,
                              style: const TextStyle(
                                color: VimsColors.sand,
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Text(
                        'OFFICIAL EVENT QR',
                        style: TextStyle(
                          color: VimsColors.sand.withValues(alpha: 0.7),
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 1.4,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),

                  // Emblem + Title
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 58,
                        height: 58,
                        decoration: BoxDecoration(
                          color: VimsColors.sand,
                          borderRadius: BorderRadius.circular(16),
                        ),
                        alignment: Alignment.center,
                        child: event.brandLogoUrl != null &&
                                event.brandLogoUrl!.isNotEmpty
                            ? ClipRRect(
                                borderRadius: BorderRadius.circular(14),
                                child: Image.network(
                                  event.brandLogoUrl!,
                                  width: 54,
                                  height: 54,
                                  fit: BoxFit.contain,
                                  errorBuilder: (_, __, ___) => Text(
                                    event.name.isNotEmpty
                                        ? event.name[0].toUpperCase()
                                        : 'V',
                                    style: const TextStyle(
                                      color: VimsColors.midnight,
                                      fontSize: 24,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                ),
                              )
                            : Text(
                                event.name.isNotEmpty
                                    ? event.name[0].toUpperCase()
                                    : 'V',
                                style: const TextStyle(
                                  color: VimsColors.midnight,
                                  fontSize: 24,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'YOU ARE INVITED TO NETWORK',
                              style: TextStyle(
                                color: VimsColors.bronzeLight,
                                fontSize: 10,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 1.3,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              event.name,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 22,
                                fontWeight: FontWeight.w800,
                                height: 1.18,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),

                  // Date & Venue info tiles
                  _HeroMetaTile(
                    icon: Icons.calendar_today_rounded,
                    label: 'DATE & TIME',
                    value: timeText.isNotEmpty
                        ? '$dateText · $timeText'
                        : dateText,
                  ),
                  const SizedBox(height: 10),
                  _HeroMetaTile(
                    icon: Icons.location_on_outlined,
                    label: 'VENUE',
                    value: event.venue.isNotEmpty ? event.venue : 'Event Venue',
                  ),
                ],
              ),
            ),

            // About card
            if (event.description.trim().isNotEmpty) ...[
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'ABOUT THIS EVENT',
                        style: TextStyle(
                          color: VimsColors.bronze,
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 1.5,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        event.description,
                        style: theme.textTheme.bodyMedium?.copyWith(
                          height: 1.55,
                          color: theme.colorScheme.onSurface
                              .withValues(alpha: 0.82),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],

            // 3-step onboarding preview
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: const [
                    Text(
                      'HOW REGISTRATION WORKS',
                      style: TextStyle(
                        color: VimsColors.bronze,
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 1.5,
                      ),
                    ),
                    SizedBox(height: 14),
                    _StepItem(
                      number: '01',
                      title: 'Complete quick registration',
                      subtitle:
                          'Add your name, role, company, and email in under 30 seconds.',
                    ),
                    SizedBox(height: 12),
                    _StepItem(
                      number: '02',
                      title: 'Enter the private attendee directory',
                      subtitle:
                          'Discover peers, founders, and partners attending this event.',
                    ),
                    SizedBox(height: 12),
                    _StepItem(
                      number: '03',
                      title: 'Connect with mutual privacy',
                      subtitle:
                          'Phone and email stay hidden until both sides accept.',
                    ),
                  ],
                ),
              ),
            ),

            const SizedBox(height: 22),

            // Primary CTA
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: () {
                  context.push(
                    '/event/register?eventId=${Uri.encodeComponent(event.id)}&eventName=${Uri.encodeComponent(event.name)}',
                  );
                },
                icon: const Icon(Icons.how_to_reg_rounded, size: 19),
                label: const Text('Register for This Event'),
              ),
            ),
            const SizedBox(height: 10),

            // Secondary CTA
            SizedBox(
              width: double.infinity,
              child: OutlinedButton(
                onPressed: () {
                  context.push(
                    '/auth/attendee/login?eventId=${Uri.encodeComponent(event.id)}',
                  );
                },
                child: const Text('Already Registered? Log In'),
              ),
            ),

            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(
                  Icons.verified_user_outlined,
                  size: 14,
                  color: VimsColors.success,
                ),
                const SizedBox(width: 6),
                Text(
                  'Powered by VIMS Enterprise · DPDP-compliant privacy',
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: VimsColors.lightMuted,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _HeroMetaTile extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;

  const _HeroMetaTile({
    required this.icon,
    required this.label,
    required this.value,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: VimsColors.sand.withValues(alpha: 0.18),
        ),
      ),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: VimsColors.sand.withValues(alpha: 0.15),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: VimsColors.sand, size: 17),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    color: VimsColors.sand.withValues(alpha: 0.72),
                    fontSize: 9.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.2,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  value,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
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

class _StepItem extends StatelessWidget {
  final String number;
  final String title;
  final String subtitle;

  const _StepItem({
    required this.number,
    required this.title,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 30,
          height: 30,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: VimsColors.linen,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: VimsColors.lightBorder),
          ),
          child: Text(
            number,
            style: const TextStyle(
              color: VimsColors.navy,
              fontSize: 11,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: theme.textTheme.bodyMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                subtitle,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: VimsColors.lightMuted,
                  height: 1.4,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _ErrorView extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  final VoidCallback onBrowse;

  const _ErrorView({
    required this.message,
    required this.onRetry,
    required this.onBrowse,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 60,
              height: 60,
              decoration: BoxDecoration(
                color: VimsColors.danger.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(18),
              ),
              child: const Icon(
                Icons.qr_code_2_rounded,
                color: VimsColors.danger,
                size: 30,
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              'QR Code Unavailable',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(color: VimsColors.lightMuted),
            ),
            const SizedBox(height: 20),
            FilledButton(
              onPressed: onRetry,
              child: const Text('Try Again'),
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: onBrowse,
              child: const Text('Browse Events or Enter Code'),
            ),
          ],
        ),
      ),
    );
  }
}
