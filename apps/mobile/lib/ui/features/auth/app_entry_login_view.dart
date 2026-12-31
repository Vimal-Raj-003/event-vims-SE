import 'dart:async';
import 'dart:ui' show ImageFilter;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';
import '../attendee/event_checkin_view.dart';

/// Clean frosted-glass entry screen:
/// - Visible direct logins: Attendee (Login / Sign Up) & Organiser ("Want to host an event?")
/// - Hidden Super Admin entry: tapping the word "Welcome" in "Welcome to VIMS Events"
class AppEntryLoginView extends StatefulWidget {
  final ValueChanged<VimsUserSession> onAuthenticated;
  final VoidCallback onOpenOrganiserPortal;
  final VoidCallback onOpenEventCheckIn;
  final VoidCallback? onOpenAdminPortal;

  const AppEntryLoginView({
    super.key,
    required this.onAuthenticated,
    required this.onOpenOrganiserPortal,
    required this.onOpenEventCheckIn,
    this.onOpenAdminPortal,
  });

  @override
  State<AppEntryLoginView> createState() => _AppEntryLoginViewState();
}

class _AppEntryLoginViewState extends State<AppEntryLoginView> {
  // 'login' | 'signup' | 'otp' | 'reset_request' | 'reset_confirm'
  String _mode = 'login';
  // Inside 'login': true = OTP (default, effortless), false = Password
  bool _useOtpLogin = true;
  // Distinguishes OTP step purpose: 'login_otp' | 'verify_email'
  String _otpFlow = 'login_otp';

  bool _busy = false;
  bool _obscurePass = true;
  String? _error;
  bool _showOtpFallbackHint = false;
  String _otpMessage = '';
  String _pendingIdentifier = '';
  int _resendCooldown = 0;
  Timer? _cooldownTimer;

  // Login / Reset fields
  final _loginIdCtrl = TextEditingController();
  final _loginPassCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();

  // Sign Up fields
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _passCtrl = TextEditingController();

  // OTP field
  final _otpCtrl = TextEditingController();

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _loginIdCtrl.dispose();
    _loginPassCtrl.dispose();
    _newPassCtrl.dispose();
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _mobileCtrl.dispose();
    _passCtrl.dispose();
    _otpCtrl.dispose();
    super.dispose();
  }

  void _startCooldown([int seconds = 60]) {
    _cooldownTimer?.cancel();
    setState(() => _resendCooldown = seconds);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_resendCooldown <= 1) {
        t.cancel();
        setState(() => _resendCooldown = 0);
      } else {
        setState(() => _resendCooldown -= 1);
      }
    });
  }

  String _normalizeRole(String raw) {
    final r = raw.trim().toLowerCase();
    if (r == 'super-admin' || r == 'super_admin' || r == 'admin') return 'super_admin';
    if (r == 'organiser' || r == 'organizer') return 'organiser';
    return 'attendee';
  }

  Future<void> _completeSession(Map<String, dynamic> res, String fallbackEmail) async {
    final token = (res['accessToken'] ?? '').toString();
    if (token.isEmpty) {
      throw Exception('Login failed — missing access token.');
    }
    final user = (res['user'] as Map?) ?? const {};
    final role = _normalizeRole((user['role'] ?? res['role'] ?? 'attendee').toString());
    final session = VimsUserSession(
      token: token,
      role: role,
      email: (user['email'] ?? fallbackEmail).toString(),
      name: (user['fullName'] ?? user['name'] ?? '').toString(),
      eventId: user['eventId']?.toString(),
    );
    await VimsApiService.saveSession(session);
    if (!mounted) return;
    await showVimsSuccessTick(context, label: 'Signed In');
    if (!mounted) return;
    widget.onAuthenticated(session);
  }

  Future<void> _requestLoginOtp() async {
    final id = _loginIdCtrl.text.trim();
    if (id.isEmpty) {
      setState(() => _error = 'Enter your registered email or mobile number.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _showOtpFallbackHint = false;
    });
    try {
      final res = await VimsApiService.requestUnifiedLoginOtp(id);
      if (!mounted) return;
      _pendingIdentifier = id;
      _otpFlow = 'login_otp';
      _otpCtrl.clear();
      _startCooldown();
      setState(() {
        _mode = 'otp';
        _otpMessage =
            (res['message'] ?? 'Enter the 6-digit OTP sent to your email or mobile.').toString();
      });
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitPasswordLogin() async {
    final id = _loginIdCtrl.text.trim();
    final pass = _loginPassCtrl.text;
    if (id.isEmpty || pass.isEmpty) {
      setState(() => _error = 'Enter your email/mobile and password.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _showOtpFallbackHint = false;
    });
    try {
      final res = await VimsApiService.unifiedLogin(id, pass);
      if (!mounted) return;
      if (res['requiresEmailVerification'] == true) {
        _pendingIdentifier = id;
        _otpFlow = 'verify_email';
        _otpCtrl.clear();
        _startCooldown();
        setState(() {
          _mode = 'otp';
          _otpMessage =
              (res['message'] ?? 'Enter the 6-digit OTP sent to your email.').toString();
        });
        return;
      }
      await _completeSession(res, id);
    } catch (e) {
      if (mounted) {
        final msg = e.toString().replaceFirst('Exception: ', '');
        setState(() {
          _error = msg;
          _showOtpFallbackHint = msg.toLowerCase().contains('otp login');
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitSignUp() async {
    final name = _nameCtrl.text.trim();
    final email = _emailCtrl.text.trim();
    final mobile = _mobileCtrl.text.trim();
    final pass = _passCtrl.text;
    if (name.length < 2) {
      setState(() => _error = 'Enter your full name.');
      return;
    }
    if (!email.contains('@') || !email.contains('.')) {
      setState(() => _error = 'Enter a valid email address.');
      return;
    }
    final digits = mobile.replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) {
      setState(() => _error = 'Enter a valid mobile number.');
      return;
    }
    if (pass.length < 8) {
      setState(() => _error = 'Password must be at least 8 characters.');
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
      _showOtpFallbackHint = false;
    });
    try {
      final res = await VimsApiService.registerUnifiedAccount(
        fullName: name,
        email: email,
        mobile: mobile,
        password: pass,
        confirmPassword: pass,
      );
      if (!mounted) return;
      _pendingIdentifier = email;
      _otpFlow = 'verify_email';
      _otpCtrl.clear();
      _startCooldown();
      setState(() {
        _mode = 'otp';
        _otpMessage =
            (res['message'] ?? '6-digit OTP sent to your email.').toString();
      });
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyOtp() async {
    final otp = _otpCtrl.text.trim();
    if (otp.length != 6) {
      setState(() => _error = 'Enter the 6-digit OTP.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = _otpFlow == 'login_otp'
          ? await VimsApiService.verifyUnifiedLoginOtp(
              identifier: _pendingIdentifier,
              otp: otp,
            )
          : await VimsApiService.verifyUnifiedEmailOtp(
              email: _pendingIdentifier,
              otp: otp,
            );
      if (!mounted) return;
      VimsSonner.success(context, 'Welcome to VIMS Events!');
      await _completeSession(res, _pendingIdentifier);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resendOtp() async {
    if (_resendCooldown > 0 || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_otpFlow == 'login_otp') {
        await VimsApiService.requestUnifiedLoginOtp(_pendingIdentifier);
      } else {
        await VimsApiService.resendUnifiedOtp(
          email: _pendingIdentifier,
          purpose: 'VERIFY_EMAIL',
        );
      }
      if (!mounted) return;
      _startCooldown();
      VimsSonner.show(context, 'Fresh OTP sent to $_pendingIdentifier');
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _requestPasswordReset() async {
    final id = _loginIdCtrl.text.trim();
    if (id.isEmpty) {
      setState(() => _error = 'Enter your email or mobile number first.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _showOtpFallbackHint = false;
    });
    try {
      final res = await VimsApiService.requestPasswordResetOtp(id);
      if (!mounted) return;
      _pendingIdentifier = id;
      _otpCtrl.clear();
      _newPassCtrl.clear();
      _startCooldown();
      setState(() {
        _mode = 'reset_confirm';
        _otpMessage = (res['message'] ?? 'Enter the 6-digit code sent to your email.').toString();
      });
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitPasswordReset() async {
    final otp = _otpCtrl.text.trim();
    final newPass = _newPassCtrl.text;
    if (otp.length != 6) {
      setState(() => _error = 'Enter the 6-digit reset code.');
      return;
    }
    if (newPass.length < 8) {
      setState(() => _error = 'Password must be at least 8 characters.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await VimsApiService.confirmPasswordReset(
        identifier: _pendingIdentifier,
        otp: otp,
        newPassword: newPass,
      );
      final loginRes = await VimsApiService.unifiedLogin(_pendingIdentifier, newPass);
      if (!mounted) return;
      VimsSonner.success(context, 'Password saved! Signed in.');
      await _completeSession(loginRes, _pendingIdentifier);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _frostedGlassCard({
    required bool isDark,
    required Widget child,
    EdgeInsetsGeometry padding = const EdgeInsets.all(18),
    double radius = 26,
    Color? borderTint,
  }) {
    final tint = borderTint ?? (isDark ? VimsColors.gold : Colors.white);
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 22, sigmaY: 22),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(radius),
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: isDark
                  ? [
                      const Color(0xFF162847).withValues(alpha: 0.72),
                      const Color(0xFF0C182D).withValues(alpha: 0.62),
                    ]
                  : [
                      Colors.white.withValues(alpha: 0.78),
                      const Color(0xFFFDFBF6).withValues(alpha: 0.64),
                    ],
            ),
            border: Border.all(
              color: tint.withValues(alpha: isDark ? 0.28 : 0.72),
              width: 1.25,
            ),
            boxShadow: [
              BoxShadow(
                color: isDark
                    ? Colors.black.withValues(alpha: 0.44)
                    : VimsColors.midnight.withValues(alpha: 0.09),
                blurRadius: 30,
                offset: const Offset(0, 14),
              ),
            ],
          ),
          child: child,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final showMainTabs = _mode == 'login' || _mode == 'signup';

    return Stack(
      children: [
        // Ambient radial glassmorphism glow orbs
        Positioned(
          top: -40,
          right: -50,
          child: IgnorePointer(
            child: Container(
              width: 210,
              height: 210,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    (isDark ? VimsColors.teal : VimsColors.tealLight)
                        .withValues(alpha: isDark ? 0.22 : 0.24),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),
        ),
        Positioned(
          bottom: 40,
          left: -60,
          child: IgnorePointer(
            child: Container(
              width: 220,
              height: 220,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    VimsColors.gold.withValues(alpha: isDark ? 0.16 : 0.22),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),
        ),
        ListView(
          padding: const EdgeInsets.fromLTRB(16, 18, 16, 40),
          children: [
            // Frosted Hero Glass Banner — tapping "Welcome" discreetly opens Super Admin Login
            VimsPopIn(
              delayMs: 0,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(26),
                child: BackdropFilter(
                  filter: ImageFilter.blur(sigmaX: 20, sigmaY: 20),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 22),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(26),
                      gradient: LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [
                          VimsColors.midnight.withValues(alpha: 0.92),
                          const Color(0xFF10284D).withValues(alpha: 0.88),
                          const Color(0xFF0C3B48).withValues(alpha: 0.86),
                        ],
                      ),
                      border: Border.all(
                        color: VimsColors.gold.withValues(alpha: 0.34),
                        width: 1.2,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: VimsColors.midnight.withValues(alpha: 0.32),
                          blurRadius: 28,
                          offset: const Offset(0, 14),
                        ),
                      ],
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        const VimsAnimatedLogo(size: 54),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Container(
                                    width: 7,
                                    height: 7,
                                    decoration: const BoxDecoration(
                                      shape: BoxShape.circle,
                                      color: VimsColors.tealLight,
                                    ),
                                  ),
                                  const SizedBox(width: 7),
                                  const Text(
                                    'VIMS EVENTS',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 1.6,
                                      color: VimsColors.gold,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  GestureDetector(
                                    behavior: HitTestBehavior.opaque,
                                    onTap: widget.onOpenAdminPortal,
                                    child: const Text(
                                      'Welcome',
                                      style: TextStyle(
                                        fontSize: 22,
                                        fontWeight: FontWeight.w800,
                                        letterSpacing: -0.3,
                                        color: Colors.white,
                                      ),
                                    ),
                                  ),
                                  const Text(
                                    ' to VIMS Events',
                                    style: TextStyle(
                                      fontSize: 22,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: -0.3,
                                      color: Colors.white,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Main Frosted Glass Auth Card
            VimsPopIn(
              delayMs: 50,
              child: _frostedGlassCard(
                isDark: isDark,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (showMainTabs) ...[
                      Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(15),
                          color: isDark
                              ? Colors.white.withValues(alpha: 0.06)
                              : VimsColors.midnight.withValues(alpha: 0.05),
                          border: Border.all(
                            color: isDark
                                ? Colors.white.withValues(alpha: 0.08)
                                : VimsColors.sandBorder.withValues(alpha: 0.7),
                          ),
                        ),
                        child: Row(
                          children: [
                            _modeTab('login', 'Login'),
                            const SizedBox(width: 4),
                            _modeTab('signup', 'Sign Up'),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],

              if (_error != null) ...[
                Container(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(11),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    color: VimsColors.rose.withValues(alpha: 0.14),
                    border: Border.all(color: VimsColors.rose.withValues(alpha: 0.45)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _error!,
                        style: const TextStyle(
                          color: Color(0xFFF43F5E),
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (_showOtpFallbackHint) ...[
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: ElevatedButton(
                                onPressed: _busy ? null : _requestLoginOtp,
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: VimsColors.teal,
                                  foregroundColor: Colors.white,
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  minimumSize: Size.zero,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                ),
                                child: const Text(
                                  'Login with OTP',
                                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: OutlinedButton(
                                onPressed: _busy ? null : _requestPasswordReset,
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  minimumSize: Size.zero,
                                  side: BorderSide(color: VimsColors.gold.withValues(alpha: 0.45)),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                ),
                                child: const Text(
                                  'Set Password',
                                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ],

              if (_mode == 'login') ...[
                // Clean, subtle OTP vs Password pill toggle
                Row(
                  children: [
                    _loginMethodPill(
                      active: _useOtpLogin,
                      icon: Icons.mark_email_read_outlined,
                      label: 'Quick OTP',
                      onTap: () => setState(() {
                        _useOtpLogin = true;
                        _error = null;
                        _showOtpFallbackHint = false;
                      }),
                    ),
                    const SizedBox(width: 8),
                    _loginMethodPill(
                      active: !_useOtpLogin,
                      icon: Icons.lock_outline_rounded,
                      label: 'Password',
                      onTap: () => setState(() {
                        _useOtpLogin = false;
                        _error = null;
                        _showOtpFallbackHint = false;
                      }),
                    ),
                  ],
                ),
                const SizedBox(height: 14),

                TextField(
                  controller: _loginIdCtrl,
                  keyboardType: TextInputType.emailAddress,
                  onSubmitted: (_) {
                    if (_busy) return;
                    if (_useOtpLogin) _requestLoginOtp();
                  },
                  decoration: const InputDecoration(
                    labelText: 'Email or Mobile',
                    prefixIcon: Icon(Icons.person_outline_rounded, size: 19),
                  ),
                ),

                if (!_useOtpLogin) ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: _loginPassCtrl,
                    obscureText: _obscurePass,
                    onSubmitted: (_) => _busy ? null : _submitPasswordLogin(),
                    decoration: InputDecoration(
                      labelText: 'Password',
                      prefixIcon: const Icon(Icons.lock_outline_rounded, size: 19),
                      suffixIcon: IconButton(
                        onPressed: () => setState(() => _obscurePass = !_obscurePass),
                        icon: Icon(
                          _obscurePass ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                          size: 19,
                        ),
                      ),
                    ),
                  ),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                                _mode = 'reset_request';
                                _error = null;
                                _showOtpFallbackHint = false;
                              }),
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      child: const Text(
                        'Forgot or set password?',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                          color: VimsColors.gold,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  ElevatedButton(
                    onPressed: _busy ? null : _submitPasswordLogin,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text(
                      _busy ? 'Signing in…' : 'Login',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                    ),
                  ),
                ] else ...[
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: _busy ? null : _requestLoginOtp,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: VimsColors.teal,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: Text(
                      _busy ? 'Sending OTP…' : 'Send OTP →',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                    ),
                  ),
                ],
              ] else if (_mode == 'signup') ...[
                TextField(
                  controller: _nameCtrl,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(
                    labelText: 'Full Name',
                    prefixIcon: Icon(Icons.badge_outlined, size: 19),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(
                    labelText: 'Email',
                    prefixIcon: Icon(Icons.mail_outline_rounded, size: 19),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _mobileCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: 'Mobile Number',
                    prefixIcon: Icon(Icons.phone_outlined, size: 19),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _passCtrl,
                  obscureText: _obscurePass,
                  onSubmitted: (_) => _busy ? null : _submitSignUp(),
                  decoration: InputDecoration(
                    labelText: 'Password (min 8 chars)',
                    prefixIcon: const Icon(Icons.lock_outline_rounded, size: 19),
                    suffixIcon: IconButton(
                      onPressed: () => setState(() => _obscurePass = !_obscurePass),
                      icon: Icon(
                        _obscurePass ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                        size: 19,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: _busy ? null : _submitSignUp,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _busy ? 'Creating account…' : 'Sign Up & Verify Email',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                ),
              ] else if (_mode == 'otp') ...[
                Text(
                  _otpFlow == 'login_otp' ? 'Enter Login OTP' : 'Verify Email',
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                Text(
                  _otpMessage,
                  style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _otpCtrl,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  textAlign: TextAlign.center,
                  onSubmitted: (_) => _busy ? null : _verifyOtp(),
                  style: const TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 6,
                  ),
                  decoration: const InputDecoration(
                    hintText: '000000',
                    counterText: '',
                  ),
                ),
                const SizedBox(height: 14),
                ElevatedButton(
                  onPressed: _busy ? null : _verifyOtp,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _busy ? 'Verifying…' : 'Verify & Continue',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                                _mode = 'login';
                                _error = null;
                              }),
                      child: const Text('← Back', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                    TextButton(
                      onPressed: (_resendCooldown > 0 || _busy) ? null : _resendOtp,
                      child: Text(
                        _resendCooldown > 0 ? 'Resend in ${_resendCooldown}s' : 'Resend OTP',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ] else if (_mode == 'reset_request') ...[
                const Text(
                  'Set or Reset Password',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Enter your email or mobile to receive a 6-digit verification code and set a new password.',
                  style: TextStyle(fontSize: 12, color: VimsColors.mutedDark, height: 1.35),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _loginIdCtrl,
                  keyboardType: TextInputType.emailAddress,
                  onSubmitted: (_) => _busy ? null : _requestPasswordReset(),
                  decoration: const InputDecoration(
                    labelText: 'Email or Mobile',
                    prefixIcon: Icon(Icons.mail_outline_rounded, size: 19),
                  ),
                ),
                const SizedBox(height: 14),
                ElevatedButton(
                  onPressed: _busy ? null : _requestPasswordReset,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _busy ? 'Sending code…' : 'Send Reset Code →',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    onPressed: _busy
                        ? null
                        : () => setState(() {
                              _mode = 'login';
                              _error = null;
                            }),
                    child: const Text('← Back to Login', style: TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ] else ...[
                const Text(
                  'Create New Password',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                Text(
                  _otpMessage,
                  style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _otpCtrl,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 6,
                  ),
                  decoration: const InputDecoration(
                    labelText: '6-Digit Code',
                    hintText: '000000',
                    counterText: '',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _newPassCtrl,
                  obscureText: _obscurePass,
                  onSubmitted: (_) => _busy ? null : _submitPasswordReset(),
                  decoration: InputDecoration(
                    labelText: 'New Password (min 8 chars)',
                    prefixIcon: const Icon(Icons.lock_outline_rounded, size: 19),
                    suffixIcon: IconButton(
                      onPressed: () => setState(() => _obscurePass = !_obscurePass),
                      icon: Icon(
                        _obscurePass ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                        size: 19,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                ElevatedButton(
                  onPressed: _busy ? null : _submitPasswordReset,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _busy ? 'Saving…' : 'Save Password & Sign In',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(height: 6),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                                _mode = 'login';
                                _error = null;
                              }),
                      child: const Text('← Back', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                    TextButton(
                      onPressed: (_resendCooldown > 0 || _busy) ? null : _requestPasswordReset,
                      child: Text(
                        _resendCooldown > 0 ? 'Resend in ${_resendCooldown}s' : 'Resend Code',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
              ),
            ),
            const SizedBox(height: 14),

            // Frosted Glass Organiser CTA: "Want to host an event?"
            VimsPopIn(
              delayMs: 100,
              child: VimsPressScale(
                onTap: widget.onOpenOrganiserPortal,
                child: _frostedGlassCard(
                  isDark: isDark,
                  radius: 22,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
                  borderTint: VimsColors.gold,
                  child: Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          color: VimsColors.gold.withValues(alpha: 0.16),
                          border: Border.all(color: VimsColors.gold.withValues(alpha: 0.35)),
                        ),
                        child: const Icon(
                          Icons.event_available_rounded,
                          color: VimsColors.gold,
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 13),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Want to host an event?',
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                            ),
                            SizedBox(height: 2),
                            Text(
                              'Organiser Portal',
                              style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded, color: VimsColors.gold),
                    ],
                  ),
                ),
              ),
            ),

            if (kIsWeb) ...[
              const SizedBox(height: 12),
              VimsPopIn(
                delayMs: 150,
                child: VimsPressScale(
                  onTap: () => openExternalUrl(kPlayStoreAppUrl),
                  child: _frostedGlassCard(
                    isDark: isDark,
                    radius: 22,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    borderTint: VimsColors.tealLight,
                    child: Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(14),
                            color: VimsColors.teal.withValues(alpha: 0.16),
                            border: Border.all(color: VimsColors.tealLight.withValues(alpha: 0.35)),
                          ),
                          child: const Icon(
                            Icons.shop_rounded,
                            color: VimsColors.tealLight,
                            size: 22,
                          ),
                        ),
                        const SizedBox(width: 13),
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Install VIMS App',
                                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                              ),
                              SizedBox(height: 2),
                              Text(
                                'Get the mobile app for Android',
                                style: TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                              ),
                            ],
                          ),
                        ),
                        const Icon(Icons.open_in_new_rounded, size: 17, color: VimsColors.tealLight),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }

  Widget _modeTab(String value, String label) {
    final active = _mode == value;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() {
          _mode = value;
          _error = null;
          _showOtpFallbackHint = false;
        }),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(11),
            color: active ? VimsColors.teal : Colors.transparent,
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w800,
              color: active ? Colors.white : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }

  Widget _loginMethodPill({
    required bool active,
    required IconData icon,
    required String label,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(11),
            color: active ? VimsColors.gold.withValues(alpha: 0.16) : Colors.transparent,
            border: Border.all(
              color: active
                  ? VimsColors.gold.withValues(alpha: 0.65)
                  : VimsColors.gold.withValues(alpha: 0.18),
              width: active ? 1.3 : 1,
            ),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 15,
                color: active ? VimsColors.gold : VimsColors.mutedDark,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                  color: active ? VimsColors.gold : VimsColors.mutedDark,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
