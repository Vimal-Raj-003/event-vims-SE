import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_theme.dart';

const String kPlayStoreAppUrl =
    'https://play.google.com/store/apps/details?id=com.vimsevents.app';

class EventCheckInView extends StatefulWidget {
  final String initialSlug;
  final ValueChanged<VimsUserSession> onAuthenticated;
  final VoidCallback onSwitchPortal;

  const EventCheckInView({
    super.key,
    required this.initialSlug,
    required this.onAuthenticated,
    required this.onSwitchPortal,
  });

  @override
  State<EventCheckInView> createState() => _EventCheckInViewState();
}

class _EventCheckInViewState extends State<EventCheckInView> {
  // 0: identify, 1: otp, 2: business-connect (pre-reg), 3: walkin
  int _step = 0;
  bool _busy = false;
  String? _error;

  String _eventName = 'VIMS TechSummit 2026';
  String _eventMeta = 'Loading event…';
  String _otpHint = '';
  VimsUserSession? _pendingSession;

  final _identCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();

  final _fnameCtrl = TextEditingController();
  final _lnameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _companyCtrl = TextEditingController();
  final _desigCtrl = TextEditingController();
  final _industryCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();

  bool _connectAll = true;
  String? _selectedCategory;
  bool _scanningCard = false;
  final _picker = ImagePicker();

  Future<void> _autoFillFromVisitingCard() async {
    final file = await _picker.pickImage(source: ImageSource.gallery, imageQuality: 88);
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
          final parts = c.name.split(RegExp(r'\s+'));
          if (_fnameCtrl.text.trim().isEmpty) _fnameCtrl.text = parts.first;
          if (_lnameCtrl.text.trim().isEmpty && parts.length > 1) {
            _lnameCtrl.text = parts.sublist(1).join(' ');
          }
        }
        if (c.company.isNotEmpty) _companyCtrl.text = c.company;
        if (c.phone.isNotEmpty && _phoneCtrl.text.trim().isEmpty) _phoneCtrl.text = c.phone;
        if (c.email.isNotEmpty && _emailCtrl.text.trim().isEmpty) _emailCtrl.text = c.email;
        if (c.address.isNotEmpty && _cityCtrl.text.trim().isEmpty) {
          _cityCtrl.text = c.address.split(',').last.trim();
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Visiting card details filled — review & connect!')),
      );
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
    _loadEvent();
  }

  Future<void> _loadEvent() async {
    try {
      final ev = await VimsApiService.getPublicEvent(widget.initialSlug);
      if (!mounted) return;
      setState(() {
        _eventName = (ev['name'] ?? 'VIMS Event').toString();
        _eventMeta = '${ev['venue'] ?? ''} · ${ev['attendeeCount'] ?? 0} attendees';
      });
    } catch (e) {
      if (mounted) setState(() => _eventMeta = 'Event Check-In');
    }
  }

  Future<void> _checkRegistration() async {
    final ident = _identCtrl.text.trim();
    if (ident.isEmpty) {
      setState(() => _error = 'Please enter your email or mobile number');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.checkAttendee(widget.initialSlug, ident);
      if (res['registered'] == true) {
        final otpRes = await VimsApiService.sendAttendeeOtp(widget.initialSlug, ident);
        if (!mounted) return;
        _otpCtrl.text = (otpRes['devOtp'] ?? '').toString();
        setState(() {
          _otpHint = 'OTP sent to ${otpRes['email'] ?? ident} (auto-filled for quick test)';
          _step = 1;
        });
      } else {
        if (!mounted) return;
        if (ident.contains('@')) {
          _emailCtrl.text = ident;
        } else {
          _phoneCtrl.text = ident;
        }
        setState(() => _step = 3);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyOtp() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.verifyAttendeeOtp(
        widget.initialSlug,
        _identCtrl.text.trim(),
        _otpCtrl.text.trim(),
      );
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

      if (res['needsOnboarding'] == true) {
        _pendingSession = session;
        setState(() => _step = 2);
      } else {
        widget.onAuthenticated(session);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitBusinessConnect() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await VimsApiService.updateMe({
        if (_companyCtrl.text.trim().isNotEmpty) 'company': _companyCtrl.text.trim(),
        if (_desigCtrl.text.trim().isNotEmpty) 'designation': _desigCtrl.text.trim(),
        if (_industryCtrl.text.trim().isNotEmpty) 'industry': _industryCtrl.text.trim(),
        if (_cityCtrl.text.trim().isNotEmpty) 'city': _cityCtrl.text.trim(),
        'connectAll': _connectAll,
        'connectCategory': _connectAll ? null : _selectedCategory,
      });
      if (!mounted) return;
      if (_pendingSession != null) {
        widget.onAuthenticated(_pendingSession!);
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitWalkIn() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await VimsApiService.walkInRegister({
        'eventSlug': widget.initialSlug,
        'firstName': _fnameCtrl.text.trim(),
        'lastName': _lnameCtrl.text.trim(),
        'email': _emailCtrl.text.trim(),
        'phone': _phoneCtrl.text.trim(),
        'company': _companyCtrl.text.trim(),
        'designation': _desigCtrl.text.trim(),
        'industry': _industryCtrl.text.trim(),
        'city': _cityCtrl.text.trim(),
        'connectAll': _connectAll,
        'connectCategory': _connectAll ? null : _selectedCategory,
      });
      final user = (res['user'] as Map<String, dynamic>?) ?? const {};
      final session = VimsUserSession(
        token: (res['accessToken'] ?? '').toString(),
        role: 'attendee',
        email: (user['email'] ?? _emailCtrl.text.trim()).toString(),
        name: '${user['firstName'] ?? _fnameCtrl.text.trim()} ${user['lastName'] ?? ''}'.trim(),
        eventId: user['eventId']?.toString(),
        eventSlug: widget.initialSlug,
      );
      await VimsApiService.saveSession(session);
      if (!mounted) return;
      widget.onAuthenticated(session);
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
          Container(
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

          if (_step == 0) _buildStepIdentify(),
          if (_step == 1) _buildStepOtp(),
          if (_step == 2) _buildStepBusinessConnect(),
          if (_step == 3) _buildStepWalkIn(),

          const SizedBox(height: 16),
          // Install App -> Play Store Banner (for web QR check-in users without the app)
          VimsGlassCard(
            radius: 18,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            onTap: () => openExternalUrl(kPlayStoreAppUrl),
            child: const Row(
              children: [
                Icon(Icons.shop_rounded, color: VimsColors.tealLight, size: 22),
                SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Get the VIMS Events App',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                      ),
                      Text(
                        'Install from Google Play Store for instant access',
                        style: TextStyle(fontSize: 11, color: VimsColors.mutedDark),
                      ),
                    ],
                  ),
                ),
                Icon(Icons.open_in_new_rounded, size: 17, color: VimsColors.gold),
              ],
            ),
          ),

          const SizedBox(height: 10),
          TextButton(
            onPressed: widget.onSwitchPortal,
            child: const Text(
              'Organiser or Super Admin? Switch Portal →',
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
            ),
          ),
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
            'Enter Email or Mobile Number',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          const Text(
            'We check if you are already registered for this event.',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _identCtrl,
            decoration: const InputDecoration(
              labelText: 'Email or Mobile',
              hintText: 'e.g. attendee@test.com or 9876500001',
            ),
            onSubmitted: (_) => _checkRegistration(),
          ),
          const SizedBox(height: 14),
          _goldButton(_busy ? 'Checking…' : 'Continue →', _busy ? null : _checkRegistration),
        ],
      ),
    );
  }

  Widget _buildStepOtp() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Verify OTP', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text(_otpHint, style: const TextStyle(fontSize: 12, color: VimsColors.mutedDark)),
          const SizedBox(height: 12),
          TextField(
            controller: _otpCtrl,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: '6-Digit OTP', hintText: 'Enter OTP'),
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
              _busy ? 'Verifying…' : 'Verify & Continue →',
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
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
            'Business Details & Connect',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          const Text(
            'Already registered! Upload your visiting card to auto-fill or enter manually below.',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _scanningCard ? null : _autoFillFromVisitingCard,
            icon: const Icon(Icons.contact_mail_outlined, size: 18),
            label: Text(
              _scanningCard ? 'Reading Visiting Card…' : 'Upload Visiting Card (Auto-Fill)',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5),
            ),
            style: OutlinedButton.styleFrom(
              padding: const EdgeInsets.symmetric(vertical: 11),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _companyCtrl,
                  decoration: const InputDecoration(labelText: 'Company', hintText: 'e.g. Acme Tech'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _desigCtrl,
                  decoration: const InputDecoration(labelText: 'Designation', hintText: 'e.g. Founder'),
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
                  decoration: const InputDecoration(labelText: 'Industry', hintText: 'e.g. Software'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _cityCtrl,
                  decoration: const InputDecoration(labelText: 'City', hintText: 'e.g. Chennai'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          _buildConnectControls(),
          const SizedBox(height: 14),
          _goldButton(_busy ? 'Connecting…' : 'Connect & Enter Event →', _busy ? null : _submitBusinessConnect),
        ],
      ),
    );
  }

  Widget _buildStepWalkIn() {
    return VimsGlassCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Event Registration & Business Details',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          const Text(
            'Upload a visiting card to auto-fill or register manually & connect.',
            style: TextStyle(fontSize: 12, color: VimsColors.mutedDark),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _scanningCard ? null : _autoFillFromVisitingCard,
            icon: const Icon(Icons.contact_mail_outlined, size: 18),
            label: Text(
              _scanningCard ? 'Reading Visiting Card…' : 'Upload Visiting Card (Auto-Fill)',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5),
            ),
            style: OutlinedButton.styleFrom(
              padding: const EdgeInsets.symmetric(vertical: 11),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _fnameCtrl,
                  decoration: const InputDecoration(labelText: 'First Name', hintText: 'e.g. Priya'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _lnameCtrl,
                  decoration: const InputDecoration(labelText: 'Last Name', hintText: 'e.g. Sharma'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Email', hintText: 'e.g. priya@acme.com'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _phoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Phone', hintText: 'e.g. 9876543210'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _companyCtrl,
                  decoration: const InputDecoration(labelText: 'Company', hintText: 'e.g. Acme Tech'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _desigCtrl,
                  decoration: const InputDecoration(labelText: 'Designation', hintText: 'e.g. Founder'),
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
                  decoration: const InputDecoration(labelText: 'Industry', hintText: 'e.g. Software'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _cityCtrl,
                  decoration: const InputDecoration(labelText: 'City', hintText: 'e.g. Chennai'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          _buildConnectControls(),
          const SizedBox(height: 14),
          _goldButton(
            _busy ? 'Registering…' : 'Register, Connect & Enter Home →',
            _busy ? null : _submitWalkIn,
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
