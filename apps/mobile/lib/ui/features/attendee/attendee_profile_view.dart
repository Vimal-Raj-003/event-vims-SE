import 'package:flutter/material.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/flip_business_card.dart';
import '../../core/vims_theme.dart';

class AttendeeProfileView extends StatefulWidget {
  final AttendeeProfile? profile;
  final bool isDark;
  final ValueChanged<bool> onToggleDark;
  final VoidCallback onProfileUpdated;
  final VoidCallback onLogout;

  const AttendeeProfileView({
    super.key,
    required this.profile,
    required this.isDark,
    required this.onToggleDark,
    required this.onProfileUpdated,
    required this.onLogout,
  });

  @override
  State<AttendeeProfileView> createState() => _AttendeeProfileViewState();
}

class _AttendeeProfileViewState extends State<AttendeeProfileView> {
  CardFinish _finish = CardFinish.navy;
  bool _settingsOpen = false;
  bool _saving = false;

  final _fnameCtrl = TextEditingController();
  final _lnameCtrl = TextEditingController();
  final _companyCtrl = TextEditingController();
  final _desigCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _industryCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _syncControllers();
    VimsApiService.loadCardFinish().then((f) {
      if (!mounted) return;
      setState(() {
        if (f == 'ivory') _finish = CardFinish.ivory;
        else if (f == 'obsidian') _finish = CardFinish.obsidian;
        else _finish = CardFinish.navy;
      });
    });
  }

  @override
  void didUpdateWidget(covariant AttendeeProfileView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.profile != widget.profile) _syncControllers();
  }

  void _syncControllers() {
    final p = widget.profile;
    if (p == null) return;
    _fnameCtrl.text = p.firstName;
    _lnameCtrl.text = p.lastName;
    _companyCtrl.text = p.company;
    _desigCtrl.text = p.designation;
    _phoneCtrl.text = p.phone;
    _cityCtrl.text = p.city;
    _industryCtrl.text = p.industry;
  }

  void _selectFinish(CardFinish f) {
    setState(() => _finish = f);
    VimsApiService.saveCardFinish(f.name);
  }

  Future<void> _saveDetails() async {
    setState(() => _saving = true);
    try {
      await VimsApiService.updateMe({
        'firstName': _fnameCtrl.text.trim(),
        'lastName': _lnameCtrl.text.trim(),
        'company': _companyCtrl.text.trim(),
        'designation': _desigCtrl.text.trim(),
        'phone': _phoneCtrl.text.trim(),
        'city': _cityCtrl.text.trim(),
        'industry': _industryCtrl.text.trim(),
      });
      widget.onProfileUpdated();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Profile & business card updated!')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.profile;
    if (p == null) {
      return const Center(child: CircularProgressIndicator(color: VimsColors.gold));
    }
    final qrPayload = '${detectWebOrigin()}/e/${p.eventSlug}';

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
      children: [
        const Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'My Business Card',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            Text(
              'Tap card to flip ↻',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: VimsColors.gold,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),

        // 3 Signature Finishes: Navy · Ivory · Obsidian
        Row(
          children: [
            _finishChip(CardFinish.navy, 'Navy', VimsColors.navy),
            const SizedBox(width: 8),
            _finishChip(CardFinish.ivory, 'Ivory', const Color(0xFFF4EFE4)),
            const SizedBox(width: 8),
            _finishChip(CardFinish.obsidian, 'Obsidian', const Color(0xFF090D16)),
          ],
        ),
        const SizedBox(height: 12),

        // 3D Flip Digital Business Card (Front = NO QR, Back = QR)
        FlipBusinessCard(profile: p, qrPayload: qrPayload, finish: _finish),
        const SizedBox(height: 16),

        // Settings Panel inside Profile ONLY
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              InkWell(
                onTap: () => setState(() => _settingsOpen = !_settingsOpen),
                borderRadius: BorderRadius.circular(14),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Row(
                        children: [
                          Icon(Icons.settings_rounded, size: 19, color: VimsColors.gold),
                          SizedBox(width: 8),
                          Text(
                            'Settings',
                            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                          ),
                        ],
                      ),
                      Icon(
                        _settingsOpen ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded,
                        color: VimsColors.mutedDark,
                      ),
                    ],
                  ),
                ),
              ),
              if (_settingsOpen) ...[
                const SizedBox(height: 12),
                SwitchListTile(
                  value: widget.isDark,
                  onChanged: widget.onToggleDark,
                  contentPadding: EdgeInsets.zero,
                  activeColor: VimsColors.teal,
                  title: const Text(
                    'Dark Mode',
                    style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                  ),
                  subtitle: Text(
                    widget.isDark ? 'Obsidian Navy active' : 'Warm Editorial Cream active',
                    style: const TextStyle(fontSize: 11.5, color: VimsColors.mutedDark),
                  ),
                ),
                const Divider(),
                const SizedBox(height: 8),
                const Text(
                  'Edit Business Details',
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _fnameCtrl,
                        decoration: const InputDecoration(labelText: 'First Name'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _lnameCtrl,
                        decoration: const InputDecoration(labelText: 'Last Name'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _companyCtrl,
                        decoration: const InputDecoration(labelText: 'Company'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _desigCtrl,
                        decoration: const InputDecoration(labelText: 'Designation'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _phoneCtrl,
                        decoration: const InputDecoration(labelText: 'Phone'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _cityCtrl,
                        decoration: const InputDecoration(labelText: 'City'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _industryCtrl,
                  decoration: const InputDecoration(labelText: 'Industry'),
                ),
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: _saving ? null : _saveDetails,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    _saving ? 'Saving…' : 'Save Business Details',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () async {
                          try {
                            await VimsApiService.downloadContactsExcel();
                          } catch (_) {}
                        },
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: const Text('Export Cards Excel', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: widget.onLogout,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFFF43F5E),
                          side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.4)),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                        child: const Text('Sign Out', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _finishChip(CardFinish f, String label, Color dot) {
    final active = _finish == f;
    return GestureDetector(
      onTap: () => _selectFinish(f),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(999),
          color: Theme.of(context).cardColor,
          border: Border.all(
            color: active ? VimsColors.teal : VimsColors.gold.withValues(alpha: 0.3),
            width: active ? 1.8 : 1,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 12,
              height: 12,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: dot,
                border: Border.all(color: VimsColors.gold, width: 1.3),
              ),
            ),
            const SizedBox(width: 6),
            Text(label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
          ],
        ),
      ),
    );
  }
}
