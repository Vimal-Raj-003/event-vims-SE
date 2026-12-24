import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';

class ScanScreen extends StatefulWidget {
  final String defaultEventId;
  final String defaultEventName;
  final ValueChanged<MobileSession> onOnboardComplete;

  const ScanScreen({
    super.key,
    required this.defaultEventId,
    required this.defaultEventName,
    required this.onOnboardComplete,
  });

  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  int _step = 0; // 0: choose, 1: form, 2: connect
  bool _scanning = false;
  bool _submitting = false;
  String? _scanMeta;
  String _profileMode = 'Business';

  late final TextEditingController _eventIdCtrl;
  final _firstNameCtrl = TextEditingController();
  final _lastNameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _roleCtrl = TextEditingController();
  final _companyCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  final _searchCtrl = TextEditingController();

  String _industry = 'Software';
  String _targetCategory = 'Software';
  bool _connectToAll = true;
  bool _loadingPreview = false;
  List<PreviewAttendee> _previewList = [];
  final Set<String> _selectedIds = {};

  @override
  void initState() {
    super.initState();
    _eventIdCtrl = TextEditingController(text: widget.defaultEventId);
  }

  int get _completeness {
    final fields = [
      _firstNameCtrl.text,
      _lastNameCtrl.text,
      _emailCtrl.text,
      _phoneCtrl.text,
      _roleCtrl.text,
      _companyCtrl.text,
      _industry,
      _cityCtrl.text,
      _addressCtrl.text,
    ];
    final filled = fields.where((v) => v.trim().isNotEmpty).length;
    return ((filled / fields.length) * 100).round();
  }

  Future<void> _pickAndScan(ImageSource source) async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(source: source, imageQuality: 92);
    if (picked == null) return;

    setState(() => _scanning = true);
    try {
      final bytes = await picked.readAsBytes();
      final res = await ApiService.scanVisitingCardBytes(bytes, picked.name);
      if (!mounted) return;
      setState(() {
        if (res.fields.firstName.isNotEmpty) _firstNameCtrl.text = res.fields.firstName;
        if (res.fields.lastName.isNotEmpty) _lastNameCtrl.text = res.fields.lastName;
        if (res.fields.email.isNotEmpty) _emailCtrl.text = res.fields.email;
        if (res.fields.phone.isNotEmpty) _phoneCtrl.text = res.fields.phone;
        if (res.fields.designation.isNotEmpty) _roleCtrl.text = res.fields.designation;
        if (res.fields.company.isNotEmpty) _companyCtrl.text = res.fields.company;
        if (res.fields.city.isNotEmpty) _cityCtrl.text = res.fields.city;
        if (res.fields.address.isNotEmpty) _addressCtrl.text = res.fields.address;
        if (kEventCategories.contains(res.fields.industry)) {
          _industry = res.fields.industry;
          _targetCategory = res.fields.industry;
        }
        _scanMeta = res.source == 'ai_fallback'
            ? 'AI Vision Fallback (${res.confidence}%)'
            : 'Smart Rust OCR (${res.confidence}% confidence)';
        _step = 1;
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('OCR failed: $e — fill form manually.')),
      );
      setState(() => _step = 1);
    } finally {
      if (mounted) setState(() => _scanning = false);
    }
  }

  Future<void> _loadPreview() async {
    if (_connectToAll) return;
    setState(() => _loadingPreview = true);
    final list = await ApiService.fetchPreviewAttendees(
      _eventIdCtrl.text.trim(),
      category: _targetCategory,
      search: _searchCtrl.text,
    );
    if (mounted) {
      setState(() {
        _previewList = list;
        _loadingPreview = false;
      });
    }
  }

  Future<void> _finishJoin() async {
    if (_firstNameCtrl.text.trim().isEmpty || _emailCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('First Name and Email are required.')),
      );
      return;
    }
    setState(() => _submitting = true);
    try {
      final res = await ApiService.quickOnboard({
        'eventId': _eventIdCtrl.text.trim(),
        'email': _emailCtrl.text.trim(),
        'firstName': _firstNameCtrl.text.trim(),
        'lastName': _lastNameCtrl.text.trim(),
        'phone': _phoneCtrl.text.trim(),
        'designation': _roleCtrl.text.trim(),
        'company': _companyCtrl.text.trim(),
        'industry': _industry,
        'businessType': _profileMode,
        'city': _cityCtrl.text.trim(),
        'address': _addressCtrl.text.trim(),
        'targetCategory': _targetCategory,
        'connectToAllCategory': _connectToAll,
        'selectedAttendeeIds': _connectToAll ? [] : _selectedIds.toList(),
      });

      final user = (res['user'] ?? {}) as Map<String, dynamic>;
      final session = MobileSession(
        accessToken: (res['accessToken'] ?? '') as String,
        eventId: _eventIdCtrl.text.trim(),
        eventName: widget.defaultEventName,
        name: (user['name'] ?? _firstNameCtrl.text.trim()) as String,
        email: _emailCtrl.text.trim(),
        phone: _phoneCtrl.text.trim(),
        designation: _roleCtrl.text.trim(),
        company: _companyCtrl.text.trim(),
        city: _cityCtrl.text.trim(),
        completeness: _completeness,
        connectionsSentCount: (res['connectionsSentCount'] ?? 0) as int,
      );
      await ApiService.saveSession(session);
      widget.onOnboardComplete(session);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 110),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Event Community Banner
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.primarySoft,
              border: Border.all(color: AppColors.primaryBorder),
              borderRadius: BorderRadius.circular(18),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'EVENT COMMUNITY',
                      style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: AppColors.primary),
                    ),
                    Text(
                      widget.defaultEventName,
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.text),
                    ),
                  ],
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(
                    color: AppColors.emeraldSoft,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    'Step ${_step + 1} / 3',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.emerald),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),

          if (_step == 0) _buildStepChoose(),
          if (_step == 1) _buildStepForm(),
          if (_step == 2) _buildStepConnect(),
        ],
      ),
    );
  }

  Widget _buildStepChoose() {
    if (_scanning) {
      return Container(
        padding: const EdgeInsets.all(28),
        decoration: BoxDecoration(color: AppColors.card, borderRadius: BorderRadius.circular(22)),
        child: const Column(
          children: [
            CircularProgressIndicator(color: AppColors.primary),
            SizedBox(height: 14),
            Text('Analysing visiting card with Rust OCR…', style: TextStyle(fontWeight: FontWeight.w800)),
            SizedBox(height: 4),
            Text('Extracting name, phone, email, role & company', style: TextStyle(fontSize: 12, color: AppColors.textMuted)),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('How would you like to join?', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        const Text(
          'Scan your visiting card with back camera (Smart OCR auto-fill) or fill manually.',
          style: TextStyle(fontSize: 13, color: AppColors.textMuted),
        ),
        const SizedBox(height: 16),
        InkWell(
          onTap: () => _pickAndScan(ImageSource.camera),
          borderRadius: BorderRadius.circular(22),
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.primarySoft,
              border: Border.all(color: AppColors.primary, width: 2),
              borderRadius: BorderRadius.circular(22),
            ),
            child: const Row(
              children: [
                CircleAvatar(radius: 24, backgroundColor: AppColors.primary, child: Icon(Icons.camera_alt_rounded, color: Colors.white)),
                SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Scan Visiting Card (Camera)', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      Text('Back camera capture + RapidOCR auto-fill', style: TextStyle(fontSize: 12, color: AppColors.textMuted)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: () => _pickAndScan(ImageSource.gallery),
          icon: const Icon(Icons.photo_library_rounded),
          label: const Text('Upload Visiting Card from Gallery'),
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(vertical: 13),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          ),
        ),
        const SizedBox(height: 12),
        InkWell(
          onTap: () => setState(() => _step = 1),
          borderRadius: BorderRadius.circular(22),
          child: Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.card,
              border: Border.all(color: AppColors.border),
              borderRadius: BorderRadius.circular(22),
            ),
            child: const Row(
              children: [
                CircleAvatar(radius: 24, backgroundColor: AppColors.bg, child: Icon(Icons.edit_note_rounded, color: AppColors.text)),
                SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Fill Form Manually', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      Text('Enter name, email, phone & business/personal card details', style: TextStyle(fontSize: 12, color: AppColors.textMuted)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildStepForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Your Visiting Card', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                  Text(
                    _scanMeta ?? 'Complete all fields for Top Rated badge',
                    style: const TextStyle(fontSize: 12, color: AppColors.textMuted),
                  ),
                ],
              ),
            ),
            TextButton.icon(
              onPressed: () => _pickAndScan(ImageSource.camera),
              icon: const Icon(Icons.camera_alt_rounded, size: 16),
              label: const Text('Rescan'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: AppColors.card, borderRadius: BorderRadius.circular(16)),
          child: Column(
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Profile Completeness', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                  Text(
                    '$_completeness% ${_completeness >= 85 ? '⭐ Top Rated' : ''}',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.emerald),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              LinearProgressIndicator(
                value: _completeness / 100,
                backgroundColor: AppColors.bg,
                color: AppColors.emerald,
                borderRadius: BorderRadius.circular(99),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: AppColors.card, borderRadius: BorderRadius.circular(20)),
          child: Column(
            children: [
              _field('First Name *', _firstNameCtrl),
              _field('Last Name', _lastNameCtrl),
              _field('Email *', _emailCtrl, type: TextInputType.emailAddress),
              _field('Phone Number', _phoneCtrl, type: TextInputType.phone),
              _field('Role / Designation', _roleCtrl),
              _field('Company', _companyCtrl),
              _field('City', _cityCtrl),
              _field('Address / Website', _addressCtrl),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _step = 0),
              child: const Text('Back'),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton(
                onPressed: () {
                  setState(() => _step = 2);
                  _loadPreview();
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: const StadiumBorder(),
                ),
                child: const Text('Next: Who to Connect →', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildStepConnect() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('Who do you want to connect?', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        const Text(
          'Phone & full visiting card unlock only after they accept.',
          style: TextStyle(fontSize: 12.5, color: AppColors.textMuted),
        ),
        const SizedBox(height: 12),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: kEventCategories.map((c) {
              final active = _targetCategory == c;
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(c),
                  selected: active,
                  onSelected: (_) {
                    setState(() => _targetCategory = c);
                    _loadPreview();
                  },
                ),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 12),
        // Default-checked "Connect to all [Category]"
        CheckboxListTile(
          value: _connectToAll,
          onChanged: (v) {
            setState(() => _connectToAll = v ?? true);
            _loadPreview();
          },
          tileColor: AppColors.primarySoft,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: const BorderSide(color: AppColors.primary, width: 1.5),
          ),
          title: Text('Connect to all $_targetCategory', style: const TextStyle(fontWeight: FontWeight.w800)),
          subtitle: const Text(
            'Auto-send requests to everyone in this category. Uncheck to search or pick Top Rated.',
            style: TextStyle(fontSize: 12),
          ),
        ),
        if (!_connectToAll) ...[
          const SizedBox(height: 12),
          TextField(
            controller: _searchCtrl,
            onChanged: (_) => _loadPreview(),
            decoration: InputDecoration(
              hintText: 'Search person by name or company…',
              filled: true,
              fillColor: AppColors.card,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            ),
          ),
          const SizedBox(height: 8),
          if (_loadingPreview)
            const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator()))
          else
            ..._previewList.map((p) {
              final checked = _selectedIds.contains(p.id);
              return CheckboxListTile(
                value: checked,
                onChanged: (_) => setState(() {
                  checked ? _selectedIds.remove(p.id) : _selectedIds.add(p.id);
                }),
                title: Text('${p.name} ${p.isTopRated ? '⭐' : ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text('${p.designation} · ${p.company}'),
              );
            }),
        ],
        const SizedBox(height: 16),
        Row(
          children: [
            OutlinedButton(
              onPressed: () => setState(() => _step = 1),
              child: const Text('Back'),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton(
                onPressed: _submitting ? null : _finishJoin,
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  padding: const EdgeInsets.symmetric(vertical: 15),
                  shape: const StadiumBorder(),
                ),
                child: Text(
                  _submitting ? 'Joining Event…' : 'Create Profile & Enter →',
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _field(String label, TextEditingController ctrl, {TextInputType? type}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextField(
        controller: ctrl,
        keyboardType: type,
        onChanged: (_) => setState(() {}),
        decoration: InputDecoration(
          labelText: label,
          filled: true,
          fillColor: AppColors.bg,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(14),
            borderSide: const BorderSide(color: AppColors.border),
          ),
        ),
      ),
    );
  }
}
