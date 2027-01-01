import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:math' as math;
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

void resetBrowserUrlToRoot() {
  try {
    web.window.history.replaceState(null, '', '/');
  } catch (_) {}
}

String? detectInitialEventSlug() {
  final uri = Uri.tryParse(web.window.location.href);
  if (uri == null) return null;
  final qSlug = uri.queryParameters['event'];
  if (qSlug != null && qSlug.trim().isNotEmpty) return qSlug.trim();
  final segs = uri.pathSegments;
  if (segs.length >= 2 && segs[0] == 'e') return segs[1];
  return null;
}

String? extractEventSlugFromUrl(String rawUrl) {
  final uri = Uri.tryParse(rawUrl.trim());
  if (uri == null) return null;
  final qSlug = uri.queryParameters['event']?.trim();
  if (qSlug != null && qSlug.isNotEmpty) return qSlug;
  final segs = uri.pathSegments;
  final idx = segs.indexOf('e');
  if (idx != -1 && idx + 1 < segs.length) {
    final s = segs[idx + 1].trim();
    return s.isEmpty ? null : s;
  }
  return null;
}

void listenNativeDeepLinks(void Function(String slug) onEventSlug) {
  // On Web, initial Event QR URLs are handled via detectInitialEventSlug().
}

String? detectInitialPortal() {
  final uri = Uri.tryParse(web.window.location.href);
  if (uri == null) return null;
  final p = (uri.queryParameters['portal'] ?? '').trim().toLowerCase();
  if (p == 'logins' || uri.path.trim().toLowerCase() == '/logins') return 'logins';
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

Future<({String name, Uint8List bytes})?> pickSpreadsheetFile() async {
  final completer = Completer<({String name, Uint8List bytes})?>();
  final input = web.HTMLInputElement()
    ..type = 'file'
    ..accept = '.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
  input.style.display = 'none';
  web.document.body?.append(input);

  void finish(({String name, Uint8List bytes})? val) {
    input.remove();
    if (!completer.isCompleted) completer.complete(val);
  }

  input.onchange = ((web.Event _) {
    final files = input.files;
    if (files == null || files.length == 0) {
      finish(null);
      return;
    }
    final file = files.item(0);
    if (file == null) {
      finish(null);
      return;
    }
    final reader = web.FileReader();
    reader.onload = ((web.Event _) {
      try {
        final buf = reader.result as JSArrayBuffer?;
        if (buf == null) {
          finish(null);
          return;
        }
        finish((name: file.name, bytes: buf.toDart.asUint8List()));
      } catch (_) {
        finish(null);
      }
    }).toJS;
    reader.onerror = ((web.Event _) => finish(null)).toJS;
    reader.readAsArrayBuffer(file);
  }).toJS;

  input.click();
  return completer.future;
}

/// Triggers the native OS mobile Share Sheet ONCE (WhatsApp, AirDrop, Mail, Messages, etc.).
/// Never opens a second share sheet or fallback popup if the user completes or cancels native share.
Future<bool> shareBusinessCardInBrowser({
  required Uint8List pngBytes,
  required String filename,
  required String title,
  required String text,
  required String url,
}) async {
  final nav = web.window.navigator as JSObject;
  if (!nav.hasProperty('share'.toJS).toDart) return false;

  bool isUserAbort(Object err) {
    final s = err.toString().toLowerCase();
    return s.contains('aborterror') ||
        s.contains('abort') ||
        s.contains('cancel') ||
        s.contains('dismiss');
  }

  // 1. Check if browser supports sharing the PNG file via native OS share sheet
  bool triedFileShare = false;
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
      triedFileShare = true;
      final shareData = <String, Object>{
        'title': title,
        'text': text,
        'files': filesArray,
      }.jsify()!;
      await nav.callMethod<JSPromise<JSAny?>>('share'.toJS, shareData).toDart;
      return true;
    }
  } catch (err) {
    // If user dismissed/cancelled the native share sheet, stop immediately — never pop up twice!
    if (isUserAbort(err) || triedFileShare) return true;
  }

  // 2. Only when file sharing is unsupported, trigger native text + link share ONCE
  try {
    final shareData = <String, Object>{
      'title': title,
      'text': text,
      'url': url,
    }.jsify()!;
    await nav.callMethod<JSPromise<JSAny?>>('share'.toJS, shareData).toDart;
    return true;
  } catch (err) {
    // User cancelled native share -> still return true so custom bottom sheet does NOT pop up!
    if (isUserAbort(err)) return true;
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

String? _decodeCanvasWithJsQr(web.HTMLCanvasElement canvas) {
  try {
    if (!web.window.hasProperty('jsQR'.toJS).toDart) return null;
    final w = canvas.width;
    final h = canvas.height;
    if (w <= 0 || h <= 0) return null;
    final ctx = canvas.getContext('2d') as web.CanvasRenderingContext2D?;
    if (ctx == null) return null;
    final imgData = ctx.getImageData(0, 0, w, h);
    final jsQrFn = web.window.getProperty('jsQR'.toJS) as JSFunction;
    final opts = <String, Object>{'inversionAttempts': 'attemptBoth'}.jsify()!;
    final result = jsQrFn.callAsFunction(
      null,
      imgData.data,
      w.toJS,
      h.toJS,
      opts,
    );
    if (result == null || result.isUndefinedOrNull) return null;
    final obj = result as JSObject;
    final raw = obj.getProperty('data'.toJS)?.dartify()?.toString() ?? '';
    return raw.trim().isEmpty ? null : raw.trim();
  } catch (_) {
    return null;
  }
}

/// Opens a clean native camera QR scanner overlay right over the Flutter canvas
/// Uses pure-JS jsQR (works on iPhone Safari, Android Chrome, Windows Chrome/Edge, Firefox)
/// plus native BarcodeDetector when available.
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

  final videoWrap = web.HTMLDivElement()
    ..style.position = 'relative'
    ..style.width = '100%'
    ..style.borderRadius = '16px'
    ..style.overflow = 'hidden'
    ..style.background = '#000';

  final video = web.HTMLVideoElement()
    ..autoplay = true
    ..muted = true
    ..playsInline = true
    ..style.width = '100%'
    ..style.height = '320px'
    ..style.display = 'block'
    ..style.background = '#000'
    ..style.objectFit = 'cover';
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.setAttribute('autoplay', 'true');
  video.setAttribute('muted', 'true');

  final guide = web.HTMLDivElement()
    ..style.position = 'absolute'
    ..style.top = '50%'
    ..style.left = '50%'
    ..style.width = '210px'
    ..style.height = '210px'
    ..style.transform = 'translate(-50%, -50%)'
    ..style.border = '2.5px solid #2DD4BF'
    ..style.borderRadius = '18px'
    ..style.boxShadow = '0 0 0 9999px rgba(5,9,17,0.38)'
    ..style.pointerEvents = 'none';

  videoWrap.append(video);
  videoWrap.append(guide);

  final status = web.HTMLDivElement()
    ..textContent = 'Starting rear camera… align QR inside the box'
    ..style.color = '#CBD5E1'
    ..style.fontSize = '12px'
    ..style.marginTop = '10px'
    ..style.textAlign = 'center';

  final snapBtn = web.HTMLButtonElement()
    ..textContent = 'Scan Current Frame'
    ..style.width = '100%'
    ..style.marginTop = '10px'
    ..style.padding = '10px 14px'
    ..style.borderRadius = '12px'
    ..style.border = '1px solid rgba(45,212,191,0.45)'
    ..style.background = 'rgba(13,148,136,0.22)'
    ..style.color = '#F5F0E6'
    ..style.fontWeight = '700'
    ..style.fontSize = '12.5px'
    ..style.cursor = 'pointer';

  final canvas = web.HTMLCanvasElement();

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
  card.append(videoWrap);
  card.append(status);
  card.append(snapBtn);
  overlay.append(card);
  web.document.body?.append(overlay);

  try {
    final md = web.window.navigator.mediaDevices;
    final constraintCandidates = <Map<String, Object>>[
      {
        'video': <String, Object>{
          'facingMode': <String, Object>{'ideal': 'environment'},
          'width': <String, Object>{'ideal': 1280},
          'height': <String, Object>{'ideal': 720},
        },
        'audio': false,
      },
      {
        'video': <String, Object>{
          'facingMode': 'environment',
        },
        'audio': false,
      },
      {
        'video': true,
        'audio': false,
      },
    ];

    for (final c in constraintCandidates) {
      try {
        stream = await md.getUserMedia(c.jsify()! as web.MediaStreamConstraints).toDart;
        break;
      } catch (_) {}
    }
    if (stream == null) {
      throw Exception('Camera stream unavailable');
    }

    // Request continuous autofocus on Android cameras when supported
    try {
      final tracks = stream!.getVideoTracks().toDart;
      if (tracks.isNotEmpty) {
        final trackObj = tracks.first as JSObject;
        final focusConstraints = <String, Object>{
          'advanced': [
            <String, Object>{'focusMode': 'continuous'}
          ]
        }.jsify()!;
        trackObj.callMethod<JSAny?>('applyConstraints'.toJS, focusConstraints);
      }
    } catch (_) {}

    video.srcObject = stream;
    await video.play().toDart;
    status.textContent = 'Camera active — hold QR steady inside the green box';

    final hasJsQr = web.window.hasProperty('jsQR'.toJS).toDart;
    final hasDetector = web.window.hasProperty('BarcodeDetector'.toJS).toDart;
    JSObject? detector;
    if (hasDetector) {
      try {
        final ctor = web.window.getProperty('BarcodeDetector'.toJS) as JSFunction;
        detector = ctor.callAsConstructor<JSObject>(
          <String, Object>{'formats': ['qr_code']}.jsify()!,
        );
      } catch (_) {}
    }

    Future<String?> scanSingleFrame({bool highRes = false}) async {
      final vw = video.videoWidth;
      final vh = video.videoHeight;
      if (vw <= 0 || vh <= 0 || video.readyState < 2) return null;

      // 1. Android Chrome hardware ML Kit BarcodeDetector FIRST (ultra-fast <15ms!)
      if (detector != null) {
        try {
          final prom = detector.callMethod<JSPromise<JSArray<JSObject>>>('detect'.toJS, video);
          final list = (await prom.toDart).toDart;
          if (list.isNotEmpty) {
            final raw = list.first.getProperty('rawValue'.toJS)?.dartify()?.toString() ?? '';
            if (raw.trim().isNotEmpty) return raw.trim();
          }
        } catch (_) {}
      }

      // 2. Draw frame & decode with jsQR + BarcodeDetector(canvas)
      final ctx = canvas.getContext('2d') as web.CanvasRenderingContext2D?;
      if (ctx == null) return null;

      // 2a. Full frame (800px live / 1200px manual snap)
      final maxSide = highRes ? 1200.0 : 800.0;
      final scale = math.min(1.0, maxSide / math.max(vw, vh));
      final cw = math.max(1, (vw * scale).round());
      final ch = math.max(1, (vh * scale).round());
      canvas.width = cw;
      canvas.height = ch;
      (ctx as JSObject).callMethodVarArgs<JSAny?>(
        'drawImage'.toJS,
        <JSAny?>[video, 0.toJS, 0.toJS, cw.toJS, ch.toJS],
      );
      if (hasJsQr) {
        final decoded = _decodeCanvasWithJsQr(canvas);
        if (decoded != null && decoded.isNotEmpty) return decoded;
      }
      if (detector != null) {
        try {
          final prom = detector.callMethod<JSPromise<JSArray<JSObject>>>('detect'.toJS, canvas);
          final list = (await prom.toDart).toDart;
          if (list.isNotEmpty) {
            final raw = list.first.getProperty('rawValue'.toJS)?.dartify()?.toString() ?? '';
            if (raw.trim().isNotEmpty) return raw.trim();
          }
        } catch (_) {}
      }

      // 2b. Center 60% zoomed crop (matches viewfinder box — critical for Android wide cameras!)
      if (hasJsQr) {
        final cropSide = (math.min(vw, vh) * 0.68).round();
        final sx = math.max(0, ((vw - cropSide) / 2).round());
        final sy = math.max(0, ((vh - cropSide) / 2).round());
        final targetCrop = highRes ? 800 : 600;
        final outSide = math.min(cropSide, targetCrop);
        if (outSide > 64) {
          canvas.width = outSide;
          canvas.height = outSide;
          (ctx as JSObject).callMethodVarArgs<JSAny?>(
            'drawImage'.toJS,
            <JSAny?>[
              video,
              sx.toJS,
              sy.toJS,
              cropSide.toJS,
              cropSide.toJS,
              0.toJS,
              0.toJS,
              outSide.toJS,
              outSide.toJS,
            ],
          );
          final cropped = _decodeCanvasWithJsQr(canvas);
          if (cropped != null && cropped.isNotEmpty) return cropped;
        }
      }
      return null;
    }

    snapBtn.onclick = ((web.Event _) async {
      status.textContent = 'Analyzing high-res frame…';
      final decoded = await scanSingleFrame(highRes: true);
      if (decoded != null && decoded.isNotEmpty) {
        finish(decoded);
      } else {
        status.textContent = 'No QR found yet — move slightly closer & steady inside box';
      }
    }).toJS;

    if (!hasJsQr && detector == null) {
      status.textContent = 'QR decoder unavailable in this browser — use Enter Event Code.';
    } else {
      bool busyFrame = false;
      scanTimer = Timer.periodic(const Duration(milliseconds: 220), (_) async {
        if (busyFrame || completer.isCompleted) return;
        busyFrame = true;
        try {
          final decoded = await scanSingleFrame(highRes: false);
          if (decoded != null && decoded.isNotEmpty) {
            finish(decoded);
            return;
          }
        } catch (_) {
        } finally {
          busyFrame = false;
        }
      });
    }
  } catch (_) {
    status.textContent =
        'Camera access requires HTTPS & camera permission — close and use Upload QR Photo or Enter Event Code.';
  }

  return completer.future;
}

/// Decodes a QR code from an uploaded image (works on iPhone Safari, Android Chrome, Desktop)
/// Uses HTMLImageElement + multi-scale jsQR decoding (handles 12MP iPhone photos & screenshots)
/// plus BarcodeDetector fallback.
Future<String?> decodeQrFromImageBytes(Uint8List bytes) async {
  String? url;
  try {
    final blob = web.Blob(<JSAny>[bytes.toJS].toJS);
    url = web.URL.createObjectURL(blob);

    // Load image via HTMLImageElement (100% compatible with iOS Safari)
    final img = web.HTMLImageElement();
    final loadCompleter = Completer<bool>();
    img.onload = ((web.Event _) {
      if (!loadCompleter.isCompleted) loadCompleter.complete(true);
    }).toJS;
    img.onerror = ((web.Event _) {
      if (!loadCompleter.isCompleted) loadCompleter.complete(false);
    }).toJS;
    img.src = url;
    final loaded = await loadCompleter.future.timeout(
      const Duration(seconds: 10),
      onTimeout: () => false,
    );

    if (loaded && img.naturalWidth > 0 && img.naturalHeight > 0) {
      final nw = img.naturalWidth;
      final nh = img.naturalHeight;
      final canvas = web.HTMLCanvasElement();
      final ctx = canvas.getContext('2d') as web.CanvasRenderingContext2D?;

      if (ctx != null && web.window.hasProperty('jsQR'.toJS).toDart) {
        // Try multiple scales (1000px handles huge 12MP camera photos, 600px handles noisy photos, original handles tiny screenshots)
        final maxSide = math.max(nw, nh);
        final targets = <int>[
          if (maxSide > 1000) 1000,
          if (maxSide > 600) 600,
          math.min(maxSide, 1600),
        ];
        for (final target in targets) {
          final scale = math.min(1.0, target / maxSide);
          final cw = math.max(1, (nw * scale).round());
          final ch = math.max(1, (nh * scale).round());
          canvas.width = cw;
          canvas.height = ch;
          ctx.fillStyle = '#FFFFFF'.toJS;
          ctx.fillRect(0, 0, cw, ch);
          (ctx as JSObject).callMethodVarArgs<JSAny?>(
            'drawImage'.toJS,
            <JSAny?>[img, 0.toJS, 0.toJS, cw.toJS, ch.toJS],
          );
          final decoded = _decodeCanvasWithJsQr(canvas);
          if (decoded != null && decoded.isNotEmpty) return decoded;
        }
        // Also try a centered 65% crop for photos where QR is in the middle of a poster/screen
        final cropW = math.max(1, (nw * 0.65).round());
        final cropH = math.max(1, (nh * 0.65).round());
        final sx = ((nw - cropW) / 2).round();
        final sy = ((nh - cropH) / 2).round();
        final scale = math.min(1.0, 900.0 / math.max(cropW, cropH));
        final cw = math.max(1, (cropW * scale).round());
        final ch = math.max(1, (cropH * scale).round());
        canvas.width = cw;
        canvas.height = ch;
        ctx.fillStyle = '#FFFFFF'.toJS;
        ctx.fillRect(0, 0, cw, ch);
        (ctx as JSObject).callMethodVarArgs<JSAny?>(
          'drawImage'.toJS,
          <JSAny?>[
            img,
            sx.toJS,
            sy.toJS,
            cropW.toJS,
            cropH.toJS,
            0.toJS,
            0.toJS,
            cw.toJS,
            ch.toJS,
          ],
        );
        final croppedDecoded = _decodeCanvasWithJsQr(canvas);
        if (croppedDecoded != null && croppedDecoded.isNotEmpty) return croppedDecoded;
      }

      // Bonus fallback: native BarcodeDetector if browser provides it
      if (web.window.hasProperty('BarcodeDetector'.toJS).toDart) {
        try {
          final ctor = web.window.getProperty('BarcodeDetector'.toJS) as JSFunction;
          final detector = ctor.callAsConstructor<JSObject>(
            <String, Object>{'formats': ['qr_code']}.jsify()!,
          );
          final prom = detector.callMethod<JSPromise<JSArray<JSObject>>>('detect'.toJS, img);
          final list = (await prom.toDart).toDart;
          if (list.isNotEmpty) {
            final raw = list.first.getProperty('rawValue'.toJS)?.dartify()?.toString() ?? '';
            if (raw.trim().isNotEmpty) return raw.trim();
          }
        } catch (_) {}
      }
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    if (url != null) {
      try {
        web.URL.revokeObjectURL(url);
      } catch (_) {}
    }
  }
}

web.WebSocket? _activeAlertWs;
Timer? _wsReconnectTimer;
bool _wsShouldReconnect = false;

void disconnectLiveAlertsSocket() {
  _wsShouldReconnect = false;
  _wsReconnectTimer?.cancel();
  _wsReconnectTimer = null;
  try {
    _activeAlertWs?.close();
  } catch (_) {}
  _activeAlertWs = null;
}

void connectLiveAlertsSocket(
  String apiBase,
  String? token,
  void Function(String title, String body, String type) onAlert,
) {
  disconnectLiveAlertsSocket();
  final cleanToken = (token ?? '').trim();
  if (cleanToken.isEmpty) {
    // Never attempt unauthenticated WebSocket connections
    return;
  }
  _wsShouldReconnect = true;

  void openSocket() {
    if (!_wsShouldReconnect) return;
    try {
      final uri = Uri.parse(apiBase);
      final wsProto = uri.scheme == 'https' ? 'wss' : 'ws';
      final wsUri = Uri(
        scheme: wsProto,
        host: uri.host,
        port: uri.hasPort ? uri.port : null,
        path: '/ws',
        queryParameters: {'token': cleanToken},
      );
      final ws = web.WebSocket(wsUri.toString());
      _activeAlertWs = ws;

      ws.onmessage = ((web.MessageEvent ev) {
        try {
          final raw = ev.data.dartify()?.toString() ?? '';
          final parsed = jsonDecode(raw);
          if (parsed is Map) {
            final type = (parsed['type'] ?? parsed['event'] ?? '').toString();
            final payload = parsed['payload'] is Map
                ? Map<String, dynamic>.from(parsed['payload'] as Map)
                : Map<String, dynamic>.from(parsed);
            if (type == 'announcement') {
              final t = (payload['title'] ?? parsed['title'] ?? 'Event Update').toString();
              final b = (payload['body'] ?? parsed['body'] ?? '').toString();
              onAlert(t, b, 'announcement');
              showLocalMobileNotification(t, b);
            } else if (type == 'chat_message' || type == 'chat:message') {
              final b = (payload['body'] ?? parsed['body'] ?? 'New message').toString();
              onAlert('New Message', b, 'chat_message');
              showLocalMobileNotification('New Message', b);
            } else if (type == 'connection:request') {
              onAlert('Connection Request', 'Someone sent you a request.', 'connection');
              showLocalMobileNotification('Connection Request', 'Someone sent you a request.');
            } else if (type == 'connection:updated') {
              final st = (payload['status'] ?? '').toString();
              if (st == 'ACCEPTED') {
                onAlert('Connected', 'Your connection request was accepted.', 'connection');
                showLocalMobileNotification('Connected', 'Your connection request was accepted.');
              }
            }
          }
        } catch (_) {}
      }).toJS;

      ws.onclose = ((web.CloseEvent ev) {
        // Do not aggressively loop if rejected with policy/auth error or disconnected
        if (!_wsShouldReconnect || ev.code == 1008 || ev.code == 4001 || ev.code == 4003) {
          return;
        }
        _wsReconnectTimer?.cancel();
        _wsReconnectTimer = Timer(const Duration(seconds: 5), openSocket);
      }).toJS;

      ws.onerror = ((web.Event _) {
        try {
          ws.close();
        } catch (_) {}
      }).toJS;
    } catch (_) {
      if (!_wsShouldReconnect) return;
      _wsReconnectTimer?.cancel();
      _wsReconnectTimer = Timer(const Duration(seconds: 6), openSocket);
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
