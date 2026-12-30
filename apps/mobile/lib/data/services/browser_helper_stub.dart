import 'dart:typed_data';

String detectDefaultApiBase() => 'http://localhost:3002/api/v1';

String detectWebOrigin() => 'http://localhost:3002';

String? detectInitialEventSlug() => null;

void downloadBytesInBrowser(Uint8List bytes, String filename, String mimeType) {}

void postVCardBundleInBrowser(String apiBase, String vcf, String filename) {}

void openExternalUrl(String url) {}

Future<String?> openLiveQrScannerOverlay() async => null;

Future<String?> decodeQrFromImageBytes(Uint8List bytes) async => null;

void connectLiveAlertsSocket(
  String apiBase,
  void Function(String title, String body) onAlert,
) {}
