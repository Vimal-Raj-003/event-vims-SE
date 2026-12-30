import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/flip_business_card.dart';
import '../../core/vims_theme.dart';

/// Clean Executive Business Card View — Front (Info, NO QR) · Flip (QR) · Download & Share (No Settings Clutter)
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
  final GlobalKey _cardBoundaryKey = GlobalKey();
  CardFinish _finish = CardFinish.navy;
  bool _downloading = false;
  bool _sharing = false;

  @override
  void initState() {
    super.initState();
    VimsApiService.loadCardFinish().then((f) {
      if (!mounted) return;
      setState(() {
        if (f == 'ivory') {
          _finish = CardFinish.ivory;
        } else if (f == 'obsidian') {
          _finish = CardFinish.obsidian;
        } else {
          _finish = CardFinish.navy;
        }
      });
    });
  }

  void _selectFinish(CardFinish f) {
    setState(() => _finish = f);
    VimsApiService.saveCardFinish(f.name);
  }

  Future<Uint8List?> _captureCardPng() async {
    try {
      final ctx = _cardBoundaryKey.currentContext;
      if (ctx == null) return null;
      final boundary = ctx.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return null;
      final image = await boundary.toImage(pixelRatio: 3.0);
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      return byteData?.buffer.asUint8List();
    } catch (_) {
      return null;
    }
  }

  String _cardFilename(AttendeeProfile p) {
    final safe = (p.fullName.isNotEmpty ? p.fullName : 'business-card')
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-|-$'), '');
    return 'vims-$safe-card.png';
  }

  String _cardShareText(AttendeeProfile p, String url) {
    final lines = <String>[
      p.fullName,
      if (p.designation.isNotEmpty || p.company.isNotEmpty)
        [p.designation, p.company].where((s) => s.isNotEmpty).join(' · '),
      if (p.phone.isNotEmpty) 'Phone: ${p.phone}',
      if (p.email.isNotEmpty) 'Email: ${p.email}',
      if (p.city.isNotEmpty) 'Location: ${p.city}',
      'Connect with me on VIMS Events: $url',
    ];
    return lines.join('\n');
  }

  Future<void> _handleDownload(AttendeeProfile p) async {
    if (_downloading) return;
    setState(() => _downloading = true);
    try {
      final bytes = await _captureCardPng();
      if (bytes == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Could not export card image. Please try again.')),
        );
        return;
      }
      downloadBytesInBrowser(bytes, _cardFilename(p), 'image/png');
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Business card PNG downloaded!')),
      );
    } finally {
      if (mounted) setState(() => _downloading = false);
    }
  }

  Future<void> _handleShare(AttendeeProfile p, String qrUrl) async {
    if (_sharing) return;
    setState(() => _sharing = true);
    try {
      final bytes = await _captureCardPng();
      final text = _cardShareText(p, qrUrl);
      if (bytes != null) {
        final shared = await shareBusinessCardInBrowser(
          pngBytes: bytes,
          filename: _cardFilename(p),
          title: '${p.fullName} — Digital Business Card',
          text: text,
          url: qrUrl,
        );
        if (shared) return;
      }
      if (!mounted) return;
      _openShareAppsSheet(p, qrUrl, text, bytes);
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  void _openShareAppsSheet(
    AttendeeProfile p,
    String qrUrl,
    String text,
    Uint8List? pngBytes,
  ) {
    final encoded = Uri.encodeComponent(text);
    final subject = Uri.encodeComponent('${p.fullName} — Business Card');
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (sheetCtx) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 26),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Share Business Card',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                ),
                IconButton(
                  onPressed: () => Navigator.pop(sheetCtx),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                _shareAppBtn(
                  icon: Icons.chat_rounded,
                  label: 'WhatsApp',
                  color: const Color(0xFF25D366),
                  onTap: () {
                    Navigator.pop(sheetCtx);
                    openExternalUrl('https://wa.me/?text=$encoded');
                  },
                ),
                _shareAppBtn(
                  icon: Icons.mail_rounded,
                  label: 'Email',
                  color: VimsColors.royal,
                  onTap: () {
                    Navigator.pop(sheetCtx);
                    openExternalUrl('mailto:?subject=$subject&body=$encoded');
                  },
                ),
                _shareAppBtn(
                  icon: Icons.copy_rounded,
                  label: 'Copy Text',
                  color: VimsColors.teal,
                  onTap: () {
                    Clipboard.setData(ClipboardData(text: text));
                    Navigator.pop(sheetCtx);
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Business card details copied!')),
                    );
                  },
                ),
                _shareAppBtn(
                  icon: Icons.download_rounded,
                  label: 'Save PNG',
                  color: VimsColors.gold,
                  onTap: () {
                    Navigator.pop(sheetCtx);
                    if (pngBytes != null) {
                      downloadBytesInBrowser(pngBytes, _cardFilename(p), 'image/png');
                    } else {
                      _handleDownload(p);
                    }
                  },
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _shareAppBtn({
    required IconData icon,
    required String label,
    required Color color,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Padding(
        padding: const EdgeInsets.all(6),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 50,
              height: 50,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: color.withValues(alpha: 0.16),
                border: Border.all(color: color.withValues(alpha: 0.45)),
              ),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(height: 6),
            Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
          ],
        ),
      ),
    );
  }

  void _openEditCardSheet(AttendeeProfile p) {
    final fnameCtrl = TextEditingController(text: p.firstName);
    final lnameCtrl = TextEditingController(text: p.lastName);
    final companyCtrl = TextEditingController(text: p.company);
    final desigCtrl = TextEditingController(text: p.designation);
    final phoneCtrl = TextEditingController(text: p.phone);
    final cityCtrl = TextEditingController(text: p.city);
    final industryCtrl = TextEditingController(text: p.industry);
    bool saving = false;

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (sheetCtx) => StatefulBuilder(
        builder: (sheetCtx, setModalState) => Padding(
          padding: EdgeInsets.only(
            left: 20,
            right: 20,
            top: 16,
            bottom: MediaQuery.viewInsetsOf(sheetCtx).bottom + 24,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      'Edit Card Details',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(sheetCtx),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: fnameCtrl,
                        decoration: const InputDecoration(labelText: 'First Name'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: lnameCtrl,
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
                        controller: desigCtrl,
                        decoration: const InputDecoration(labelText: 'Profession / Role'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: companyCtrl,
                        decoration: const InputDecoration(labelText: 'Company'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: phoneCtrl,
                        decoration: const InputDecoration(labelText: 'Phone'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: cityCtrl,
                        decoration: const InputDecoration(labelText: 'City'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: industryCtrl,
                  decoration: const InputDecoration(labelText: 'Industry'),
                ),
                const SizedBox(height: 14),
                ElevatedButton(
                  onPressed: saving
                      ? null
                      : () async {
                          setModalState(() => saving = true);
                          try {
                            await VimsApiService.updateMe({
                              'firstName': fnameCtrl.text.trim(),
                              'lastName': lnameCtrl.text.trim(),
                              'company': companyCtrl.text.trim(),
                              'designation': desigCtrl.text.trim(),
                              'phone': phoneCtrl.text.trim(),
                              'city': cityCtrl.text.trim(),
                              'industry': industryCtrl.text.trim(),
                            });
                            widget.onProfileUpdated();
                            if (sheetCtx.mounted) Navigator.pop(sheetCtx);
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Business card updated!')),
                              );
                            }
                          } catch (e) {
                            setModalState(() => saving = false);
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(e.toString().replaceFirst('Exception: ', '')),
                                ),
                              );
                            }
                          }
                        },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.teal,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  child: Text(
                    saving ? 'Saving…' : 'Save Business Card',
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

  @override
  Widget build(BuildContext context) {
    final p = widget.profile;
    if (p == null) {
      return const Center(child: CircularProgressIndicator(color: VimsColors.gold));
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final qrPayload = '${detectWebOrigin()}/e/${p.eventSlug}';

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 118),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'My Business Card',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
                SizedBox(height: 1),
                Text(
                  'Tap card to flip for QR ↻',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: VimsColors.gold,
                  ),
                ),
              ],
            ),
            Row(
              children: [
                IconButton(
                  onPressed: () => _openEditCardSheet(p),
                  tooltip: 'Edit Card',
                  icon: const Icon(Icons.edit_outlined, size: 20),
                ),
                IconButton(
                  onPressed: () => widget.onToggleDark(!widget.isDark),
                  tooltip: widget.isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
                  icon: Icon(
                    widget.isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
                    size: 20,
                  ),
                ),
                IconButton(
                  onPressed: widget.onLogout,
                  tooltip: 'Sign Out',
                  icon: const Icon(Icons.logout_rounded, size: 20, color: Color(0xFFF43F5E)),
                ),
              ],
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
        const SizedBox(height: 14),

        // 3D Flip Digital Business Card (Front = Executive Info, NO QR | Back = QR)
        RepaintBoundary(
          key: _cardBoundaryKey,
          child: FlipBusinessCard(profile: p, qrPayload: qrPayload, finish: _finish),
        ),
        const SizedBox(height: 16),

        // Direct Download & Share Actions (Zero Settings Clutter)
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: _downloading ? null : () => _handleDownload(p),
                icon: const Icon(Icons.download_rounded, size: 18),
                label: Text(
                  _downloading ? 'Saving…' : 'Download',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: isDark ? VimsColors.sand : VimsColors.navy,
                  side: BorderSide(
                    color: isDark ? VimsColors.gold.withValues(alpha: 0.45) : VimsColors.navy,
                    width: 1.3,
                  ),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: ElevatedButton.icon(
                onPressed: _sharing ? null : () => _handleShare(p, qrPayload),
                icon: const Icon(Icons.ios_share_rounded, size: 18),
                label: Text(
                  _sharing ? 'Sharing…' : 'Share Card',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: VimsColors.teal,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                ),
              ),
            ),
          ],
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
