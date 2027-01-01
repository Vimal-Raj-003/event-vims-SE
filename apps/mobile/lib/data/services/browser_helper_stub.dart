import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/services.dart';

const String _envApiBase = String.fromEnvironment(
  'VIMS_API_BASE',
  defaultValue: 'https://se.vimsenterprise.com/api/v1',
);

const String _envWebOrigin = String.fromEnvironment(
  'VIMS_WEB_ORIGIN',
  defaultValue: 'https://se.vimsenterprise.com',
);

String detectDefaultApiBase() => _envApiBase;

String detectWebOrigin() => _envWebOrigin;

void resetBrowserUrlToRoot() {}

String? detectInitialEventSlug() => null;

/// Extracts the event slug from any Event QR URL (https://.../e/<slug>, ?event=<slug>,
/// or vimsevents://e/<slug> / vconnect://e/<slug>).
String? extractEventSlugFromUrl(String rawUrl) {
  final trimmed = rawUrl.trim();
  if (trimmed.isEmpty) return null;
  final uri = Uri.tryParse(trimmed);
  if (uri == null) return null;

  final qSlug = uri.queryParameters['event']?.trim();
  if (qSlug != null && qSlug.isNotEmpty) return qSlug;

  // Custom scheme: vimsevents://e/<slug> -> host == 'e', pathSegments == ['<slug>']
  if ((uri.scheme == 'vimsevents' || uri.scheme == 'vconnect') &&
      uri.host.toLowerCase() == 'e' &&
      uri.pathSegments.isNotEmpty) {
    final s = uri.pathSegments.first.trim();
    return s.isEmpty ? null : s;
  }

  // Standard HTTPS/HTTP App Link: https://<domain>/e/<slug>
  final segs = uri.pathSegments;
  final idx = segs.indexOf('e');
  if (idx != -1 && idx + 1 < segs.length) {
    final s = segs[idx + 1].trim();
    return s.isEmpty ? null : s;
  }
  return null;
}

const MethodChannel _deepLinkChannel = MethodChannel('com.vimsevents/deep_links');

/// Listens for native Android/iOS App Link & Deep Link Event QR launches (both cold start & warm start).
void listenNativeDeepLinks(void Function(String slug) onEventSlug) {
  void handleRaw(dynamic raw) {
    if (raw is! String || raw.trim().isEmpty) return;
    final slug = extractEventSlugFromUrl(raw);
    if (slug != null && slug.isNotEmpty) {
      onEventSlug(slug);
    }
  }

  _deepLinkChannel.setMethodCallHandler((call) async {
    if (call.method == 'onLink') {
      handleRaw(call.arguments);
    }
  });

  _deepLinkChannel.invokeMethod<String>('getInitialLink').then((raw) {
    handleRaw(raw);
  }).catchError((_) {});
}

String? detectInitialPortal() => null;

String? detectInitialOpenTarget() => null;

void downloadBytesInBrowser(Uint8List bytes, String filename, String mimeType) {
  try {
    final safeName = filename.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    final file = File('${Directory.systemTemp.path}/$safeName');
    file.writeAsBytesSync(bytes, flush: true);
  } catch (_) {}
}

Future<({String name, Uint8List bytes})?> pickSpreadsheetFile() async => null;

Future<bool> shareBusinessCardInBrowser({
  required Uint8List pngBytes,
  required String filename,
  required String title,
  required String text,
  required String url,
}) async =>
    false;

void postVCardBundleInBrowser(String apiBase, String vcf, String filename) {
  downloadBytesInBrowser(Uint8List.fromList(utf8.encode(vcf)), filename, 'text/vcard');
}

void openExternalUrl(String url) {}

Future<String?> openLiveQrScannerOverlay() async => null;

Future<String?> decodeQrFromImageBytes(Uint8List bytes) async => null;

WebSocket? _liveWs;
Timer? _wsReconnectTimer;
bool _wsShouldReconnect = false;

void disconnectLiveAlertsSocket() {
  _wsShouldReconnect = false;
  _wsReconnectTimer?.cancel();
  _wsReconnectTimer = null;
  try {
    _liveWs?.close();
  } catch (_) {}
  _liveWs = null;
}

void connectLiveAlertsSocket(
  String apiBase,
  String? token,
  void Function(String title, String body, String type) onAlert,
) {
  disconnectLiveAlertsSocket();
  final cleanToken = (token ?? '').trim();
  if (cleanToken.isEmpty) return;

  final parsed = Uri.tryParse(apiBase);
  if (parsed == null || parsed.host.isEmpty) return;
  final wsUri = Uri(
    scheme: parsed.scheme == 'https' ? 'wss' : 'ws',
    host: parsed.host,
    port: parsed.hasPort ? parsed.port : null,
    path: '/ws',
    queryParameters: {'token': cleanToken},
  );

  _wsShouldReconnect = true;

  Future<void> dial() async {
    if (!_wsShouldReconnect) return;
    try {
      final sock = await WebSocket.connect(wsUri.toString());
      if (!_wsShouldReconnect) {
        await sock.close();
        return;
      }
      _liveWs = sock;
      sock.listen(
        (raw) {
          try {
            final msg = jsonDecode(raw.toString());
            if (msg is Map) {
              final title = (msg['title'] ?? 'VConnect').toString();
              final body = (msg['body'] ?? msg['message'] ?? '').toString();
              final type = (msg['type'] ?? 'general').toString();
              if (title.isNotEmpty || body.isNotEmpty) {
                onAlert(title, body, type);
              }
            }
          } catch (_) {}
        },
        onDone: () {
          _liveWs = null;
          if (_wsShouldReconnect) {
            _wsReconnectTimer?.cancel();
            _wsReconnectTimer = Timer(const Duration(seconds: 6), dial);
          }
        },
        onError: (_) {
          _liveWs = null;
          if (_wsShouldReconnect) {
            _wsReconnectTimer?.cancel();
            _wsReconnectTimer = Timer(const Duration(seconds: 6), dial);
          }
        },
      );
    } catch (_) {
      if (_wsShouldReconnect) {
        _wsReconnectTimer?.cancel();
        _wsReconnectTimer = Timer(const Duration(seconds: 8), dial);
      }
    }
  }

  dial();
}

void listenServiceWorkerOpenNotifications(void Function() onOpen) {}

Future<String> getMobilePushStatus() async => 'foreground_only';

Future<Map<String, dynamic>> enableMobilePush({
  String userId = '',
  String email = '',
  String eventId = '',
  String role = 'attendee',
}) async =>
    {'ok': true, 'status': 'foreground_only', 'message': 'In-app live alerts active.'};

Future<Map<String, dynamic>> sendTestMobilePush({
  int delaySeconds = 0,
  String email = '',
}) async =>
    {'ok': true, 'message': 'In-app live alert ready.'};

void showLocalMobileNotification(String title, String body) {}
