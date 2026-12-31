import 'dart:convert';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../data/models/vims_models.dart';
import '../../../data/services/browser_helper.dart';
import '../../../data/services/vims_api_service.dart';
import '../../core/vims_sonner.dart';
import '../../core/vims_theme.dart';
import 'native_qr_scanner_page.dart';

class AttendeeScanView extends StatefulWidget {
  final ValueChanged<String> onOpenEventSlug;

  const AttendeeScanView({super.key, required this.onOpenEventSlug});

  @override
  State<AttendeeScanView> createState() => _AttendeeScanViewState();
}

class _AttendeeScanViewState extends State<AttendeeScanView> {
  int _qrTab = 0; // 0: Scan QR, 1: Enter Event Code
  final _slugCtrl = TextEditingController();
  final _picker = ImagePicker();

  bool _scanning = false;
  String? _progressText;
  String? _error;
  String? _qrError;

  // Fresh session-only scanned cards (old previously saved cards removed by request)
  final List<ScannedCardDraft> _activeCards = [];

  void _handleDecodedQr(String raw) {
    final txt = raw.trim();
    if (txt.isEmpty) return;

    // 1. Parse URL query params (`?event=<slug>`, `?portal=attendee&event=<slug>`, `?eventSlug=<slug>`)
    final uri = Uri.tryParse(txt);
    if (uri != null) {
      final qp = uri.queryParameters;
      final evParam = (qp['event'] ?? qp['eventSlug'] ?? qp['slug'] ?? '').trim();
      if (evParam.isNotEmpty) {
        widget.onOpenEventSlug(Uri.decodeComponent(evParam));
        return;
      }
    }

    // 2. Parse `/e/<slug>` path format
    final m = RegExp(r'/e/([^/?#]+)').firstMatch(txt);
    if (m != null && m.group(1) != null) {
      widget.onOpenEventSlug(Uri.decodeComponent(m.group(1)!));
      return;
    }

    // 3. Fallback: plain event slug / code
    widget.onOpenEventSlug(txt);
  }

  Future<void> _openLiveQrCamera() async {
    setState(() => _qrError = null);
    String? decoded;
    if (kIsWeb) {
      decoded = await openLiveQrScannerOverlay();
    } else {
      decoded = await Navigator.of(context).push<String>(
        MaterialPageRoute<String>(builder: (_) => const NativeQrScannerPage()),
      );
    }
    if (!mounted) return;
    if (decoded != null && decoded.isNotEmpty) {
      _handleDecodedQr(decoded);
    }
  }

  Future<void> _uploadQrPhoto() async {
    setState(() => _qrError = null);
    final file = await _picker.pickImage(source: ImageSource.gallery);
    if (file == null) return;
    String? decoded;
    if (kIsWeb) {
      final bytes = await file.readAsBytes();
      decoded = await decodeQrFromImageBytes(bytes);
    } else {
      decoded = await decodeQrFromNativeFilePath(file.path);
    }
    if (!mounted) return;
    if (decoded != null && decoded.isNotEmpty) {
      _handleDecodedQr(decoded);
    } else {
      setState(() => _qrError = 'Could not read QR from that image — try clearer lighting or Enter Event Code.');
    }
  }

  Future<void> _takePhoto() async {
    final file = await _picker.pickImage(source: ImageSource.camera, imageQuality: 88);
    if (file == null) return;
    await _processFiles([file]);
  }

  Future<void> _uploadFromLibrary() async {
    final files = await _picker.pickMultiImage(imageQuality: 88);
    if (files.isEmpty) return;
    await _processFiles(files.take(50).toList());
  }

  String _norm10(String p) {
    final digits = p.split('/').first.replaceAll(RegExp(r'\D'), '');
    return digits.length >= 10 ? digits.substring(digits.length - 10) : digits;
  }

  Future<void> _processFiles(List<XFile> files) async {
    setState(() {
      _scanning = true;
      _error = null;
    });
    for (int i = 0; i < files.length; i++) {
      if (mounted) {
        setState(() => _progressText = 'Scanning photo ${i + 1} / ${files.length}…');
      }
      try {
        final bytes = await files[i].readAsBytes();
        final extracted = await VimsApiService.scanVisitingCard(bytes, files[i].name);
        if (extracted.isEmpty) {
          if (mounted) {
            setState(() => _error = 'No readable card text detected — try clearer lighting.');
          }
          continue;
        }
        for (final card in extracted) {
          final matchIdx = _activeCards.indexWhere((x) =>
              (card.email.isNotEmpty && x.email.toLowerCase() == card.email.toLowerCase()) ||
              (_norm10(card.phone).length == 10 && _norm10(x.phone) == _norm10(card.phone)));
          if (matchIdx >= 0) {
            final ex = _activeCards[matchIdx];
            if (ex.name.isEmpty) ex.name = card.name;
            if (ex.company.isEmpty) ex.company = card.company;
            if (ex.phone.isEmpty) ex.phone = card.phone;
            if (ex.email.isEmpty) ex.email = card.email;
            if (card.address.length > ex.address.length) ex.address = card.address;
            await VimsApiService.updateContactInDb(ex).catchError((_) {});
          } else {
            card.dbId = await VimsApiService.saveContactToDb(card).catchError((_) => null);
            _activeCards.insert(0, card);
          }
        }
        if (mounted) setState(() {});
      } catch (e) {
        if (mounted) {
          setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
        }
      }
    }
    if (mounted) {
      setState(() {
        _scanning = false;
        _progressText = null;
      });
    }
  }

  Future<void> _exportExcel() async {
    if (_activeCards.isEmpty) return;
    try {
      await VimsApiService.downloadContactsExcel(_activeCards);
      if (!mounted) return;
      VimsSonner.show(context, 'Excel downloaded (${_activeCards.length} cards)!');
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _savePhone(List<ScannedCardDraft> cards, String filename) async {
    if (cards.isEmpty) return;
    try {
      await VimsApiService.saveCardsToPhone(cards, filename);
      if (!mounted) return;
      VimsSonner.show(context, cards.length == 1
                ? 'Saving ${cards.first.phoneDisplayName} to Contacts…'
                : 'Saving all ${cards.length} contacts at once…');
    } catch (e) {
      if (!mounted) return;
      VimsSonner.show(context, e.toString().replaceFirst('Exception: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
      children: [
        // Event QR Card: Scan QR (Live Camera + QR Image) | Enter Event Code
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  _qrTabBtn(0, 'Scan QR'),
                  const SizedBox(width: 8),
                  _qrTabBtn(1, 'Enter Event Code'),
                ],
              ),
              const SizedBox(height: 12),
              if (_qrTab == 0) ...[
                ElevatedButton.icon(
                  onPressed: _openLiveQrCamera,
                  icon: const Icon(Icons.qr_code_scanner_rounded, size: 19),
                  label: const Text('Open Live QR Camera', style: TextStyle(fontWeight: FontWeight.w800)),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.navy,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _uploadQrPhoto,
                  icon: const Icon(Icons.image_search_rounded, size: 18),
                  label: const Text('Upload QR Photo', style: TextStyle(fontWeight: FontWeight.w800)),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                if (_qrError != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    _qrError!,
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFFF43F5E)),
                  ),
                ],
              ] else ...[
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _slugCtrl,
                        decoration: const InputDecoration(labelText: 'Event Code'),
                        onSubmitted: (v) {
                          if (v.trim().isNotEmpty) widget.onOpenEventSlug(v.trim());
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton(
                      onPressed: () {
                        final v = _slugCtrl.text.trim();
                        if (v.isNotEmpty) widget.onOpenEventSlug(v);
                      },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.gold,
                        foregroundColor: VimsColors.midnight,
                        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      child: const Text('Go →', style: TextStyle(fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),

        // Visiting Cards Card (Fresh session only — no old previously saved clutter)
        VimsGlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Visiting Cards',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  if (_activeCards.isNotEmpty)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                          decoration: BoxDecoration(
                            color: VimsColors.gold.withValues(alpha: 0.20),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            '${_activeCards.length} cards',
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: VimsColors.gold,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        TextButton(
                          onPressed: () => setState(() => _activeCards.clear()),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          child: const Text(
                            'Clear',
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFFF43F5E),
                            ),
                          ),
                        ),
                      ],
                    ),
                ],
              ),
              const SizedBox(height: 12),

              // Separate Take Photo vs Upload from Library buttons
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: _scanning ? null : _takePhoto,
                      icon: const Icon(Icons.camera_alt_rounded, size: 17),
                      label: const Text('Take Photo', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: VimsColors.navy,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 13),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _scanning ? null : _uploadFromLibrary,
                      icon: const Icon(Icons.photo_library_rounded, size: 17),
                      label: const Text('Upload Library', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 13),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    ),
                  ),
                ],
              ),

              if (_progressText != null) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: VimsColors.teal),
                    ),
                    const SizedBox(width: 10),
                    Text(
                      _progressText!,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
              ],

              if (_error != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: VimsColors.rose.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: VimsColors.rose.withValues(alpha: 0.35)),
                  ),
                  child: Text(
                    _error!,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFFF43F5E),
                    ),
                  ),
                ),
              ],

              if (_activeCards.isNotEmpty) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton(
                        onPressed: _exportExcel,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.teal,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                        ),
                        child: const Text('Export Excel', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () => _savePhone(_activeCards, 'vims-all-contacts.vcf'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: VimsColors.gold,
                          foregroundColor: VimsColors.midnight,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13)),
                        ),
                        child: const Text('Save All Contacts', style: TextStyle(fontWeight: FontWeight.w800)),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                ..._activeCards.asMap().entries.map((entry) => _cardEditor(entry.key, entry.value, isDark)),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _cardEditor(int idx, ScannedCardDraft c, bool isDark) {
    Widget? preview;
    if (c.previewBase64 != null && c.previewBase64!.contains(',')) {
      try {
        final bytes = base64Decode(c.previewBase64!.split(',').last);
        preview = ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: Image.memory(bytes, height: 120, width: double.infinity, fit: BoxFit.contain),
        );
      } catch (_) {}
    }

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(18),
        color: isDark ? Colors.white.withValues(alpha: 0.04) : VimsColors.cream,
        border: Border.all(
          color: isDark ? VimsColors.gold.withValues(alpha: 0.22) : VimsColors.sandBorder,
        ),
      ),
      child: Column(
        children: [
          if (preview != null) ...[preview, const SizedBox(height: 10)],
          Row(
            children: [
              Expanded(
                child: TextFormField(
                  initialValue: c.name,
                  decoration: const InputDecoration(labelText: 'Name'),
                  onChanged: (v) {
                    c.name = v;
                    VimsApiService.updateContactInDb(c).catchError((_) {});
                  },
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextFormField(
                  initialValue: c.company,
                  decoration: const InputDecoration(labelText: 'Company Name'),
                  onChanged: (v) {
                    c.company = v;
                    VimsApiService.updateContactInDb(c).catchError((_) {});
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          TextFormField(
            initialValue: c.phone,
            decoration: const InputDecoration(labelText: 'Contact'),
            onChanged: (v) {
              c.phone = v;
              VimsApiService.updateContactInDb(c).catchError((_) {});
            },
          ),
          const SizedBox(height: 8),
          TextFormField(
            initialValue: c.email,
            decoration: const InputDecoration(labelText: 'Email'),
            onChanged: (v) {
              c.email = v;
              VimsApiService.updateContactInDb(c).catchError((_) {});
            },
          ),
          const SizedBox(height: 8),
          TextFormField(
            initialValue: c.address,
            decoration: const InputDecoration(labelText: 'Address'),
            onChanged: (v) {
              c.address = v;
              VimsApiService.updateContactInDb(c).catchError((_) {});
            },
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () {
                    final removed = _activeCards.removeAt(idx);
                    setState(() {});
                    if (removed.dbId != null) {
                      VimsApiService.deleteContactInDb(removed.dbId!).catchError((_) {});
                    }
                  },
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFF43F5E),
                    side: BorderSide(color: VimsColors.rose.withValues(alpha: 0.4)),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: const Text('Cancel', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ElevatedButton(
                  onPressed: () => _savePhone([c], 'contact.vcf'),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: VimsColors.navy,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: const Text('Save', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _qrTabBtn(int idx, String label) {
    final active = _qrTab == idx;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _qrTab = idx),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            color: active ? VimsColors.navy : Colors.transparent,
            border: Border.all(
              color: active ? VimsColors.navy : VimsColors.gold.withValues(alpha: 0.25),
            ),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w800,
              color: active ? Colors.white : VimsColors.mutedDark,
            ),
          ),
        ),
      ),
    );
  }
}
