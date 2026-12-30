import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/api_settings_sheet.dart';
import '../../core/widgets/qr_scanner_sheet.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../providers/auth_provider.dart';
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
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _restoreSessionIfLoggedIn();
    });
  }

  Future<void> _restoreSessionIfLoggedIn() async {
    final auth = ref.read(authProvider);
    if (!auth.isAuthenticated) return;
    final fresh =
        await ref.read(authProvider.notifier).refreshSessionFromServer();
    if (!mounted || fresh == null) return;
    final nextAuth = ref.read(authProvider);
    if (nextAuth.isAuthenticated) {
      context.go(nextAuth.defaultHomeRoute);
    }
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

    context.push('/e/${Uri.encodeComponent(scanned)}');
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
                                  : 'One VIMS Account · Verified Networking',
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
                        'Sign in once to access your Attendee Home, join events via QR, or apply to host events on VIMS.',
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.82),
                          fontSize: 14,
                          height: 1.48,
                        ),
                      ),
                      const SizedBox(height: 20),

                      // Strictly the 3 required Landing Page actions:
                      // 1. Login | 2. Create Account | 3. Want to be an Organiser?
                      Row(
                        children: [
                          Expanded(
                            child: FilledButton(
                              onPressed: () => context.push('/login'),
                              style: FilledButton.styleFrom(
                                backgroundColor: VimsColors.sand,
                                foregroundColor: VimsColors.midnight,
                                padding:
                                    const EdgeInsets.symmetric(vertical: 14),
                              ),
                              child: const Text(
                                'Login',
                                style: TextStyle(fontWeight: FontWeight.w800),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: OutlinedButton(
                              onPressed: () => context.push('/register'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: Colors.white,
                                side: BorderSide(
                                  color: Colors.white.withValues(alpha: 0.35),
                                ),
                                padding:
                                    const EdgeInsets.symmetric(vertical: 14),
                              ),
                              child: const Text(
                                'Create Account',
                                style: TextStyle(fontWeight: FontWeight.w800),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        child: TextButton.icon(
                          onPressed: () => context.push('/organiser/apply'),
                          style: TextButton.styleFrom(
                            foregroundColor: VimsColors.sand,
                            backgroundColor:
                                VimsColors.sand.withValues(alpha: 0.14),
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                              side: BorderSide(
                                color: VimsColors.sand.withValues(alpha: 0.35),
                              ),
                            ),
                          ),
                          icon: const Icon(Icons.business_center_outlined,
                              size: 18),
                          label: const Text(
                            'Want to be an Organiser?',
                            style: TextStyle(fontWeight: FontWeight.w800),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 18),
                Card(
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 18,
                      vertical: 8,
                    ),
                    leading: Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color:
                            VimsColors.attendeeEmerald.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.qr_code_scanner_rounded,
                        color: VimsColors.attendeeEmerald,
                      ),
                    ),
                    title: const Text(
                      'Have an Event Invitation QR?',
                      style: TextStyle(fontWeight: FontWeight.w800),
                    ),
                    subtitle: const Text(
                      'Scan to preview the event and join with your VIMS account.',
                    ),
                    trailing: const Icon(Icons.arrow_forward_ios_rounded,
                        size: 16),
                    onTap: _scanEventQr,
                  ),
                ),

                const SizedBox(height: 20),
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
