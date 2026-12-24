import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../theme/app_theme.dart';

enum QrScanMode { event, attendeeProfile }

class QrPayloadParser {
  static final RegExp _idPattern = RegExp(r'^[a-zA-Z0-9_-]{6,64}$');

  /// Extracts a QR shortHash from `/e/<slug>-<shortHash>` URLs or raw hash.
  static String? extractQrShortHash(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri != null && uri.pathSegments.isNotEmpty) {
      final idx = uri.pathSegments.indexOf('e');
      if (idx != -1 && idx + 1 < uri.pathSegments.length) {
        final slug = uri.pathSegments[idx + 1];
        final parts = slug.split('-');
        final hash = parts.isNotEmpty ? parts.last.trim() : '';
        if (hash.length >= 6) return hash;
      }
    }
    return null;
  }

  static String? extractEventId(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final shortHash = extractQrShortHash(trimmed);
    if (shortHash != null) return 'qr:$shortHash';
    final uri = Uri.tryParse(trimmed);
    if (uri != null && uri.hasScheme) {
      final param = uri.queryParameters['eventId'];
      if (param != null && _idPattern.hasMatch(param.trim())) {
        return param.trim();
      }
    }
    return _idPattern.hasMatch(trimmed) ? trimmed : null;
  }

  static String? extractAttendeeId(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final uri = Uri.tryParse(trimmed);
    if (uri != null && uri.pathSegments.isNotEmpty) {
      final idx = uri.pathSegments.indexOf('profile');
      if (idx != -1 && idx + 1 < uri.pathSegments.length) {
        final candidate = uri.pathSegments[idx + 1];
        if (_idPattern.hasMatch(candidate)) return candidate;
      }
    }
    return _idPattern.hasMatch(trimmed) ? trimmed : null;
  }
}

Future<String?> showQrScannerSheet(
  BuildContext context, {
  required QrScanMode mode,
}) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => _QrScannerSheetBody(mode: mode),
  );
}

class _QrScannerSheetBody extends StatefulWidget {
  final QrScanMode mode;

  const _QrScannerSheetBody({required this.mode});

  @override
  State<_QrScannerSheetBody> createState() => _QrScannerSheetBodyState();
}

class _QrScannerSheetBodyState extends State<_QrScannerSheetBody> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
  );
  final TextEditingController _manualController = TextEditingController();
  bool _handled = false;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    _manualController.dispose();
    super.dispose();
  }

  void _processRaw(String raw) {
    if (_handled) return;
    final parsed = widget.mode == QrScanMode.event
        ? QrPayloadParser.extractEventId(raw)
        : QrPayloadParser.extractAttendeeId(raw);

    if (parsed == null) {
      setState(() {
        _error = widget.mode == QrScanMode.event
            ? 'Invalid event QR code. Try another code or paste the Event ID.'
            : 'Invalid attendee QR code. Scan a VIMS business card QR.';
      });
      return;
    }

    _handled = true;
    Navigator.of(context).pop(parsed);
  }

  @override
  Widget build(BuildContext context) {
    final isEvent = widget.mode == QrScanMode.event;
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 20,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: Colors.grey.shade400,
              borderRadius: BorderRadius.circular(99),
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: Text(
                  isEvent ? 'Scan Event QR Code' : 'Scan Attendee Card QR',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                ),
              ),
              IconButton(
                onPressed: () => _controller.toggleTorch(),
                icon: const Icon(Icons.flash_on_rounded),
                tooltip: 'Toggle flash',
              ),
              IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close_rounded),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(18),
            child: SizedBox(
              height: 280,
              width: double.infinity,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  MobileScanner(
                    controller: _controller,
                    onDetect: (capture) {
                      for (final barcode in capture.barcodes) {
                        final val = barcode.rawValue;
                        if (val != null && val.isNotEmpty) {
                          _processRaw(val);
                          break;
                        }
                      }
                    },
                    errorBuilder: (context, error, child) {
                      return Container(
                        color: Colors.black87,
                        padding: const EdgeInsets.all(20),
                        alignment: Alignment.center,
                        child: Text(
                          'Camera unavailable (${error.errorCode.name}). Use manual input below.',
                          style: const TextStyle(color: Colors.white70),
                          textAlign: TextAlign.center,
                        ),
                      );
                    },
                  ),
                  Center(
                    child: Container(
                      width: 180,
                      height: 180,
                      decoration: BoxDecoration(
                        border: Border.all(
                          color: VimsColors.attendeeEmerald,
                          width: 2.5,
                        ),
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: 10),
            Text(
              _error!,
              style: const TextStyle(color: VimsColors.danger, fontSize: 12),
              textAlign: TextAlign.center,
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _manualController,
                  decoration: InputDecoration(
                    hintText: isEvent
                        ? 'Or paste Event ID / QR link'
                        : 'Or paste Attendee ID / profile URL',
                    isDense: true,
                  ),
                  onSubmitted: _processRaw,
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: () => _processRaw(_manualController.text),
                child: const Text('Use'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
