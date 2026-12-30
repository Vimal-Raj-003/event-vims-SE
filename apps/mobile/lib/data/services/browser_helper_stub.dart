import 'dart:typed_data';

String detectDefaultApiBase() => 'http://127.0.0.1:3003/api/v1';

String detectWebOrigin() => 'http://127.0.0.1:3003';

String? detectInitialEventSlug() => null;

String? detectInitialPortal() => null;

String? detectInitialOpenTarget() => null;

void downloadBytesInBrowser(Uint8List bytes, String filename, String mimeType) {}

Future<bool> shareBusinessCardInBrowser({
  required Uint8List pngBytes,
  required String filename,
  required String title,
  required String text,
  required String url,
}) async =>
    false;

void postVCardBundleInBrowser(String apiBase, String vcf, String filename) {}

void openExternalUrl(String url) {}

Future<String?> openLiveQrScannerOverlay() async => null;

Future<String?> decodeQrFromImageBytes(Uint8List bytes) async => null;

void connectLiveAlertsSocket(
  String apiBase,
  void Function(String title, String body, String type) onAlert,
) {}

void listenServiceWorkerOpenNotifications(void Function() onOpen) {}

Future<String> getMobilePushStatus() async => 'unsupported';

Future<Map<String, dynamic>> enableMobilePush({
  String userId = '',
  String email = '',
  String eventId = '',
  String role = 'attendee',
}) async =>
    {'ok': false, 'status': 'unsupported', 'message': 'Web Push is only supported on web.'};

Future<Map<String, dynamic>> sendTestMobilePush({
  int delaySeconds = 0,
  String email = '',
}) async =>
    {'ok': false, 'message': 'Web Push is only supported on web.'};

void showLocalMobileNotification(String title, String body) {}
