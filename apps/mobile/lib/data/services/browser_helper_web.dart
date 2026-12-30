import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:typed_data';
import 'package:web/web.dart' as web;

String detectDefaultApiBase() {
  final host = web.window.location.hostname;
  if (host.isEmpty || host == 'localhost' || host == '127.0.0.1') {
    return 'http://127.0.0.1:3002/api/v1';
  }
  return 'http://$host:3002/api/v1';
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

void connectLiveAlertsSocket(
  String apiBase,
  void Function(String title, String body) onAlert,
) {
  try {
    final uri = Uri.parse(apiBase);
    final wsProto = uri.scheme == 'https' ? 'wss' : 'ws';
    final wsUrl = '$wsProto://${uri.host}${uri.hasPort ? ':${uri.port}' : ''}/ws';
    final ws = web.WebSocket(wsUrl);
    ws.onmessage = ((web.MessageEvent ev) {
      try {
        final raw = ev.data.dartify()?.toString() ?? '';
        final parsed = jsonDecode(raw);
        if (parsed is Map && parsed['type'] == 'announcement') {
          onAlert(
            (parsed['title'] ?? 'Live Update').toString(),
            (parsed['body'] ?? '').toString(),
          );
        }
      } catch (_) {}
    }).toJS;
  } catch (_) {}
}
