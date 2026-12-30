import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:typed_data';
import 'package:web/web.dart' as web;

String detectDefaultApiBase() {
  final origin = web.window.location.origin;
  if (origin.isNotEmpty && origin != 'null') {
    return '$origin/api/v1';
  }
  return 'http://127.0.0.1:3003/api/v1';
}

String detectWebOrigin() => web.window.location.origin;

String? detectInitialEventSlug() {
  final uri = Uri.tryParse(web.window.location.href);
  if (uri == null) return null;
  final qSlug = uri.queryParameters['event'];
  if (qSlug != null && qSlug.trim().isNotEmpty) return qSlug.trim();
  final segs = uri.pathSegments;
  if (segs.length >= 2 && segs[0] == 'e') return segs[1];
  return null;
}

String? detectInitialPortal() {
  final uri = Uri.tryParse(web.window.location.href);
  if (uri == null) return null;
  final p = (uri.queryParameters['portal'] ?? '').trim().toLowerCase();
  if (p == 'organiser' || p == 'organizer') return 'organiser';
  if (p == 'super_admin' || p == 'admin' || p == 'super-admin') return 'super_admin';
  if (p == 'attendee') return 'attendee';
  return null;
}

String? detectInitialOpenTarget() {
  final uri = Uri.tryParse(web.window.location.href);
  if (uri == null) return null;
  final open = (uri.queryParameters['open'] ?? '').trim().toLowerCase();
  return open.isEmpty ? null : open;
}

void openExternalUrl(String url) {
  web.window.open(url, '_blank');
}

void downloadBytesInBrowser(Uint8List bytes, String filename, String mimeType) {
  final blob = web.Blob(
    <JSAny>[bytes.toJS].toJS,
    web.BlobPropertyBag(type: mimeType),
  );
  final url = web.URL.createObjectURL(blob);
  final a = web.HTMLAnchorElement()
    ..href = url
    ..download = filename;
  web.document.body?.append(a);
  a.click();
  a.remove();
  web.URL.revokeObjectURL(url);
}

/// Triggers the native OS mobile Share Sheet (WhatsApp, AirDrop, Mail, Messages, etc.)
/// Includes the rendered PNG Business Card when the browser supports file sharing.
Future<bool> shareBusinessCardInBrowser({
  required Uint8List pngBytes,
  required String filename,
  required String title,
  required String text,
  required String url,
}) async {
  try {
    final nav = web.window.navigator as JSObject;
    if (!nav.hasProperty('share'.toJS).toDart) return false;

    // 1. Try sharing PNG image file + text via native OS share sheet
    try {
      final file = web.File(
        <JSAny>[pngBytes.toJS].toJS,
        filename,
        web.FilePropertyBag(type: 'image/png'),
      );
      final filesArray = <JSAny>[file].toJS;
      final canShare = nav.hasProperty('canShare'.toJS).toDart &&
          (nav.callMethod<JSBoolean>(
            'canShare'.toJS,
            <String, Object>{'files': filesArray}.jsify()!,
          )).toDart;
      if (canShare) {
        final shareData = <String, Object>{
          'title': title,
          'text': text,
          'files': filesArray,
        }.jsify()!;
        await nav.callMethod<JSPromise<JSAny?>>('share'.toJS, shareData).toDart;
        return true;
      }
    } catch (_) {
      // Fall through to text + url share
    }

    // 2. Fallback to native text + link share sheet
    final shareData = <String, Object>{
      'title': title,
      'text': text,
      'url': url,
    }.jsify()!;
    await nav.callMethod<JSPromise<JSAny?>>('share'.toJS, shareData).toDart;
    return true;
  } catch (_) {
    return false;
  }
}

void postVCardBundleInBrowser(String apiBase, String vcf, String filename) {
  final ua = web.window.navigator.userAgent;
  final isIos = RegExp(r'iPad|iPhone|iPod').hasMatch(ua);
  final form = web.HTMLFormElement()
    ..method = 'POST'
    ..action = '$apiBase/vcard-bundle';

  void addField(String name, String value) {
    final inp = web.HTMLInputElement()
      ..type = 'hidden'
      ..name = name
      ..value = value;
    form.append(inp);
  }

  addField('vcf', vcf);
  addField('filename', filename);
  addField('mode', isIos ? 'inline' : 'attachment');

  web.document.body?.append(form);
  form.submit();
  form.remove();
}

/// Opens a clean native camera QR scanner overlay right over the Flutter canvas
Future<String?> openLiveQrScannerOverlay() async {
  final completer = Completer<String?>();
  web.MediaStream? stream;
  Timer? scanTimer;

  final overlay = web.HTMLDivElement()
    ..style.position = 'fixed'
    ..style.inset = '0'
    ..style.zIndex = '99999'
    ..style.background = 'rgba(5,9,17,0.92)'
    ..style.display = 'flex'
    ..style.flexDirection = 'column'
    ..style.alignItems = 'center'
    ..style.justifyContent = 'center'
    ..style.padding = '20px'
    ..style.fontFamily = '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif';

  final card = web.HTMLDivElement()
    ..style.width = '100%'
    ..style.maxWidth = '390px'
    ..style.borderRadius = '24px'
    ..style.padding = '16px'
    ..style.background = '#0E1F3D'
    ..style.border = '1px solid rgba(212,180,131,0.35)';

  final header = web.HTMLDivElement()
    ..style.display = 'flex'
    ..style.justifyContent = 'space-between'
    ..style.alignItems = 'center'
    ..style.marginBottom = '12px';

  final title = web.HTMLSpanElement()
    ..textContent = 'Scan Event QR Code'
    ..style.color = '#F5F0E6'
    ..style.fontWeight = '800'
    ..style.fontSize = '15px';

  final closeBtn = web.HTMLButtonElement()
    ..textContent = 'Close'
    ..style.background = 'rgba(255,255,255,0.12)'
    ..style.color = '#F5F0E6'
    ..style.border = 'none'
    ..style.borderRadius = '10px'
    ..style.padding = '6px 12px'
    ..style.fontWeight = '700'
    ..style.cursor = 'pointer';

  final video = web.HTMLVideoElement()
    ..autoplay = true
    ..muted = true
    ..playsInline = true
    ..style.width = '100%'
    ..style.maxHeight = '300px'
    ..style.borderRadius = '16px'
    ..style.background = '#000'
    ..style.objectFit = 'cover';

  final status = web.HTMLDivElement()
    ..textContent = 'Point your camera at a VIMS Event QR code…'
    ..style.color = '#CBD5E1'
    ..style.fontSize = '12px'
    ..style.marginTop = '10px'
    ..style.textAlign = 'center';

  void finish(String? result) {
    scanTimer?.cancel();
    if (stream != null) {
      final tracks = stream!.getTracks().toDart;
      for (final t in tracks) {
        t.stop();
      }
    }
    overlay.remove();
    if (!completer.isCompleted) completer.complete(result);
  }

  closeBtn.onclick = ((web.Event _) => finish(null)).toJS;
  header.append(title);
  header.append(closeBtn);
  card.append(header);
  card.append(video);
  card.append(status);
  overlay.append(card);
  web.document.body?.append(overlay);

  try {
    final md = web.window.navigator.mediaDevices;
    final constraints = <String, Object>{
      'video': <String, Object>{'facingMode': 'environment'},
    }.jsify()! as web.MediaStreamConstraints;
    stream = await md.getUserMedia(constraints).toDart;
    video.srcObject = stream;
    await video.play().toDart;

    final hasDetector = web.window.hasProperty('BarcodeDetector'.toJS).toDart;
    if (!hasDetector) {
      status.textContent =
          'Camera is open — auto QR detection is not supported in this browser; use Upload QR Photo or Enter Event Code.';
    } else {
      final ctor = web.window.getProperty('BarcodeDetector'.toJS) as JSFunction;
      final detector = ctor.callAsConstructor<JSObject>(
        <String, Object>{'formats': ['qr_code']}.jsify()!,
      );
      scanTimer = Timer.periodic(const Duration(milliseconds: 350), (_) async {
        try {
          final prom = detector.callMethod<JSPromise<JSArray<JSObject>>>('detect'.toJS, video);
          final list = (await prom.toDart).toDart;
          if (list.isNotEmpty) {
            final raw = list.first.getProperty('rawValue'.toJS)?.dartify()?.toString() ?? '';
            if (raw.trim().isNotEmpty) finish(raw.trim());
          }
        } catch (_) {}
      });
    }
  } catch (_) {
    status.textContent =
        'Camera access requires HTTPS or permission — close and use Upload QR Photo or Enter Event Code.';
  }

  return completer.future;
}

/// Decodes a QR code from an uploaded image using browser BarcodeDetector
Future<String?> decodeQrFromImageBytes(Uint8List bytes) async {
  try {
    final hasDetector = web.window.hasProperty('BarcodeDetector'.toJS).toDart;
    if (!hasDetector) return null;
    final blob = web.Blob(<JSAny>[bytes.toJS].toJS);
    final bmp = await web.window.createImageBitmap(blob).toDart;
    final ctor = web.window.getProperty('BarcodeDetector'.toJS) as JSFunction;
    final detector = ctor.callAsConstructor<JSObject>(
      <String, Object>{'formats': ['qr_code']}.jsify()!,
    );
    final prom = detector.callMethod<JSPromise<JSArray<JSObject>>>('detect'.toJS, bmp);
    final list = (await prom.toDart).toDart;
    if (list.isEmpty) return null;
    final raw = list.first.getProperty('rawValue'.toJS)?.dartify()?.toString() ?? '';
    return raw.trim().isEmpty ? null : raw.trim();
  } catch (_) {
    return null;
  }
}

web.WebSocket? _activeAlertWs;
Timer? _wsReconnectTimer;

void connectLiveAlertsSocket(
  String apiBase,
  void Function(String title, String body, String type) onAlert,
) {
  _wsReconnectTimer?.cancel();
  try {
    _activeAlertWs?.close();
  } catch (_) {}

  void openSocket() {
    try {
      final uri = Uri.parse(apiBase);
      final wsProto = uri.scheme == 'https' ? 'wss' : 'ws';
      final wsUrl = '$wsProto://${uri.host}${uri.hasPort ? ':${uri.port}' : ''}/ws';
      final ws = web.WebSocket(wsUrl);
      _activeAlertWs = ws;

      ws.onmessage = ((web.MessageEvent ev) {
        try {
          final raw = ev.data.dartify()?.toString() ?? '';
          final parsed = jsonDecode(raw);
          if (parsed is Map) {
            final type = (parsed['type'] ?? '').toString();
            if (type == 'announcement') {
              final t = (parsed['title'] ?? 'Live Event Update').toString();
              final b = (parsed['body'] ?? '').toString();
              onAlert(t, b, 'announcement');
              if (web.document.visibilityState == 'hidden') {
                showLocalMobileNotification(t, b);
              }
            } else if (type == 'chat_message') {
              final b = (parsed['body'] ?? 'New message').toString();
              onAlert('New Message', b, 'chat_message');
              if (web.document.visibilityState == 'hidden') {
                showLocalMobileNotification('New Message · VIMS Events', b);
              }
            }
          }
        } catch (_) {}
      }).toJS;

      ws.onclose = ((web.CloseEvent _) {
        _wsReconnectTimer?.cancel();
        _wsReconnectTimer = Timer(const Duration(seconds: 4), openSocket);
      }).toJS;

      ws.onerror = ((web.Event _) {
        try {
          ws.close();
        } catch (_) {}
      }).toJS;
    } catch (_) {
      _wsReconnectTimer?.cancel();
      _wsReconnectTimer = Timer(const Duration(seconds: 5), openSocket);
    }
  }

  openSocket();
}

void listenServiceWorkerOpenNotifications(void Function() onOpen) {
  try {
    final sw = web.window.navigator.serviceWorker;
    sw.addEventListener(
      'message',
      ((web.MessageEvent ev) {
        try {
          final data = ev.data.dartify();
          if (data is Map && data['type'] == 'vims_open_notifications') {
            onOpen();
          }
        } catch (_) {}
      }).toJS,
    );
  } catch (_) {}
}

JSObject? _vimsPushObj() {
  if (!web.window.hasProperty('VimsPush'.toJS).toDart) return null;
  final prop = web.window.getProperty('VimsPush'.toJS);
  return prop as JSObject?;
}

Future<String> getMobilePushStatus() async {
  try {
    final obj = _vimsPushObj();
    if (obj == null) return 'unsupported';
    final prom = obj.callMethod<JSPromise<JSString>>('getStatus'.toJS);
    return (await prom.toDart).toDart;
  } catch (_) {
    return 'unsupported';
  }
}

Future<Map<String, dynamic>> enableMobilePush({
  String userId = '',
  String email = '',
  String eventId = '',
  String role = 'attendee',
}) async {
  try {
    final obj = _vimsPushObj();
    if (obj == null) {
      return {'ok': false, 'status': 'unsupported', 'message': 'Push helper not loaded.'};
    }
    final meta = jsonEncode({
      'userId': userId,
      'email': email,
      'eventId': eventId,
      'role': role,
    });
    final prom = obj.callMethod<JSPromise<JSString>>('enable'.toJS, meta.toJS);
    final raw = (await prom.toDart).toDart;
    return Map<String, dynamic>.from(jsonDecode(raw) as Map);
  } catch (e) {
    return {'ok': false, 'status': 'error', 'message': e.toString()};
  }
}

Future<Map<String, dynamic>> sendTestMobilePush({
  int delaySeconds = 0,
  String email = '',
}) async {
  try {
    final obj = _vimsPushObj();
    if (obj == null) {
      return {'ok': false, 'message': 'Push helper not loaded.'};
    }
    final prom = obj.callMethod<JSPromise<JSString>>(
      'sendTest'.toJS,
      delaySeconds.toJS,
      email.toJS,
    );
    final raw = (await prom.toDart).toDart;
    return Map<String, dynamic>.from(jsonDecode(raw) as Map);
  } catch (e) {
    return {'ok': false, 'message': e.toString()};
  }
}

void showLocalMobileNotification(String title, String body) {
  try {
    final obj = _vimsPushObj();
    if (obj == null) return;
    obj.callMethod<JSAny?>('showLocal'.toJS, title.toJS, body.toJS);
  } catch (_) {}
}
