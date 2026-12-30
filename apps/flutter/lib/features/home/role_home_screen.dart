import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/qr_scanner_sheet.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../providers/auth_provider.dart';

enum PortalView { attendee, organiser, admin }

class RoleHomeScreen extends ConsumerWidget {
  final PortalView portal;

  const RoleHomeScreen({super.key, required this.portal});

  Future<void> _scanEventQr(BuildContext context) async {
    final scanned = await showQrScannerSheet(context, mode: QrScanMode.event);
    if (!context.mounted || scanned == null || scanned.isEmpty) return;
    final slug = scanned.startsWith('qr:') ? scanned.substring(3) : scanned;
    context.push('/e/${Uri.encodeComponent(slug)}');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authProvider);
    final user = auth.user;
    final theme = Theme.of(context);

    if (!auth.isAuthenticated || user == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (context.mounted) context.go('/login');
      });
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    final title = switch (portal) {
      PortalView.attendee => 'Attendee Home',
      PortalView.organiser => 'Organiser Dashboard',
      PortalView.admin => 'Admin Dashboard',
    };

    final badgeLabel = switch (portal) {
      PortalView.attendee => 'ATTENDEE',
      PortalView.organiser => 'ORGANISER',
      PortalView.admin => 'ADMIN',
    };

    final badgeColor = switch (portal) {
      PortalView.attendee => VimsColors.attendeeEmerald,
      PortalView.organiser => VimsColors.navy,
      PortalView.admin => VimsColors.adminRose,
    };

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const VimsLogo(size: 30),
            const SizedBox(width: 8),
            const Text('VIMS Events'),
            const SizedBox(width: 8),
            StatusPill(label: badgeLabel, color: badgeColor),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh permissions',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: () =>
                ref.read(authProvider.notifier).refreshSessionFromServer(),
          ),
          IconButton(
            tooltip: 'Log out',
            icon: const Icon(Icons.logout_rounded),
            onPressed: () async {
              await ref.read(authProvider.notifier).logout();
              if (context.mounted) context.go('/login');
            },
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 680),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: theme.textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Signed in as ${user.name} (${user.email})',
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                        if (user.adminLoginId != null) ...[
                          const SizedBox(height: 4),
                          Text(
                            'Admin ID: ${user.adminLoginId}',
                            style: theme.textTheme.labelMedium?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                        const SizedBox(height: 14),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (user.capabilities.attendee)
                              const StatusPill(
                                label: 'Attendee Enabled',
                                color: VimsColors.attendeeEmerald,
                              ),
                            if (user.capabilities.organiser)
                              const StatusPill(
                                label: 'Organiser Enabled',
                                color: VimsColors.navy,
                              ),
                            if (user.capabilities.admin)
                              const StatusPill(
                                label: 'Admin Enabled',
                                color: VimsColors.adminRose,
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // Primary Actions by Mode
                if (portal == PortalView.attendee) ...[
                  FilledButton.icon(
                    onPressed: () => _scanEventQr(context),
                    icon: const Icon(Icons.qr_code_scanner_rounded),
                    label: const Text('Scan Event Invitation QR'),
                  ),
                  const SizedBox(height: 10),
                  if (user.capabilities.organiser)
                    OutlinedButton.icon(
                      onPressed: () => context.go('/organiser/dashboard'),
                      icon: const Icon(Icons.event_available_rounded),
                      label: const Text('Switch to Organiser Dashboard'),
                    )
                  else
                    OutlinedButton.icon(
                      onPressed: () => context.push('/organiser/apply'),
                      icon: const Icon(Icons.business_center_outlined),
                      label: const Text('Register as an Organiser'),
                    ),
                ],

                if (portal == PortalView.organiser) ...[
                  OutlinedButton.icon(
                    onPressed: () => context.go('/attendee/home'),
                    icon: const Icon(Icons.people_alt_outlined),
                    label: const Text('Switch to Attendee Mode'),
                  ),
                ],

                if (portal == PortalView.admin) ...[
                  OutlinedButton.icon(
                    onPressed: () => context.go('/attendee/home'),
                    icon: const Icon(Icons.people_alt_outlined),
                    label: const Text('Open Attendee Mode'),
                  ),
                  const SizedBox(height: 10),
                  if (user.capabilities.organiser)
                    OutlinedButton.icon(
                      onPressed: () => context.go('/organiser/dashboard'),
                      icon: const Icon(Icons.event_available_rounded),
                      label: const Text('Open Organiser Dashboard'),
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
