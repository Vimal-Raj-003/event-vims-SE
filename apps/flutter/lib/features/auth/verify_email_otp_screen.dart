import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../providers/auth_provider.dart';
import '../../services/auth_service.dart';

class VerifyEmailOtpScreen extends ConsumerStatefulWidget {
  final String email;
  final String? devOtp;
  final String? redirectTo;
  final String? intent;

  const VerifyEmailOtpScreen({
    super.key,
    required this.email,
    this.devOtp,
    this.redirectTo,
    this.intent,
  });

  @override
  ConsumerState<VerifyEmailOtpScreen> createState() =>
      _VerifyEmailOtpScreenState();
}

class _VerifyEmailOtpScreenState extends ConsumerState<VerifyEmailOtpScreen> {
  final _otpController = TextEditingController();
  bool _loading = false;
  bool _resending = false;
  int _cooldown = 60;
  Timer? _timer;
  String? _error;
  String? _info;

  @override
  void initState() {
    super.initState();
    if (widget.devOtp != null && widget.devOtp!.isNotEmpty) {
      _otpController.text = widget.devOtp!;
      _info = 'Verification code sent (Dev OTP: ${widget.devOtp})';
    }
    _startCooldown();
  }

  void _startCooldown() {
    _timer?.cancel();
    setState(() => _cooldown = 60);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_cooldown <= 1) {
        t.cancel();
        setState(() => _cooldown = 0);
      } else {
        setState(() => _cooldown -= 1);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _otpController.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    if (_otpController.text.trim().length != 6) {
      setState(() => _error = 'Please enter the 6-digit OTP.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await ref.read(authServiceProvider).verifyEmailOtp(
            email: widget.email,
            otp: _otpController.text,
          );
      await ref.read(authProvider.notifier).setSession(
            user: result.user,
            tokens: result.tokens,
            activeEventId: result.user.eventId,
            profileCompleted: true,
          );
      if (!mounted) return;
      if (widget.redirectTo != null && widget.redirectTo!.startsWith('/')) {
        context.go(widget.redirectTo!);
        return;
      }
      if (widget.intent == 'organiser') {
        context.go('/organiser/apply');
        return;
      }
      context.go('/attendee/home');
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resend() async {
    if (_cooldown > 0 || _resending) return;
    setState(() {
      _resending = true;
      _error = null;
    });
    try {
      final res =
          await ref.read(authServiceProvider).resendEmailOtp(widget.email);
      final devOtp = (res['devOtp'] ?? res['otp']) as String?;
      setState(() {
        _info = devOtp != null
            ? 'New OTP sent (Dev OTP: $devOtp)'
            : 'A new 6-digit OTP was sent to ${widget.email}';
      });
      _startCooldown();
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _resending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Verify Email')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: ListView(
              padding: const EdgeInsets.all(24),
              children: [
                const Align(
                  alignment: Alignment.centerLeft,
                  child: StatusPill(
                    label: '6-Digit Email OTP',
                    color: VimsColors.attendeeEmerald,
                  ),
                ),
                const SizedBox(height: 14),
                Text(
                  'Enter verification code',
                  style: theme.textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'We sent a 6-digit code to ${widget.email}.',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 20),
                if (_info != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: VimsColors.attendeeEmerald.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      _info!,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                if (_error != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: theme.colorScheme.errorContainer,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      _error!,
                      style: TextStyle(
                        color: theme.colorScheme.onErrorContainer,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                TextField(
                  controller: _otpController,
                  maxLength: 6,
                  keyboardType: TextInputType.number,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 8,
                  ),
                  decoration: const InputDecoration(
                    labelText: '6-Digit OTP',
                    counterText: '',
                  ),
                ),
                const SizedBox(height: 18),
                FilledButton(
                  onPressed: _loading ? null : _verify,
                  style: FilledButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 15),
                  ),
                  child: _loading
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text(
                          'Verify & Activate Account',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                ),
                const SizedBox(height: 12),
                TextButton(
                  onPressed: _cooldown > 0 || _resending ? null : _resend,
                  child: Text(
                    _cooldown > 0
                        ? 'Resend OTP in ${_cooldown}s'
                        : 'Resend 6-digit OTP',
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
