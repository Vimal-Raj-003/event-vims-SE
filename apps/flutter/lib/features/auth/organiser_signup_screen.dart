import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/common_states.dart';
import '../../services/auth_service.dart';

class OrganiserSignupScreen extends ConsumerStatefulWidget {
  const OrganiserSignupScreen({super.key});

  @override
  ConsumerState<OrganiserSignupScreen> createState() =>
      _OrganiserSignupScreenState();
}

class _OrganiserSignupScreenState extends ConsumerState<OrganiserSignupScreen> {
  final _nameCtrl = TextEditingController();
  final _orgCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _tokenCtrl = TextEditingController();

  bool _loading = false;
  bool _awaitingVerification = false;
  String? _error;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _orgCtrl.dispose();
    _emailCtrl.dispose();
    _mobileCtrl.dispose();
    _passwordCtrl.dispose();
    _tokenCtrl.dispose();
    super.dispose();
  }

  Future<void> _signup() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(authServiceProvider).organiserSignup(
            name: _nameCtrl.text,
            organisation: _orgCtrl.text,
            email: _emailCtrl.text,
            mobile: _mobileCtrl.text,
            password: _passwordCtrl.text,
          );
      final devToken = res['verificationToken']?.toString();
      if (devToken != null && devToken.isNotEmpty) {
        _tokenCtrl.text = devToken;
      }
      setState(() => _awaitingVerification = true);
      if (mounted) {
        showAppSnackBar(
          context,
          (res['message'] ?? 'Verification email sent!').toString(),
        );
      }
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _verifyEmail() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(authServiceProvider).verifyOrganiserEmail(
            token: _tokenCtrl.text,
            email: _emailCtrl.text,
          );
      if (!mounted) return;
      showAppSnackBar(
        context,
        (res['message'] ?? 'Email verified! You can now log in.').toString(),
      );
      context.go('/auth/organiser/login');
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resendVerification() async {
    try {
      final res = await ref
          .read(authServiceProvider)
          .resendOrganiserVerification(_emailCtrl.text);
      if (mounted) {
        showAppSnackBar(
          context,
          (res['message'] ?? 'Verification email resent.').toString(),
        );
      }
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Organiser Sign Up')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListView(
              padding: const EdgeInsets.all(24),
              children: [
                Text(
                  _awaitingVerification
                      ? 'Verify your email'
                      : 'Create organiser account',
                  style: theme.textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  _awaitingVerification
                      ? 'Paste the verification token from your email or click the link in your inbox, then log in.'
                      : 'Launch your first smart networking event in minutes.',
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

                if (!_awaitingVerification) ...[
                  TextField(
                    controller: _nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Full Name',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _orgCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Organisation / Company',
                      prefixIcon: Icon(Icons.business_outlined),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Work Email',
                      prefixIcon: Icon(Icons.email_outlined),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _mobileCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Mobile Number',
                      prefixIcon: Icon(Icons.phone_outlined),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _passwordCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Password (min 8 chars)',
                      prefixIcon: Icon(Icons.lock_outline),
                    ),
                  ),
                  const SizedBox(height: 22),
                  FilledButton(
                    onPressed: _loading ? null : _signup,
                    child: _loading
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Text('Create Account'),
                  ),
                ] else ...[
                  TextField(
                    controller: _tokenCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Verification Token',
                      prefixIcon: Icon(Icons.verified_user_outlined),
                    ),
                  ),
                  const SizedBox(height: 18),
                  FilledButton(
                    onPressed: _loading ? null : _verifyEmail,
                    child: const Text('Verify Email'),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton(
                    onPressed: _resendVerification,
                    child: const Text('Resend Verification Email'),
                  ),
                  TextButton(
                    onPressed: () => context.go('/auth/organiser/login'),
                    child: const Text('Already verified? Go to Login'),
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
