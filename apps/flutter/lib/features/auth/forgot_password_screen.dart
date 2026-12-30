import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../services/auth_service.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _identifierController = TextEditingController();
  final _otpController = TextEditingController();
  final _newPassController = TextEditingController();
  final _confirmPassController = TextEditingController();
  bool _stepReset = false;
  bool _loading = false;
  String? _error;
  String? _info;

  @override
  void dispose() {
    _identifierController.dispose();
    _otpController.dispose();
    _newPassController.dispose();
    _confirmPassController.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref
          .read(authServiceProvider)
          .requestPasswordReset(_identifierController.text);
      final devOtp = (res['devOtp'] ?? res['otp']) as String?;
      setState(() {
        _stepReset = true;
        _info = devOtp != null
            ? 'Reset OTP sent (Dev OTP: $devOtp)'
            : 'If an account matches, a 6-digit reset OTP has been sent.';
      });
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resetPassword() async {
    if (_newPassController.text != _confirmPassController.text) {
      setState(() => _error = 'Passwords do not match.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await ref.read(authServiceProvider).resetPassword(
            identifier: _identifierController.text,
            otp: _otpController.text,
            newPassword: _newPassController.text,
            confirmPassword: _confirmPassController.text,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Password updated. Please login.')),
      );
      context.go('/login');
    } catch (e) {
      setState(() => _error = ApiClient.extractErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Reset Password')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: ListView(
              padding: const EdgeInsets.all(24),
              children: [
                Text(
                  _stepReset ? 'Set a new password' : 'Forgot Password',
                  style: theme.textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 8),
                if (_info != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Text(_info!,
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                  ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Text(
                      _error!,
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  ),
                TextField(
                  controller: _identifierController,
                  enabled: !_stepReset,
                  decoration: const InputDecoration(
                    labelText: 'Email or Registered Mobile Number',
                  ),
                ),
                if (_stepReset) ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: _otpController,
                    maxLength: 6,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: '6-Digit Reset OTP',
                      counterText: '',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _newPassController,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'New Password (min 8 chars)',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _confirmPassController,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Confirm New Password',
                    ),
                  ),
                ],
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: _loading
                      ? null
                      : (_stepReset ? _resetPassword : _sendOtp),
                  child: Text(
                    _stepReset ? 'Reset Password' : 'Send Reset OTP',
                    style: const TextStyle(fontWeight: FontWeight.w800),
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
