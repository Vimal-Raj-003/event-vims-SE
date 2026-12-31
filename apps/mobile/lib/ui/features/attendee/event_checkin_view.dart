import 'dart:async';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_popups.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';

const String kPlayStoreAppUrl =
    'https://play.google.com/store/apps/details?id=com.vimsevents.app';

class EventCheckInView extends StatefulWidget {
  final String initialSlug;
  final String? initialEmail;
  final ValueChanged<VimsUserSession> onAuthenticated;
  final VoidCallback onSwitchPortal;
  final ValueChanged<String>? onSelectEventSlug;

  const EventCheckInView({
    super.key,
    required this.initialSlug,
    this.initialEmail,
    required this.onAuthenticated,
    required this.onSwitchPortal,
    this.onSelectEventSlug,
  });

  @override
  State<EventCheckInView> createState() => _EventCheckInViewState();
}

class _EventCheckInViewState extends State<EventCheckInView> {
  // 0: QR Landing -> enter email -> send OTP
  // 1: verify 6-digit email OTP
  // 4: animated green tick mark + Registered / Not Registered status flash card
  // 3: event registration form (Unregistered Path, uses verified walkInToken) -> Step 2
  // 2: business details (Visiting Card Gemini OCR OR Manual) -> Attendee Portal
  int _step = 0;
  bool _busy = false;
  String? _error;

  String _eventName = 'VIMS TechSummit 2026';
  String _eventMeta = 'Loading event…';
  String _otpHint = '';
  String _verifiedIdentifier = '';
  String? _walkInToken;
  VimsUserSession? _pendingSession;
  bool _isRegisteredForEvent = false;
  bool _needsOnboarding = true;

  final _identEmailCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();

  int _resendCooldown = 0;
  Timer? _cooldownTimer;

  final _fnameCtrl = TextEditingController();
  final _lnameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _companyCtrl = TextEditingController();
  final _desigCtrl = TextEditingController();
  final _industryCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _websiteCtrl = TextEditingController();
  final _linkedinCtrl = TextEditingController();

  bool _connectAll = true;
  String? _selectedCategory;
  bool _scanningCard = false;
  bool _isWalkInOnboarding = false;
  String _fillMode = 'card'; // 'card' | 'manual'
  final _picker = ImagePicker();

  String get _currentContact => _identEmailCtrl.text.trim();

  Future<void> _autoFillFromVisitingCard({ImageSource source = ImageSource.gallery}) async {
    final file = await _picker.pickImage(source: source, imageQuality: 88);
    if (file == null) return;
    setState(() {
      _scanningCard = true;
      _error = null;
    });
    try {
      final bytes = await file.readAsBytes();
      final cards = await VimsApiService.scanVisitingCard(bytes, file.name);
      if (!mounted) return;
      if (cards.isEmpty) {
        setState(() => _error = 'Could not read visiting card — please enter details manually.');
        return;
      }
      final c = cards.first;
      setState(() {
        if (c.name.isNotEmpty) {
          final parts = c.name.trim().split(RegExp(r'\s+'));
          _fnameCtrl.text = parts.first;
          if (parts.length > 1) {
            _lnameCtrl.text = parts.sublist(1).join(' ');
          }
        }
        if (c.company.isNotEmpty) _companyCtrl.text = c.company;
        if (c.designation.isNotEmpty) _desigCtrl.text = c.designation;
        if (c.phone.isNotEmpty && _phoneCtrl.text.trim().isEmpty) _phoneCtrl.text = c.phone;
        if (c.email.isNotEmpty && _emailCtrl.text.trim().isEmpty) _emailCtrl.text = c.email;
        if (c.websiteUrl.isNotEmpty) _websiteCtrl.text = c.websiteUrl;
        if (c.linkedinUrl.isNotEmpty) _linkedinCtrl.text = c.linkedinUrl;
        if (c.address.isNotEmpty) {
          _cityCtrl.text = c.address.split(',').last.trim();
        }
        _fillMode = 'manual'; // Reveal populated fields for user review & confirmation
      });
      VimsSonner.show(context, 'Visiting card extracted by Gemini AI — review & save!');
    } catch (e) {
      if (mounted) {
        setState(() => _error = 'Could not scan card (${e.toString().replaceFirst('Exception: ', '')}) — fill manually.');
      }
    } finally {
      if (mounted) setState(() => _scanningCard = false);
    }
  }

  @override
  void initState() {
    super.initState();
    final pre = widget.initialEmail?.trim() ?? '';
    if (pre.isNotEmpty) {
      _identEmailCtrl.text = pre;
    }
    _loadEvent();
  }

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _identEmailCtrl.dispose();
    _otpCtrl.dispose();
    _fnameCtrl.dispose();
    _lnameCtrl.dispose();
    _emailCtrl.dispose();
    _phoneCtrl.dispose();
    _companyCtrl.dispose();
    _desigCtrl.dispose();
    _industryCtrl.dispose();
    _cityCtrl.dispose();
    _websiteCtrl.dispose();
    _linkedinCtrl.dispose();
    super.dispose();
  }

  void _startResendCooldown([int seconds = 60]) {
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

  Future<void> _loadEvent() async {
    try {
      final ev = await VimsApiService.getPublicEvent(widget.initialSlug);
      if (!mounted) return;
      setState(() {
        _eventName = (ev['name'] ?? 'VIMS Event').toString();
        _eventMeta = '${ev['venue'] ?? ''} · ${ev['attendeeCount'] ?? 0} attendees';
      });
    } catch (_) {
      if (mounted) setState(() => _eventMeta = 'Event Check-In');
    }
  }

  Future<void> _sendOtp() async {
    final em = _identEmailCtrl.text.trim();
    if (em.isEmpty || !em.contains('@') || !em.contains('.')) {
      setState(() => _error = 'Please enter a valid email address.');
      return;
    }

    final contact = _currentContact;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final otpRes = await VimsApiService.sendAttendeeOtp(
        widget.initialSlug,
        contact,
        isMobile: false,
      );
      if (!mounted) return;
      _otpCtrl.clear();
      _verifiedIdentifier = contact;
      _startResendCooldown();
      setState(() {
        _otpHint = (otpRes['message'] ??
                'Enter the 6-digit OTP sent to ${otpRes['maskedEmail'] ?? contact}.')
            .toString();
        _step = 1;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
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
      final otpRes = await VimsApiService.sendAttendeeOtp(
        widget.initialSlug,
        _verifiedIdentifier,
        isMobile: false,
      );
      if (!mounted) return;
      _startResendCooldown();
      setState(() {
        _otpHint = (otpRes['message'] ??
                'A fresh 6-digit OTP has been sent to ${otpRes['maskedEmail'] ?? _verifiedIdentifier}.')
            .toString();
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyOtp() async {
    final otp = _otpCtrl.text.trim();
    if (otp.length < 6) {
      setState(() => _error = 'Please enter the 6-digit OTP.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.verifyAttendeeOtp(
        widget.initialSlug,
        _verifiedIdentifier,
        otp,
        isMobile: false,
      );
      if (!mounted) return;

      // Branch: Event-specific registration check AFTER OTP succeeds
      if (res['registered'] == false) {
        _walkInToken = (res['walkInToken'] ?? '').toString();
        final verMob = (res['verifiedMobile'] ?? '').toString();
        final verEm = (res['verifiedEmail'] ?? '').toString();
        if (verMob.isNotEmpty) _phoneCtrl.text = verMob;
        if (verEm.isNotEmpty) _emailCtrl.text = verEm;
        VimsSonner.success(context, 'Email verified!');
        setState(() {
          _isRegisteredForEvent = false;
          _isWalkInOnboarding = true;
          _needsOnboarding = true;
          _step = 4; // Animated Tick Mark + Not Registered status flash card
        });
        return;
      }

      // Path A: Already registered for THIS event!
      final user = (res['user'] as Map<String, dynamic>?) ?? const {};
      final session = VimsUserSession(
        token: (res['accessToken'] ?? '').toString(),
        role: 'attendee',
        email: (user['email'] ?? '').toString(),
        name: '${user['firstName'] ?? ''} ${user['lastName'] ?? ''}'.trim(),
        eventId: user['eventId']?.toString(),
        eventSlug: widget.initialSlug,
      );
      await VimsApiService.saveSession(session);
      if (!mounted) return;

      _pendingSession = session;
      _isWalkInOnboarding = false;
      _isRegisteredForEvent = true;
      _needsOnboarding = res['needsOnboarding'] == true;
      _fnameCtrl.text = (user['firstName'] ?? '').toString();
      _lnameCtrl.text = (user['lastName'] ?? '').toString();
      _emailCtrl.text = (user['email'] ?? '').toString();
      _phoneCtrl.text = (user['phone'] ?? '').toString();
      _companyCtrl.text = (user['company'] ?? '').toString();
      _desigCtrl.text = (user['designation'] ?? '').toString();
      _industryCtrl.text = (user['industry'] ?? '').toString();
      _cityCtrl.text = (user['city'] ?? '').toString();
      _websiteCtrl.text = (user['websiteUrl'] ?? '').toString();
      _linkedinCtrl.text = (user['linkedinUrl'] ?? '').toString();
      VimsSonner.success(context, 'Email verified!');
      setState(() {
        _fillMode = 'card';
        _step = 4; // Animated Tick Mark + Registered status flash card
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitEventRegistration() async {
    final fname = _fnameCtrl.text.trim();
    if (fname.length < 2) {
      setState(() => _error = 'Please enter your full name.');
      return;
    }
    final email = _emailCtrl.text.trim();
    if (email.isNotEmpty && (!email.contains('@') || !email.contains('.'))) {
      setState(() => _error = 'Please enter a valid email address (or leave blank).');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.walkInRegister({
        'eventSlug': widget.initialSlug,
        'firstName': fname,
        'lastName': _lnameCtrl.text.trim(),
        if (email.isNotEmpty) 'email': email,
        if (_phoneCtrl.text.trim().isNotEmpty) 'phone': _phoneCtrl.text.trim(),
        if (_companyCtrl.text.trim().isNotEmpty) 'company': _companyCtrl.text.trim(),
        if (_desigCtrl.text.trim().isNotEmpty) 'designation': _desigCtrl.text.trim(),
        if (_walkInToken != null && _walkInToken!.isNotEmpty) 'walkInToken': _walkInToken,
        'connectAll': false,
      });
      final user = (res['user'] as Map<String, dynamic>?) ?? const {};
      final session = VimsUserSession(
        token: (res['accessToken'] ?? '').toString(),
        role: 'attendee',
        email: (user['email'] ?? email).toString(),
        name: '${user['firstName'] ?? fname} ${user['lastName'] ?? ''}'.trim(),
        eventId: user['eventId']?.toString(),
        eventSlug: widget.initialSlug,
      );
      await VimsApiService.saveSession(session);
      if (!mounted) return;
      _pendingSession = session;
      _isWalkInOnboarding = true;
      setState(() {
        _fillMode = 'card';
        _step = 2; // Now move to Business Details & Visiting Card Gemini OCR
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitBusinessConnect() async {
    if (_isWalkInOnboarding && _fnameCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Please enter your First Name (or scan your visiting card to auto-fill).');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await VimsApiService.updateMe({
        if (_fnameCtrl.text.trim().isNotEmpty) 'firstName': _fnameCtrl.text.trim(),
        if (_lnameCtrl.text.trim().isNotEmpty) 'lastName': _lnameCtrl.text.trim(),
        if (_phoneCtrl.text.trim().isNotEmpty) 'phone': _phoneCtrl.text.trim(),
        if (_companyCtrl.text.trim().isNotEmpty) 'company': _companyCtrl.text.trim(),
        if (_desigCtrl.text.trim().isNotEmpty) 'designation': _desigCtrl.text.trim(),
        if (_industryCtrl.text.trim().isNotEmpty) 'industry': _industryCtrl.text.trim(),
        if (_cityCtrl.text.trim().isNotEmpty) 'city': _cityCtrl.text.trim(),
        if (_websiteCtrl.text.trim().isNotEmpty) 'websiteUrl': _websiteCtrl.text.trim(),
        if (_linkedinCtrl.text.trim().isNotEmpty) 'linkedinUrl': _linkedinCtrl.text.trim(),
        'connectAll': _connectAll,
        'connectCategory': _connectAll ? null : _selectedCategory,
      });
      if (!mounted) return;
      if (_pendingSession != null) {
        final updatedName = '${_fnameCtrl.text.trim()} ${_lnameCtrl.text.trim()}'.trim();
        final finalSession = updatedName.isNotEmpty
            ? VimsUserSession(
                token: _pendingSession!.token,
                role: _pendingSession!.role,
                email: _pendingSession!.email,
                name: updatedName,
                eventId: _pendingSession!.eventId,
                eventSlug: _pendingSession!.eventSlug,
              )
            : _pendingSession!;
        await VimsApiService.saveSession(finalSession);
        if (!mounted) return;
        widget.onAuthenticated(finalSession);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 40),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Live Event Hero
          VimsPopIn(
            delayMs: 0,
            child: Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(26),
                gradient: const LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [VimsColors.midnight, Color(0xFF102446), Color(0xFF0C3542)],
                ),
                border: Border.all(color: VimsColors.sand.withValues(alpha: 0.25)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.10),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.circle, size: 7, color: Color(0xFF34D399)),
                        SizedBox(width: 6),
                        Text(
                          'LIVE EVENT CHECK-IN',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.8,
                            color: VimsColors.sand,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    _eventName,
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _eventMeta,
                    style: const TextStyle(fontSize: 12, color: Color(0xFFCBD5E1)),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),

          if (_error != null)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: VimsColors.rose.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: VimsColors.rose.withValues(alpha: 0.35)),
              ),
              child: Text(
                _error!,
                style: const TextStyle(
                  color: Color(0xFFF43F5E),
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),

          AnimatedSwitcher(
            duration: const Duration(milliseconds: 300),
            switchInCurve: const Cubic(0.22, 1, 0.36, 1),
            switchOutCurve: Curves.easeOut,
            transitionBuilder: (child, anim) => FadeTransition(
              opacity: anim,
              child: ScaleTransition(
                scale: Tween<double>(begin: 0.94, end: 1.0).animate(anim),
                child: child,
              ),
            ),
            child: KeyedSubtree(
              key: ValueKey<int>(_step),
              child: _step == 0
                  ? _buildStepIdentify()
                  : _step == 1
                      ? _buildStepOtp()
                      : _step == 4
                          ? _buildStepVerifiedStatus()
                          : _step == 2
                              ? _buildStepBusinessConnect()
                              : _buildStepEventRegistration(),
            ),
          ),

          if (kIsWeb) ...[
            const SizedBox(height: 14),
            VimsPopIn(
              delayMs: 80,
              child: VimsPressScale(
                onTap: () => openExternalUrl(kPlayStoreAppUrl),
                child: const VimsGlassCard(
                  radius: 18,
                  padding: EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  child: Row(
                    children: [
                      Icon(Icons.shop_rounded, color: VimsColors.tealLight, size: 22),
                      SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Install VIMS App',
                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                            ),
                            Text(
                              'Get the app for instant check-ins & alerts',
                              style: TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                            ),
                          ],
                        ),
                      ),
                      Icon(Icons.open_in_new_rounded, size: 17, color: VimsColors.gold),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// Step 4: Animated Green Verification Tick Mark + Registered / Not Registered Status Flash Card
  Widget _buildStepVerifiedStatus() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final statusAccent = _isRegisteredForEvent ? VimsColors.emerald : VimsColors.amber;

    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 6),
          // Animated Spring Pop-Up Emerald Verification Tick Mark
          const Center(child: _AnimatedVerifyTick()),
          const SizedBox(height: 14),
          const Text(
            'Email Verified!',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, letterSpacing: -0.2),
          ),
          const SizedBox(height: 4),
          Text(
            _verifiedIdentifier,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: VimsColors.mutedDark,
            ),
          ),
          const SizedBox(height: 16),

          // Registration Status Flash Card (Registered vs Not Registered)
          VimsPopIn(
            delayMs: 140,
            child: Container(
              padding: const EdgeInsets.all(15),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                color: statusAccent.withValues(alpha: isDark ? 0.13 : 0.10),
                border: Border.all(
                  color: statusAccent.withValues(alpha: 0.45),
                  width: 1.2,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(999),
                      color: statusAccent.withValues(alpha: 0.18),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          _isRegisteredForEvent
                              ? Icons.verified_rounded
                              : Icons.info_outline_rounded,
                          size: 14,
                          color: statusAccent,
                        ),
                        const SizedBox(width: 5),
                        Text(
                          _isRegisteredForEvent ? 'REGISTERED' : 'NOT REGISTERED',
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.7,
                            color: statusAccent,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    _isRegisteredForEvent
                        ? 'You are registered for $_eventName!'
                        : 'Not registered for $_eventName yet.',
                    style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _isRegisteredForEvent
                        ? 'Next: confirm or update your Business Details (Card Upload or Manual) to enter the Attendee Portal.'
                        : 'Next: complete a quick event registration & add your Business Details via Visiting Card Upload or Manual entry.',
                    style: TextStyle(
                      fontSize: 12,
                      height: 1.38,
                      color: isDark ? const Color(0xFFCBD5E1) : VimsColors.mutedLight,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),

          _goldButton(
            _isRegisteredForEvent
                ? 'Continue to Business Details →'
                : 'Register & Add Business Details →',
            () {
              setState(() {
                _error = null;
                if (_isRegisteredForEvent) {
                  _fillMode = 'card';
                  _step = 2;
                } else {
                  _step = 3;
                }
              });
            },
          ),
          if (_isRegisteredForEvent && !_needsOnboarding && _pendingSession != null) ...[
            const SizedBox(height: 8),
            TextButton(
              onPressed: () => widget.onAuthenticated(_pendingSession!),
              child: const Text(
                'Skip directly to Attendee Portal →',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildStepIdentify() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Enter Email',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _identEmailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(
              labelText: 'Email',
              hintText: 'name@company.com',
            ),
            onSubmitted: (_) => _busy ? null : _sendOtp(),
          ),
          const SizedBox(height: 14),
          _goldButton(
            _busy ? 'Sending…' : 'Send OTP',
            _busy ? null : _sendOtp,
          ),
        ],
      ),
    );
  }

  Widget _buildStepOtp() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Enter OTP', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          if (_otpHint.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(_otpHint, style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          ],
          const SizedBox(height: 12),
          TextField(
            controller: _otpCtrl,
            keyboardType: TextInputType.number,
            maxLength: 6,
            decoration: const InputDecoration(
              labelText: '6-Digit OTP',
              counterText: '',
            ),
            onSubmitted: (_) => _busy ? null : _verifyOtp(),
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
              _busy ? 'Verifying…' : 'Verify',
              style: const TextStyle(fontWeight: FontWeight.w800),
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
                          _step = 0;
                          _error = null;
                        }),
                child: const Text('← Change Email', style: TextStyle(fontSize: 12)),
              ),
              TextButton(
                onPressed: (_busy || _resendCooldown > 0) ? null : _resendOtp,
                child: Text(
                  _resendCooldown > 0 ? 'Resend (${_resendCooldown}s)' : 'Resend OTP',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildStepEventRegistration() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Register',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          const Text(
            'Not registered for this event yet.',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _fnameCtrl,
                  decoration: const InputDecoration(labelText: 'First Name *'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _lnameCtrl,
                  decoration: const InputDecoration(labelText: 'Last Name'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _emailCtrl,
            readOnly: _emailCtrl.text.trim().isNotEmpty,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(
              labelText: 'Verified Email',
              suffixIcon: Icon(Icons.verified_rounded, color: VimsColors.emerald, size: 18),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _phoneCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(
              labelText: 'Mobile Number (optional — for your business card)',
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _companyCtrl,
                  decoration: const InputDecoration(labelText: 'Company'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _desigCtrl,
                  decoration: const InputDecoration(labelText: 'Designation'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          _goldButton(
            _busy ? 'Registering…' : 'Continue',
            _busy ? null : _submitEventRegistration,
          ),
          const SizedBox(height: 6),
          TextButton(
            onPressed: _busy
                ? null
                : () => setState(() {
                      _step = 0;
                      _error = null;
                    }),
            child: const Text('← Back', style: TextStyle(fontSize: 12)),
          ),
        ],
      ),
    );
  }

  Widget _buildConnectControls() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CheckboxListTile(
          value: _connectAll,
          onChanged: (v) => setState(() => _connectAll = v ?? true),
          controlAffinity: ListTileControlAffinity.leading,
          contentPadding: EdgeInsets.zero,
          activeColor: VimsColors.teal,
          title: const Text(
            'Connect with all business members in this event (Default)',
            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
          ),
        ),
        if (!_connectAll) ...[
          const SizedBox(height: 6),
          DropdownButtonFormField<String>(
            value: _selectedCategory,
            decoration: const InputDecoration(
              labelText: 'Want to specify a category?',
              hintText: 'Select industry / category',
            ),
            items: kConnectCategories
                .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                .toList(),
            onChanged: (v) => setState(() => _selectedCategory = v),
          ),
        ],
      ],
    );
  }

  Widget _buildStepBusinessConnect() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Business Details',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 12),

          // Choice Toggle: Use Business Card (Auto-Fill) | Fill Manually
          Row(
            children: [
              Expanded(
                child: GestureDetector(
                  onTap: () => setState(() => _fillMode = 'card'),
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: _fillMode == 'card' ? VimsColors.teal : Colors.transparent,
                      border: Border.all(
                        color: _fillMode == 'card'
                            ? VimsColors.teal
                            : VimsColors.gold.withValues(alpha: 0.30),
                      ),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      'Use Business Card',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: _fillMode == 'card' ? Colors.white : VimsColors.mutedDark,
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: GestureDetector(
                  onTap: () => setState(() => _fillMode = 'manual'),
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: _fillMode == 'manual' ? VimsColors.teal : Colors.transparent,
                      border: Border.all(
                        color: _fillMode == 'manual'
                            ? VimsColors.teal
                            : VimsColors.gold.withValues(alpha: 0.30),
                      ),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      'Fill Manually',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: _fillMode == 'manual' ? Colors.white : VimsColors.mutedDark,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),

          if (_fillMode == 'card') ...[
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                color: VimsColors.teal.withValues(alpha: 0.10),
                border: Border.all(color: VimsColors.teal.withValues(alpha: 0.35)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Scan Visiting Card',
                    style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: _scanningCard
                              ? null
                              : () => _autoFillFromVisitingCard(source: ImageSource.camera),
                          icon: const Icon(Icons.camera_alt_outlined, size: 17),
                          label: Text(
                            _scanningCard ? 'Scanning…' : 'Take Photo',
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12),
                          ),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: VimsColors.teal,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _scanningCard
                              ? null
                              : () => _autoFillFromVisitingCard(source: ImageSource.gallery),
                          icon: const Icon(Icons.upload_file_rounded, size: 17),
                          label: const Text(
                            'Upload Card',
                            style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12),
                          ),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 12),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],

          if (_fillMode == 'manual') ...[
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _fnameCtrl,
                    decoration: const InputDecoration(labelText: 'First Name *'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _lnameCtrl,
                    decoration: const InputDecoration(labelText: 'Last Name'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Phone Number'),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _companyCtrl,
                    decoration: const InputDecoration(labelText: 'Company'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _desigCtrl,
                    decoration: const InputDecoration(labelText: 'Designation'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _industryCtrl,
                    decoration: const InputDecoration(labelText: 'Industry'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _cityCtrl,
                    decoration: const InputDecoration(labelText: 'City'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _websiteCtrl,
                    keyboardType: TextInputType.url,
                    decoration: const InputDecoration(labelText: 'Website (optional)'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _linkedinCtrl,
                    keyboardType: TextInputType.url,
                    decoration: const InputDecoration(labelText: 'LinkedIn (optional)'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
          ],

          _buildConnectControls(),
          const SizedBox(height: 14),
          _goldButton(
            _busy ? 'Saving…' : 'Save & Continue',
            _busy ? null : _submitBusinessConnect,
          ),
        ],
      ),
    );
  }

  Widget _goldButton(String label, VoidCallback? onPressed) {
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        gradient: const LinearGradient(
          colors: [Color(0xFFF2EBDA), VimsColors.sand, Color(0xFFC69B6D)],
        ),
      ),
      child: ElevatedButton(
        onPressed: onPressed,
        style: ElevatedButton.styleFrom(
          backgroundColor: Colors.transparent,
          shadowColor: Colors.transparent,
          foregroundColor: VimsColors.midnight,
          padding: const EdgeInsets.symmetric(vertical: 14),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        child: Text(label, style: const TextStyle(fontWeight: FontWeight.w800)),
      ),
    );
  }
}

/// Spring-animated glowing emerald verification tick mark shown immediately after OTP verify.
class _AnimatedVerifyTick extends StatefulWidget {
  const _AnimatedVerifyTick();

  @override
  State<_AnimatedVerifyTick> createState() => _AnimatedVerifyTickState();
}

class _AnimatedVerifyTickState extends State<_AnimatedVerifyTick>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  late final Animation<double> _scaleAnim;
  late final Animation<double> _ringAnim;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 520),
    )..forward();
    _scaleAnim = Tween<double>(begin: 0.35, end: 1.0).animate(
      CurvedAnimation(parent: _ctrl, curve: Curves.easeOutBack),
    );
    _ringAnim = Tween<double>(begin: 0.65, end: 1.15).animate(
      CurvedAnimation(parent: _ctrl, curve: const Cubic(0.22, 1, 0.36, 1)),
    );
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduced = MediaQuery.disableAnimationsOf(context);
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, __) {
        final s = reduced ? 1.0 : _scaleAnim.value;
        final ringScale = reduced ? 1.0 : _ringAnim.value;
        final ringOpacity = (1.0 - _ctrl.value * 0.55).clamp(0.25, 0.75);
        return SizedBox(
          width: 84,
          height: 84,
          child: Stack(
            alignment: Alignment.center,
            children: [
              Transform.scale(
                scale: ringScale,
                child: Container(
                  width: 74,
                  height: 74,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: VimsColors.emerald.withValues(alpha: 0.14 * ringOpacity),
                    border: Border.all(
                      color: VimsColors.emerald.withValues(alpha: 0.45 * ringOpacity),
                      width: 1.5,
                    ),
                  ),
                ),
              ),
              Transform.scale(
                scale: s,
                child: Container(
                  width: 60,
                  height: 60,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: const LinearGradient(
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                      colors: [Color(0xFF34D399), VimsColors.emerald, VimsColors.teal],
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: VimsColors.emerald.withValues(alpha: 0.45),
                        blurRadius: 22,
                        offset: const Offset(0, 8),
                      ),
                    ],
                  ),
                  child: const Icon(
                    Icons.check_rounded,
                    color: Colors.white,
                    size: 34,
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
