import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../../core/vims_theme.dart';

/// Native Android / iOS hardware ML Kit Live QR Scanner page.
/// Opens the real device rear camera with autofocus, flashlight toggle, and viewfinder box.
class NativeQrScannerPage extends StatefulWidget {
  const NativeQrScannerPage({super.key});

  @override
  State<NativeQrScannerPage> createState() => _NativeQrScannerPageState();
}

class _NativeQrScannerPageState extends State<NativeQrScannerPage> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.normal,
    facing: CameraFacing.back,
    formats: const [BarcodeFormat.qrCode],
  );
  bool _handled = false;
  bool _torchOn = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onDetect(BarcodeCapture capture) {
    if (_handled) return;
    for (final barcode in capture.barcodes) {
      final raw = (barcode.rawValue ?? '').trim();
      if (raw.isNotEmpty) {
        _handled = true;
        Navigator.of(context).pop(raw);
        return;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: VimsColors.midnight,
        foregroundColor: Colors.white,
        title: const Text(
          'Scan Event QR',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        actions: [
          IconButton(
            tooltip: 'Toggle Flash',
            icon: Icon(_torchOn ? Icons.flash_on_rounded : Icons.flash_off_rounded),
            onPressed: () async {
              await _controller.toggleTorch();
              if (mounted) setState(() => _torchOn = !_torchOn);
            },
          ),
        ],
      ),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(
            controller: _controller,
            onDetect: _onDetect,
            errorBuilder: (context, error, _) => Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.videocam_off_rounded, color: VimsColors.gold, size: 42),
                    const SizedBox(height: 12),
                    Text(
                      'Camera error: ${error.errorCode.name}\nPlease allow Camera permission in Android Settings.',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white, fontSize: 13),
                    ),
                  ],
                ),
              ),
            ),
          ),
          // Clean centered QR viewfinder box
          Center(
            child: Container(
              width: 240,
              height: 240,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(22),
                border: Border.all(color: VimsColors.tealLight, width: 3),
              ),
            ),
          ),
          const Positioned(
            left: 20,
            right: 20,
            bottom: 36,
            child: Text(
              'Point your camera at a VIMS Event QR code',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: Colors.white,
                fontSize: 13,
                fontWeight: FontWeight.w700,
                shadows: [Shadow(color: Colors.black87, blurRadius: 8)],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Decodes a QR code from a local image path natively on Android / iOS using ML Kit.
Future<String?> decodeQrFromNativeFilePath(String path) async {
  final ctrl = MobileScannerController(formats: const [BarcodeFormat.qrCode]);
  try {
    final capture = await ctrl.analyzeImage(path);
    if (capture == null) return null;
    for (final b in capture.barcodes) {
      final raw = (b.rawValue ?? '').trim();
      if (raw.isNotEmpty) return raw;
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    await ctrl.dispose();
  }
}
