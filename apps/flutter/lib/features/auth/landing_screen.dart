import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/api_settings_sheet.dart';
import '../../core/widgets/qr_scanner_sheet.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../providers/config_provider.dart';
import '../../providers/theme_provider.dart';
import '../../services/auth_service.dart';

class LandingScreen extends ConsumerStatefulWidget {
  const LandingScreen({super.key});

  @override
  ConsumerState<LandingScreen> createState() => _LandingScreenState();
}

class _LandingScreenState extends ConsumerState<LandingScreen> {
  int _networkingNow = 0;

  @override
  void initState() {
    super.initState();
    _loadStats();
  }

  Future<void> _loadStats() async {
    final count = await ref.read(authServiceProvider).fetchNetworkingNowCount();
    if (mounted) {
      setState(() => _networkingNow = count);
    }
  }

  Future<void> _scanEventQr() async {
    final scanned = await showQrScannerSheet(context, mode: QrScanMode.event);
    if (!mounted || scanned == null || scanned.isEmpty) return;

    if (scanned.startsWith('qr:')) {
      final hash = scanned.substring(3);
      context.push('/e/$hash');
      return;
    }

    // If user scanned/pasted a raw event ID, open Attendee Login with eventId prefilled
    context.push('/auth/attendee/login?eventId=${Uri.encodeComponent(scanned)}');
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final apiUrl = ref.watch(apiBaseUrlProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            VimsLogo(size: 32),
            SizedBox(width: 10),
            Text('VIMS Events'),
          ],
        ),
        actions: [
          IconButton(
            onPressed: () => showApiSettingsSheet(context),
            icon: const Icon(Icons.dns_outlined),
            tooltip: 'API Server Settings',
          ),
          IconButton(
            onPressed: () =>
                ref.read(themeModeProvider.notifier).toggle(theme.brightness),
            icon: Icon(
              theme.brightness == Brightness.dark
                  ? Icons.light_mode_outlined
                  : Icons.dark_mode_outlined,
            ),
            tooltip: 'Toggle theme',
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 680),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                // Editorial Midnight Navy Hero Banner
                Container(
                  padding: const EdgeInsets.all(24),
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
                      color: VimsColors.sand.withValues(alpha: 0.22),
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: VimsColors.midnight.withValues(alpha: 0.25),
                        blurRadius: 24,
                        offset: const Offset(0, 10),
                      ),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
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
                              width: 8,
                              height: 8,
                              decoration: const BoxDecoration(
                                color: Color(0xFF34D399),
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text(
                              _networkingNow > 0
                                  ? '$_networkingNow people networking live'
                                  : 'One Event QR · Verified Networking',
                              style: const TextStyle(
                                color: VimsColors.sand,
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 18),
                      const Text(
                        'Every Handshake,\nA Measurable Connection.',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 28,
                          fontWeight: FontWeight.w800,
                          height: 1.15,
                          letterSpacing: -0.5,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Text(
                        'Scan an event QR code to view event details, register in seconds, and connect privately with fellow attendees.',
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.8),
                          fontSize: 14,
                          height: 1.48,
                        ),
                      ),
                      const SizedBox(height: 20),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _scanEventQr,
                          style: FilledButton.styleFrom(
                            backgroundColor: VimsColors.sand,
                            foregroundColor: VimsColors.midnight,
                          ),
                          icon: const Icon(Icons.qr_code_scanner_rounded),
                          label: const Text('Scan Event QR to Register'),
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 24),
                Text(
                  'Choose Your Portal',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 12),

                _PortalCard(
                  title: 'Attendee Portal',
                  subtitle:
                      'Join via Event QR, Event ID, or Browse. Share your digital card & discover smart matches.',
                  badge: 'QR & OTP',
                  icon: Icons.qr_code_scanner_rounded,
                  accent: VimsColors.attendeeEmerald,
                  onTap: () => context.push('/auth/attendee/login'),
                ),
                const SizedBox(height: 12),

                _PortalCard(
                  title: 'Organiser Dashboard',
                  subtitle:
                      'Create & publish events, track live attendance, send announcements, and export ROI reports.',
                  badge: 'Organiser',
                  icon: Icons.event_available_rounded,
                  accent: VimsColors.navy,
                  onTap: () => context.push('/auth/organiser/login'),
                ),
                const SizedBox(height: 12),

                _PortalCard(
                  title: 'Super Admin Panel',
                  subtitle:
                      'Platform-wide analytics, organiser management, DPDP deletion queue & audit logs.',
                  badge: 'Admin',
                  icon: Icons.admin_panel_settings_rounded,
                  accent: VimsColors.adminRose,
                  onTap: () => context.push('/auth/super-admin/login'),
                ),

                const SizedBox(height: 24),
                Center(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(10),
                    onTap: () => showApiSettingsSheet(context),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.cloud_outlined,
                            size: 14,
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          const SizedBox(width: 6),
                          Flexible(
                            child: Text(
                              'API: $apiUrl',
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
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

class _PortalCard extends StatelessWidget {
  final String title;
  final String subtitle;
  final String badge;
  final IconData icon;
  final Color accent;
  final VoidCallback onTap;

  const _PortalCard({
    required this.title,
    required this.subtitle,
    required this.badge,
    required this.icon,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: accent.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, color: accent, size: 24),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        StatusPill(label: badge, color: accent),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      subtitle,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(
                Icons.arrow_forward_ios_rounded,
                size: 16,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
