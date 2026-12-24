import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/common_states.dart';
import '../../core/widgets/vims_brand_badge.dart';
import '../../providers/auth_provider.dart';
import '../../services/auth_service.dart';

class AttendeeVerifyScreen extends ConsumerStatefulWidget {
  final String email;
  final String eventId;
  final String eventName;
  final String? devOtp;

  const AttendeeVerifyScreen({
    super.key,
    required this.email,
    required this.eventId,
    required this.eventName,
    this.devOtp,
  });

  @override
  ConsumerState<AttendeeVerifyScreen> createState() =>
      _AttendeeVerifyScreenState();
}

class _AttendeeVerifyScreenState extends ConsumerState<AttendeeVerifyScreen> {
  final _otpController = TextEditingController();
  bool _loading = false;
  String? _error;
  int _cooldown = 30;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    if (widget.devOtp != null && widget.devOtp!.length == 6) {
      _otpController.text = widget.devOtp!;
    }
    _startCooldown();
  }

  void _startCooldown() {
    _timer?.cancel();
    setState(() => _cooldown = 30);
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
    final code = _otpController.text.trim();
    if (code.length != 6) {
      setState(() => _error = 'Please enter the 6-digit OTP code.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final result = await ref.read(authServiceProvider).verifyAttendeeOtp(
            email: widget.email,
            eventId: widget.eventId,
            otp: code,
          );

      await ref.read(authProvider.notifier).setSession(
            user: result.user,
            tokens: result.tokens,
            activeEventId: widget.eventId,
            profileCompleted: result.profileCompleted,
          );

      if (!mounted) return;
      context.go(
        result.profileCompleted ? '/attendee/home' : '/attendee/wizard',
      );
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resend() async {
    if (_cooldown > 0) return;
    try {
      await ref.read(authServiceProvider).requestAttendeeOtp(
            email: widget.email,
            eventId: widget.eventId,
          );
      _startCooldown();
      if (mounted) {
        showAppSnackBar(context, 'A new login code was sent to ${widget.email}');
      }
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Verify Login Code')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: ListView(
              padding: const EdgeInsets.all(24),
              children: [
                const Center(
                  child: VimsLogo(
                    size: 56,
                    color: VimsColors.attendeeEmerald,
                  ),
                ),
                const SizedBox(height: 18),
                Text(
                  'Enter your 6-digit code',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'We sent a one-time code to ${widget.email}',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(height: 24),
                TextField(
                  controller: _otpController,
                  keyboardType: TextInputType.number,
                  textAlign: TextAlign.center,
                  maxLength: 6,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  style: const TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 12,
                  ),
                  decoration: const InputDecoration(
                    hintText: '000000',
                    counterText: '',
                  ),
                  onSubmitted: (_) => _verify(),
                ),
                if (_error != null) ...[
                  const SizedBox(height: 14),
                  Text(
                    _error!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: VimsColors.danger,
                      fontSize: 13,
                    ),
                  ),
                ],
                const SizedBox(height: 20),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: VimsColors.attendeeEmerald,
                  ),
                  onPressed: _loading ? null : _verify,
                  child: _loading
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : Text('Join ${widget.eventName}'),
                ),
                const SizedBox(height: 16),
                Center(
                  child: TextButton(
                    onPressed: _cooldown > 0 ? null : _resend,
                    child: Text(
                      _cooldown > 0
                          ? 'Resend code in ${_cooldown}s'
                          : 'Resend code',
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
