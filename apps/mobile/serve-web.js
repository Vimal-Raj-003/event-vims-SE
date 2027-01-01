const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const GZIP_CACHE = new Map();
const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm', '.ttf', '.otf']);

// Strict body limits (H-03)
const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB for JSON / push / small API mutations
const MAX_EXCEL_BODY_BYTES = 5 * 1024 * 1024; // 5 MB base64 JSON payload for Excel/CSV upload
const MAX_EXCEL_DECODED_BYTES = 3.5 * 1024 * 1024; // 3.5 MB decoded spreadsheet
const MAX_EXCEL_ROWS = 5000;
const MAX_PROXY_BODY_BYTES = 10 * 1024 * 1024; // 10 MB (matches Rust DefaultBodyLimit)

function sendCompressed(req, res, statusCode, headers, buf, cacheKey) {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (acceptEnc.includes('gzip') && buf.length > 1024) {
    let gz = cacheKey ? GZIP_CACHE.get(cacheKey) : null;
    if (!gz) {
      gz = zlib.gzipSync(buf, { level: 6 });
      if (cacheKey) {
        if (GZIP_CACHE.size > 40) GZIP_CACHE.clear();
        GZIP_CACHE.set(cacheKey, gz);
      }
    }
    res.writeHead(statusCode, Object.assign({}, headers, {
      'Content-Encoding': 'gzip',
      'Vary': headers.Vary ? `${headers.Vary}, Accept-Encoding` : 'Accept-Encoding',
      'Content-Length': gz.length,
    }));
    return res.end(gz);
  }
  res.writeHead(statusCode, Object.assign({}, headers, {
    'Content-Length': buf.length,
  }));
  return res.end(buf);
}

let webpush = null;
try {
  webpush = require('web-push');
} catch {
  console.warn('[Push] web-push not installed; run `npm install web-push` in apps/mobile');
}

let ExcelJS = null;
try {
  ExcelJS = require(path.join(__dirname, '..', '..', 'node_modules', 'exceljs'));
} catch {
  try {
    ExcelJS = require('exceljs');
  } catch {
    console.warn('[ExcelImport] exceljs not found; CSV import still works');
  }
}

// ── Environment-based CORS Policy (mirrors rust-vims/crates/vims-api/src/config.rs & security.rs) ──
function parseDotenvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const clean = line.startsWith('export ') ? line.slice(7).trim() : line;
      const eq = clean.indexOf('=');
      if (eq <= 0) continue;
      const key = clean.slice(0, eq).trim();
      if (!/^[A-Za-z0-9_]+$/.test(key)) continue;
      let val = clean.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
          (val.startsWith("'") && val.endsWith("'") && val.length >= 2)) {
        val = val.slice(1, -1);
      } else {
        const commentIdx = val.indexOf(' #');
        if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
      }
      out[key] = val;
    }
  } catch {}
  return out;
}

function buildCorsConfig(envOverride) {
  const env = Object.assign({}, process.env);
  if (!envOverride) {
    for (const candidate of [
      path.join(__dirname, '..', '..', 'rust-vims', '.env'),
      path.join(__dirname, '..', 'api', '.env'),
      path.join(__dirname, '..', '..', '.env'),
    ]) {
      const parsed = parseDotenvFile(candidate);
      for (const [k, v] of Object.entries(parsed)) {
        if (v && (!env[k] || !String(env[k]).trim())) env[k] = v;
      }
    }
  } else {
    Object.assign(env, envOverride);
  }

  const appEnv = String(env.APP_ENV || env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = appEnv === 'production';
  const frontendUrl = String(env.FRONTEND_URL || env.APP_URL || 'http://localhost:3003')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();

  const rawAllowed = String(env.ALLOWED_ORIGINS || env.CORS_ORIGIN || '').trim();
  const exactOrigins = new Set();
  if (rawAllowed) {
    for (const item of rawAllowed.split(',')) {
      const norm = item.trim().replace(/\/+$/, '').toLowerCase();
      if (norm && norm !== '*') exactOrigins.add(norm);
    }
  }
  if (frontendUrl && frontendUrl !== '*') {
    exactOrigins.add(frontendUrl);
  }
  const frontendIsHttps = frontendUrl.startsWith('https://');
  return { isProduction, exactOrigins, frontendIsHttps };
}

function isOriginAllowed(origin, corsCfg) {
  if (!origin || typeof origin !== 'string') return false;
  const norm = origin.trim().replace(/\/+$/, '').toLowerCase();
  if (!norm || norm === 'null') return false;
  if (corsCfg.exactOrigins.has(norm)) return true;
  if (!corsCfg.isProduction) {
    if (
      norm.startsWith('http://localhost:') ||
      norm.startsWith('http://127.0.0.1:') ||
      norm.startsWith('http://192.168.') ||
      norm.startsWith('http://10.') ||
      norm.endsWith('.free.pinggy.net') ||
      norm.endsWith('.run.pinggy-free.link') ||
      norm.endsWith('.trycloudflare.com')
    ) {
      return true;
    }
  }
  return false;
}

function buildCorsHeaders(req, methods, corsCfg) {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin, corsCfg)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Origin',
      'Access-Control-Allow-Methods': methods,
      'Vary': 'Origin',
    };
  }
  return { 'Vary': 'Origin' };
}

// ── M-01: HTTP Security Headers (aligned with Rust :3002, zero duplicates/conflicts) ──
const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
// Flutter Web (CanvasKit/WASM + gstatic fonts + inline preloader/SW cleanup + Web Push SW + WS)
const FLUTTER_WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com https://www.gstatic.com",
  "connect-src 'self' ws: wss: https://www.gstatic.com https://fonts.gstatic.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// ── L-01 & L-02: Strict Static Path Resolution (blocks ../, encoded traversal, sibling-prefix, dotfiles, .apk) ──
function resolveSafeStaticPath(rootDir, rawUrlPath) {
  if (typeof rawUrlPath !== 'string') return { ok: false, reason: 'invalid' };
  if (rawUrlPath.includes('\0') || rawUrlPath.includes('\\')) {
    return { ok: false, reason: 'traversal' };
  }
  // Reject double-encoded traversal markers like %2e%2e or %2f or %5c
  if (/%2e|%2f|%5c/i.test(rawUrlPath)) {
    return { ok: false, reason: 'encoded_traversal' };
  }

  const normalized = rawUrlPath === '/' ? '/index.html' : rawUrlPath;
  const segments = normalized.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.startsWith('.') || seg.includes(':')) {
      return { ok: false, reason: 'forbidden_segment' };
    }
  }

  const resolvedRoot = path.resolve(rootDir);
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  const candidate = path.resolve(resolvedRoot, ...segments);

  if (candidate !== resolvedRoot && !candidate.startsWith(rootPrefix)) {
    return { ok: false, reason: 'outside_root' };
  }

  // L-02: Never publicly expose APK binaries from static web root
  if (path.extname(candidate).toLowerCase() === '.apk') {
    return { ok: false, reason: 'blocked_apk' };
  }

  return { ok: true, filePath: candidate };
}

function isHttpsRequest(req, corsCfg) {
  const xfp = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (xfp === 'https') return true;
  if (req.socket && req.socket.encrypted) return true;
  return Boolean(corsCfg && corsCfg.frontendIsHttps);
}

function buildSecurityHeaders(req, corsCfg, kind = 'web') {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': kind === 'api' ? API_CSP : FLUTTER_WEB_CSP,
  };
  if (corsCfg && corsCfg.isProduction && isHttpsRequest(req, corsCfg)) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

// Merges security headers into proxied Rust responses ONLY when absent (prevents duplicate/conflicting headers)
function mergeMissingSecurityHeaders(req, upstreamHeaders, corsCfg, kind = 'api') {
  const out = Object.assign({}, upstreamHeaders);
  const existingLower = new Set(Object.keys(out).map((k) => k.toLowerCase()));
  const sec = buildSecurityHeaders(req, corsCfg, kind);
  for (const [k, v] of Object.entries(sec)) {
    if (!existingLower.has(k.toLowerCase())) {
      out[k] = v;
    }
  }
  return out;
}

// ── Bounded Request Body Reader (H-03) ──
class BodyTooLargeError extends Error {
  constructor(limitBytes) {
    super(`Request body exceeds maximum allowed size (${limitBytes} bytes)`);
    this.name = 'BodyTooLargeError';
    this.statusCode = 413;
  }
}

function readBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      req.resume();
      return reject(new BodyTooLargeError(maxBytes));
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.resume();
      reject(err);
    };

    const onData = (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        return fail(new BodyTooLargeError(maxBytes));
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    };

    const onError = (err) => fail(err);

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

// ── Subscription Identity & Targeting Helpers (H-02) ──
function subHasValidIdentity(entry) {
  return Boolean(
    entry &&
    typeof entry.userId === 'string' &&
    entry.userId.trim().length > 0 &&
    entry.subscription &&
    typeof entry.subscription.endpoint === 'string' &&
    entry.subscription.endpoint.startsWith('https://'),
  );
}

function subIdentitySet(entry) {
  const set = new Set();
  if (!entry) return set;
  if (typeof entry.userId === 'string' && entry.userId.trim()) set.add(entry.userId.trim());
  if (Array.isArray(entry.identityIds)) {
    for (const id of entry.identityIds) {
      if (typeof id === 'string' && id.trim()) set.add(id.trim());
    }
  }
  return set;
}

function subMatchesTargetId(entry, targetId) {
  const cleanTarget = String(targetId || '').trim();
  if (!cleanTarget || !subHasValidIdentity(entry)) return false;
  return subIdentitySet(entry).has(cleanTarget);
}

function subBelongsToAuth(entry, authUser) {
  if (!subHasValidIdentity(entry) || !authUser || !authUser.userId) return false;
  const subIds = subIdentitySet(entry);
  if (subIds.has(authUser.userId)) return true;
  if (Array.isArray(authUser.identityIds)) {
    for (const id of authUser.identityIds) {
      if (subIds.has(id)) return true;
    }
  }
  return false;
}

function isValidPushSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  if (typeof sub.endpoint !== 'string') return false;
  const ep = sub.endpoint.trim();
  if (!ep.startsWith('https://') || ep.length > 2048) return false;
  try {
    const parsed = new URL(ep);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return false;
  } catch {
    return false;
  }
  if (!sub.keys || typeof sub.keys !== 'object') return false;
  if (typeof sub.keys.p256dh !== 'string' || sub.keys.p256dh.trim().length < 8) return false;
  if (typeof sub.keys.auth !== 'string' || sub.keys.auth.trim().length < 8) return false;
  return true;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const SW_KILLER = `
self.addEventListener('install', function() { self.skipWaiting(); });
self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys()
      .then(function(keys) { return Promise.all(keys.map(function(k) { return caches.delete(k); })); })
      .then(function() { return self.registration.unregister(); })
      .then(function() { return self.clients.matchAll(); })
      .then(function(clients) { clients.forEach(function(c) { c.navigate(c.url); }); })
  );
});
`;

const PUSH_SW_JS = `
self.addEventListener('install', function() {
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function(event) {
  var data = { title: 'VConnect', body: 'New live event update', url: '/?open=notifications', tag: 'vims-alert' };
  try {
    if (event.data) {
      var parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = Object.assign(data, parsed);
      }
    }
  } catch (e) {
    try {
      if (event.data) data.body = event.data.text();
    } catch (_) {}
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/assets/assets/logo.png',
      badge: '/assets/assets/logo.png',
      vibrate: [180, 90, 180],
      tag: data.tag || 'vims-live',
      renotify: true,
      requireInteraction: false,
      data: { url: data.url || '/?open=notifications', type: data.type || 'general' }
    })
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  var targetUrl = (event.notification.data && event.notification.data.url) || '/?open=notifications';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ('focus' in client) {
          client.postMessage({ type: 'vims_open_notifications' });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
`;

// Browser-side Push Manager helper (attaches verified Bearer JWT automatically)
const PUSH_CLIENT_JS = `
(function() {
  function getAuthToken() {
    try {
      var raw = localStorage.getItem('flutter.vims_flutter_session');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (typeof parsed === 'string') parsed = JSON.parse(parsed);
        if (parsed && parsed.token) return String(parsed.token);
      }
    } catch (_) {}
    try {
      var rustTok = localStorage.getItem('vims_rust_token');
      if (rustTok) return String(rustTok);
    } catch (_) {}
    return '';
  }

  function authHeaders() {
    var h = { 'Content-Type': 'application/json' };
    var tok = getAuthToken();
    if (tok) h['Authorization'] = 'Bearer ' + tok;
    return h;
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var rawData = window.atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function isIosDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') && !window.MSStream;
  }

  function isStandaloneMode() {
    return Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
  }

  async function getPushStatus() {
    if (!('Notification' in window)) return 'unsupported';
    if (isIosDevice() && !isStandaloneMode() && !('PushManager' in window)) {
      return 'ios_needs_pwa';
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return Notification.permission === 'granted' ? 'foreground_only' : 'unsupported';
    }
    if (Notification.permission === 'denied') return 'denied';
    try {
      var reg = await navigator.serviceWorker.getRegistration('/vims-push-sw.js');
      if (!reg) {
        var regs = await navigator.serviceWorker.getRegistrations();
        reg = regs.find(function(r) { return r.active && r.active.scriptURL.indexOf('vims-push-sw.js') !== -1; });
      }
      if (reg && Notification.permission === 'granted') {
        var sub = await reg.pushManager.getSubscription();
        if (sub) return 'subscribed';
      }
    } catch (_) {}
    return Notification.permission === 'granted' ? 'granted_unsubscribed' : 'prompt';
  }

  async function enablePush(metaJson) {
    var meta = {};
    try { meta = JSON.parse(metaJson || '{}'); } catch (_) {}

    if (!('Notification' in window)) {
      return JSON.stringify({ ok: false, status: 'unsupported', message: 'Notifications are not supported in this browser.' });
    }
    if (isIosDevice() && !isStandaloneMode() && !('PushManager' in window)) {
      return JSON.stringify({
        ok: false,
        status: 'ios_needs_pwa',
        message: 'On iPhone, tap Share → Add to Home Screen, open VConnect from Home Screen, then tap Enable Live Alerts.'
      });
    }

    var perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      return JSON.stringify({ ok: false, status: perm, message: 'Notification permission was not granted.' });
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return JSON.stringify({ ok: true, status: 'foreground_only', message: 'In-app alerts enabled.' });
    }

    try {
      var reg = await navigator.serviceWorker.register('/vims-push-sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      var keyRes = await fetch('/api/v1/push/vapid-public-key');
      var keyData = await keyRes.json();
      if (!keyData || !keyData.publicKey) {
        return JSON.stringify({ ok: true, status: 'local_live', message: 'Notifications enabled.' });
      }

      var sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
        });
      }

      var subRes = await fetch('/api/v1/push/subscribe', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          subscription: sub.toJSON(),
          eventId: meta.eventId || '',
          userAgent: navigator.userAgent || ''
        })
      });
      if (!subRes.ok) {
        return JSON.stringify({ ok: true, status: 'local_live', message: 'In-app notifications enabled.' });
      }

      return JSON.stringify({ ok: true, status: 'subscribed', message: 'Notifications enabled.' });
    } catch (_) {
      return JSON.stringify({ ok: true, status: 'local_live', message: 'Notifications enabled.' });
    }
  }

  async function sendTestPush(delaySeconds, email) {
    try {
      var res = await fetch('/api/v1/push/test', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          delaySeconds: Number(delaySeconds || 0),
          email: email || '',
          title: 'VConnect · Live Alert',
          body: delaySeconds > 0
            ? 'Background push works! Even outside the app, live alerts reach your phone.'
            : 'Live mobile push is working on your device!'
        })
      });
      var data = await res.json();
      return JSON.stringify(data);
    } catch (err) {
      return JSON.stringify({ ok: false, message: String(err && err.message ? err.message : err) });
    }
  }

  async function showLocalSystemNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      if ('serviceWorker' in navigator) {
        var regs = await navigator.serviceWorker.getRegistrations();
        var reg = regs.find(function(r) { return r.active && r.active.scriptURL.indexOf('vims-push-sw.js') !== -1; });
        if (reg && reg.showNotification) {
          await reg.showNotification(title || 'VConnect', {
            body: body || '',
            icon: '/assets/assets/logo.png',
            badge: '/assets/assets/logo.png',
            vibrate: [160, 80, 160],
            tag: 'vims-live-' + Date.now(),
            data: { url: '/?open=notifications' }
          });
          return;
        }
      }
      new Notification(title || 'VConnect', { body: body || '', icon: '/assets/assets/logo.png' });
    } catch (_) {}
  }

  window.VimsPush = {
    getStatus: getPushStatus,
    enable: enablePush,
    sendTest: sendTestPush,
    showLocal: showLocalSystemNotification
  };
})();
`;

const SW_CLEANUP_HTML = `<script>
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(function(regs) {
    regs.forEach(function(r) {
      var u = (r.active && r.active.scriptURL) || (r.installing && r.installing.scriptURL) || '';
      if (u.indexOf('vims-push-sw.js') === -1) {
        r.unregister();
      }
    });
  });
}
if ('caches' in window) {
  caches.keys().then(function(keys) {
    keys.forEach(function(k) { caches.delete(k); });
  });
}
</script>
<script src="/vims-push-client.js"></script>`;

function matchImportCol(rawHeader) {
  const norm = String(rawHeader || '')
    .toLowerCase()
    .replace(/[^a-z0-9/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;
  if (norm === 'category' || norm === 'role' || norm === 'attendee role' || norm.includes('ticket type')) return 'category';
  if (norm.includes('first name') || norm === 'firstname') return 'firstName';
  if (norm.includes('last name') || norm === 'lastname' || norm.includes('surname')) return 'lastName';
  if (norm === 'name' || norm.includes('full name') || norm.includes('participant name')) return 'fullName';
  if (norm.includes('email') || norm.includes('mail id') || norm === 'mail') return 'email';
  if (norm.includes('phone') || norm.includes('mobile') || norm.includes('contact') || norm.includes('whatsapp')) return 'phone';
  if (norm.includes('designation') || norm.includes('job title') || norm === 'title' || norm === 'position') return 'designation';
  if (norm.includes('company') || norm.includes('organisation') || norm.includes('organization') || norm.includes('firm')) return 'company';
  if (norm.includes('industry') || norm.includes('domain') || norm.includes('sector')) return 'industry';
  if (norm.includes('business type') || norm === 'businesstype') return 'businessType';
  if (norm.includes('city') || norm.includes('location')) return 'city';
  if (norm.includes('linkedin')) return 'linkedinUrl';
  if (norm.includes('website')) return 'websiteUrl';
  return null;
}

function cellToString(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (typeof val === 'object') {
    if (typeof val.text === 'string') return val.text.trim();
    if (Array.isArray(val.richText)) return val.richText.map((r) => r.text || '').join('').trim();
    if (typeof val.hyperlink === 'string') return val.hyperlink.trim();
  }
  return String(val).trim();
}

function parseCsvLines(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
        if (rows.length > MAX_EXCEL_ROWS + 5) break;
      }
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((c) => c.length > 0) && rows.length <= MAX_EXCEL_ROWS + 5) rows.push(row);
  return rows;
}

function createVimsServer(options = {}) {
  const ROOT = options.rootDir || path.join(__dirname, 'build', 'web');
  const API_HOST = options.apiHost || process.env.VIMS_API_HOST || '127.0.0.1';
  const API_PORT = Number(options.apiPort || process.env.VIMS_API_PORT || 3002);
  const PUSH_DIR = options.pushDir || path.join(__dirname, '.push-data');
  const VAPID_FILE = path.join(PUSH_DIR, 'vapid.json');
  const SUBS_FILE = path.join(PUSH_DIR, 'subscriptions.json');
  const corsCfg = buildCorsConfig(options.envOverride);
  const pushSender = options.pushSender || null;

  fs.mkdirSync(PUSH_DIR, { recursive: true });

  // ── Persistent VAPID Keys ──
  let vapidKeys = null;
  if (webpush && !options.disableVapidInit) {
    if (fs.existsSync(VAPID_FILE)) {
      try {
        vapidKeys = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
      } catch {
        vapidKeys = null;
      }
    }
    if (!vapidKeys || !vapidKeys.publicKey || !vapidKeys.privateKey) {
      vapidKeys = webpush.generateVAPIDKeys();
      fs.writeFileSync(VAPID_FILE, JSON.stringify(vapidKeys, null, 2), 'utf8');
    }
    webpush.setVapidDetails('mailto:alerts@vims.events', vapidKeys.publicKey, vapidKeys.privateKey);
    if (!options.silent) console.log('[Push] VAPID ready');
  }

  function loadSubscriptions() {
    if (!fs.existsSync(SUBS_FILE)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
      return Array.isArray(parsed) ? parsed.filter(subHasValidIdentity) : [];
    } catch {
      return [];
    }
  }

  function saveSubscriptions(list) {
    try {
      const clean = Array.isArray(list) ? list.filter(subHasValidIdentity) : [];
      fs.writeFileSync(SUBS_FILE, JSON.stringify(clean, null, 2), 'utf8');
    } catch (e) {
      console.error('[Push] Failed saving subscriptions:', e.message);
    }
  }

  async function dispatchWebPush(payload, filterFn) {
    if (typeof filterFn !== 'function') {
      return { sent: 0, total: 0 };
    }
    if (!pushSender && (!webpush || !vapidKeys)) return { sent: 0, total: 0 };
    const subs = loadSubscriptions();
    const targets = subs.filter((s) => subHasValidIdentity(s) && filterFn(s));
    const expiredEndpoints = new Set();
    let sent = 0;

    const notificationJson = JSON.stringify({
      title: payload.title || 'VConnect',
      body: payload.body || 'You have a new live notification',
      url: payload.url || '/?open=notifications',
      tag: payload.tag || `vims-${Date.now()}`,
      type: payload.type || 'general',
    });

    await Promise.all(
      targets.map(async (entry) => {
        try {
          if (pushSender) {
            await pushSender(entry, JSON.parse(notificationJson));
          } else {
            await webpush.sendNotification(entry.subscription, notificationJson, {
              TTL: 3600,
              urgency: 'high',
            });
          }
          sent++;
        } catch (err) {
          const status = err && err.statusCode;
          if (status === 404 || status === 410) {
            expiredEndpoints.add(entry.subscription.endpoint);
          } else if (!options.silent) {
            console.warn('[Push] Send error:', status || err.message);
          }
        }
      }),
    );

    if (expiredEndpoints.size > 0) {
      saveSubscriptions(subs.filter((s) => !expiredEndpoints.has(s.subscription.endpoint)));
    }
    return { sent, total: targets.length };
  }

  function buildVer() {
    const m = path.join(ROOT, 'main.dart.js');
    return fs.existsSync(m) ? Math.floor(fs.statSync(m).mtimeMs) : Date.now();
  }

  function sendJson(req, res, code, obj, methods = 'GET, POST, PATCH, PUT, DELETE, OPTIONS') {
    const body = JSON.stringify(obj);
    const corsHeaders = buildCorsHeaders(req, methods, corsCfg);
    const secHeaders = buildSecurityHeaders(req, corsCfg, 'api');
    res.writeHead(code, Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    }, secHeaders, corsHeaders));
    res.end(body);
  }

  function handlePreflight(req, res, methods) {
    const origin = req.headers.origin;
    const secHeaders = buildSecurityHeaders(req, corsCfg, 'api');
    if (origin && !isOriginAllowed(origin, corsCfg)) {
      res.writeHead(403, Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'Vary': 'Origin',
      }, secHeaders));
      return res.end(JSON.stringify({ message: 'Origin not allowed' }));
    }
    res.writeHead(204, Object.assign({}, secHeaders, buildCorsHeaders(req, methods, corsCfg)));
    return res.end();
  }

  // ── Upstream Rust API Helper (delegates 100% of JWT & DB auth to Rust vims-api) ──
  function callRustApi(apiPath, method = 'GET', authHeader = '') {
    return new Promise((resolve) => {
      const headers = { Accept: 'application/json' };
      if (authHeader) headers.Authorization = authHeader;

      const upstreamReq = http.request(
        {
          hostname: API_HOST,
          port: API_PORT,
          path: apiPath,
          method,
          headers,
          timeout: 8000,
        },
        (upstreamRes) => {
          const chunks = [];
          let total = 0;
          upstreamRes.on('data', (c) => {
            total += c.length;
            if (total <= 2 * 1024 * 1024) chunks.push(c);
          });
          upstreamRes.on('end', () => {
            let json = null;
            try {
              json = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
            } catch {}
            resolve({ status: upstreamRes.statusCode || 502, json });
          });
        },
      );

      upstreamReq.on('timeout', () => {
        upstreamReq.destroy();
        resolve({ status: 504, json: null });
      });
      upstreamReq.on('error', () => resolve({ status: 502, json: null }));
      upstreamReq.end();
    });
  }

  async function verifyRequestAuth(req) {
    const authHeader = String(req.headers.authorization || '').trim();
    if (!/^Bearer\s+\S+$/i.test(authHeader)) {
      return { ok: false, status: 401, message: 'Authentication required' };
    }

    const meRes = await callRustApi('/api/v1/auth/me', 'GET', authHeader);
    if (meRes.status === 200 && meRes.json && typeof meRes.json === 'object') {
      const d = meRes.json;
      const userId = String(d.userId || d.id || '').trim();
      if (!userId) {
        return { ok: false, status: 401, message: 'Verified account missing identity' };
      }
      const identityIds = Array.from(new Set(
        [d.id, d.userId, d.attendeeId, d.organiserId, d.superAdminId]
          .map((v) => String(v || '').trim())
          .filter(Boolean),
      ));
      const caps = (d.capabilities && typeof d.capabilities === 'object') ? d.capabilities : {};
      const rawRole = String(d.role || '').trim().toLowerCase();
      const isSuperAdmin = Boolean(
        caps.admin ||
        d.superAdminId ||
        rawRole === 'super_admin' ||
        rawRole === 'super-admin' ||
        rawRole === 'admin',
      );
      const canOrganise = Boolean(
        isSuperAdmin ||
        caps.organiser ||
        d.organiserId ||
        rawRole === 'organiser',
      );
      const role = isSuperAdmin ? 'super_admin' : (canOrganise ? 'organiser' : 'attendee');
      return {
        ok: true,
        authHeader,
        user: {
          userId,
          identityIds,
          email: String(d.email || '').trim().toLowerCase(),
          role,
          isSuperAdmin,
          canOrganise,
          organiserId: String(d.organiserId || '').trim(),
          activeEventId: String(d.activeEventId || '').trim(),
        },
      };
    }

    if (meRes.status === 403) {
      return {
        ok: false,
        status: 403,
        message: (meRes.json && meRes.json.message) || 'Account suspended or blocked',
      };
    }

    // Legacy attendee token fallback (attendee created without unified `users` row) — still verified by Rust AuthUser!
    if (meRes.status === 401) {
      const attRes = await callRustApi('/api/v1/attendees/me', 'GET', authHeader);
      if (attRes.status === 200 && attRes.json && typeof attRes.json === 'object') {
        const a = attRes.json;
        const attId = String(a.id || '').trim();
        if (attId) {
          return {
            ok: true,
            authHeader,
            user: {
              userId: attId,
              identityIds: [attId],
              email: String(a.email || '').trim().toLowerCase(),
              role: 'attendee',
              isSuperAdmin: false,
              canOrganise: false,
              organiserId: '',
              activeEventId: String((a.event && a.event.id) || '').trim(),
            },
          };
        }
      }
      if (attRes.status === 403) {
        return {
          ok: false,
          status: 403,
          message: (attRes.json && attRes.json.message) || 'Account suspended or blocked',
        };
      }
      return { ok: false, status: 401, message: 'Invalid or expired authentication token' };
    }

    return { ok: false, status: 502, message: 'Authentication service unavailable' };
  }

  async function handlePushApi(req, res, urlPath) {
    const pushMethods = 'GET, POST, DELETE, OPTIONS';
    if (req.method === 'OPTIONS') {
      return handlePreflight(req, res, pushMethods);
    }

    if (urlPath === '/api/v1/push/vapid-public-key' && req.method === 'GET') {
      return sendJson(req, res, 200, {
        publicKey: vapidKeys ? vapidKeys.publicKey : '',
        enabled: Boolean(vapidKeys),
      }, pushMethods);
    }

    if (urlPath === '/api/v1/push/subscribe' && req.method === 'POST') {
      const auth = await verifyRequestAuth(req);
      if (!auth.ok) {
        return sendJson(req, res, auth.status, { ok: false, message: auth.message }, pushMethods);
      }

      let raw;
      try {
        raw = await readBody(req, MAX_JSON_BODY_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          return sendJson(req, res, 413, { ok: false, message: err.message }, pushMethods);
        }
        return sendJson(req, res, 400, { ok: false, message: 'Failed reading request body' }, pushMethods);
      }

      let body;
      try {
        body = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        return sendJson(req, res, 400, { ok: false, message: 'Malformed JSON body' }, pushMethods);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(req, res, 400, { ok: false, message: 'Invalid JSON payload' }, pushMethods);
      }
      if (!isValidPushSubscription(body.subscription)) {
        return sendJson(req, res, 400, { ok: false, message: 'Invalid push subscription object' }, pushMethods);
      }

      const existingSubs = loadSubscriptions();
      const endpoint = body.subscription.endpoint.trim();
      const incomingP256dh = body.subscription.keys.p256dh.trim();

      // Prevent remote cross-user endpoint eviction if another user owns this endpoint with different device key
      const conflict = existingSubs.find(
        (s) =>
          s.subscription.endpoint === endpoint &&
          !subBelongsToAuth(s, auth.user) &&
          String((s.subscription.keys && s.subscription.keys.p256dh) || '').trim() !== incomingP256dh,
      );
      if (conflict) {
        return sendJson(req, res, 409, { ok: false, message: 'Subscription endpoint belongs to another account' }, pushMethods);
      }

      const subs = existingSubs.filter((s) => s.subscription.endpoint !== endpoint);
      const safeEventId = auth.user.activeEventId ||
        (typeof body.eventId === 'string' ? body.eventId.trim().slice(0, 128) : '');

      // Identity, email, and role are derived EXCLUSIVELY from verified Rust auth claims
      subs.push({
        subscription: {
          endpoint,
          expirationTime: body.subscription.expirationTime ?? null,
          keys: {
            p256dh: incomingP256dh,
            auth: body.subscription.keys.auth.trim(),
          },
        },
        userId: auth.user.userId,
        identityIds: auth.user.identityIds,
        email: auth.user.email,
        eventId: safeEventId,
        role: auth.user.role,
        canOrganise: auth.user.canOrganise,
        isSuperAdmin: auth.user.isSuperAdmin,
        userAgent: typeof body.userAgent === 'string' ? body.userAgent.slice(0, 256) : '',
        updatedAt: new Date().toISOString(),
      });
      saveSubscriptions(subs);

      const myCount = subs.filter((s) => subBelongsToAuth(s, auth.user)).length;
      return sendJson(req, res, 200, { ok: true, subscribedDevices: myCount }, pushMethods);
    }

    if (urlPath === '/api/v1/push/unsubscribe' && req.method === 'POST') {
      const auth = await verifyRequestAuth(req);
      if (!auth.ok) {
        return sendJson(req, res, auth.status, { ok: false, message: auth.message }, pushMethods);
      }

      let raw;
      try {
        raw = await readBody(req, MAX_JSON_BODY_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          return sendJson(req, res, 413, { ok: false, message: err.message }, pushMethods);
        }
        return sendJson(req, res, 400, { ok: false, message: 'Failed reading request body' }, pushMethods);
      }

      let body;
      try {
        body = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        return sendJson(req, res, 400, { ok: false, message: 'Malformed JSON body' }, pushMethods);
      }
      if (!body || typeof body !== 'object' || typeof body.endpoint !== 'string' || !body.endpoint.trim()) {
        return sendJson(req, res, 400, { ok: false, message: 'Subscription endpoint is required' }, pushMethods);
      }

      const targetEndpoint = body.endpoint.trim();
      const existing = loadSubscriptions();
      // Only remove subscription if it belongs to the authenticated user (prevents cross-user unsubscribe hijacking)
      const remaining = existing.filter(
        (s) => !(s.subscription.endpoint === targetEndpoint && subBelongsToAuth(s, auth.user)),
      );
      if (remaining.length !== existing.length) {
        saveSubscriptions(remaining);
      }
      return sendJson(req, res, 200, { ok: true, removed: existing.length - remaining.length }, pushMethods);
    }

    if (urlPath === '/api/v1/push/test' && req.method === 'POST') {
      const auth = await verifyRequestAuth(req);
      if (!auth.ok) {
        return sendJson(req, res, auth.status, { ok: false, message: auth.message }, pushMethods);
      }
      if (!auth.user.isSuperAdmin) {
        return sendJson(req, res, 403, { ok: false, message: 'Super Admin access required for push test' }, pushMethods);
      }

      let raw;
      try {
        raw = await readBody(req, MAX_JSON_BODY_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          return sendJson(req, res, 413, { ok: false, message: err.message }, pushMethods);
        }
        return sendJson(req, res, 400, { ok: false, message: 'Failed reading request body' }, pushMethods);
      }

      let body;
      try {
        body = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        return sendJson(req, res, 400, { ok: false, message: 'Malformed JSON body' }, pushMethods);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendJson(req, res, 400, { ok: false, message: 'Invalid JSON payload' }, pushMethods);
      }

      const delaySec = Math.max(0, Math.min(30, Number(body.delaySeconds || 0)));
      const targetEmail = typeof body.email === 'string' ? body.email.toLowerCase().trim() : '';
      // Strictly target either explicit non-empty email OR the Super Admin's own verified devices (never empty userId or broadcast-all)
      const filter = targetEmail
        ? (s) => subHasValidIdentity(s) && s.email === targetEmail
        : (s) => subBelongsToAuth(s, auth.user);

      const payload = {
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : 'VConnect · Live Alert',
        body: typeof body.body === 'string' && body.body.trim() ? body.body.trim().slice(0, 300) : 'Real mobile push notification delivered!',
        url: '/?open=notifications',
        tag: `vims-test-${Date.now()}`,
        type: 'test',
      };

      if (delaySec > 0) {
        setTimeout(() => {
          dispatchWebPush(payload, filter).then((r) => {
            if (!options.silent) console.log(`[Push] Delayed test sent: ${r.sent}/${r.total}`);
          });
        }, delaySec * 1000);
        return sendJson(req, res, 200, {
          ok: true,
          scheduled: true,
          delaySeconds: delaySec,
          message: `Scheduled! Minimize or lock your phone — alert arrives in ${delaySec}s.`,
        }, pushMethods);
      }

      const result = await dispatchWebPush(payload, filter);
      return sendJson(req, res, 200, { ok: true, ...result }, pushMethods);
    }

    return sendJson(req, res, 404, { message: 'Unknown push endpoint' }, pushMethods);
  }

  async function triggerPushFromApiMutation(method, urlPath, reqBodyBuf, statusCode, authHeader, resJson) {
    if (statusCode < 200 || statusCode >= 300) return;
    let parsed = {};
    try {
      parsed = JSON.parse(reqBodyBuf.toString('utf8') || '{}');
    } catch {
      parsed = {};
    }

    // 1. Organiser broadcast alert -> Push strictly to valid subscribed devices matching that eventId
    if (method === 'POST' && (urlPath === '/api/v1/organiser/announcements' || urlPath === '/api/v1/organiser/alerts')) {
      const eventId = String(parsed.eventId || '').trim();
      if (!eventId) return;
      const title = String(parsed.title || 'Live Event Announcement').slice(0, 120);
      const body = String(parsed.body || 'Tap to view the latest update from the organiser.').slice(0, 300);
      const r = await dispatchWebPush(
        { title, body, url: '/?open=notifications', tag: `alert-${Date.now()}`, type: 'announcement' },
        (s) => subHasValidIdentity(s) && s.eventId === eventId,
      );
      if (!options.silent) console.log(`[Push] Organiser alert pushed to ${r.sent}/${r.total} devices`);
      return;
    }

    // 1b. Super Admin approved an event -> Push strictly to the owning organiser's verified device(s) ONLY
    const approveMatch = method === 'POST' && urlPath.match(/^\/api\/v1\/admin\/events\/([^/]+)\/approve$/);
    if (approveMatch) {
      const eventId = decodeURIComponent(approveMatch[1]);
      let targetIds = [];
      if (resJson && typeof resJson === 'object') {
        if (resJson.organiserId) targetIds.push(String(resJson.organiserId).trim());
        if (resJson.ownerUserId) targetIds.push(String(resJson.ownerUserId).trim());
      }
      if (targetIds.length === 0 && authHeader) {
        const evList = await callRustApi('/api/v1/admin/events', 'GET', authHeader);
        const rows = (evList.status === 200 && evList.json && Array.isArray(evList.json.data))
          ? evList.json.data
          : (Array.isArray(evList.json) ? evList.json : []);
        const found = rows.find((e) => e && String(e.id) === eventId);
        if (found) {
          if (found.organiserId) targetIds.push(String(found.organiserId).trim());
          if (found.ownerUserId) targetIds.push(String(found.ownerUserId).trim());
          if (found.organiser && found.organiser.id) targetIds.push(String(found.organiser.id).trim());
          if (found.organiser && found.organiser.userId) targetIds.push(String(found.organiser.userId).trim());
        }
      }
      targetIds = Array.from(new Set(targetIds.filter(Boolean)));
      if (targetIds.length === 0) return; // Fail closed: never broadcast admin approvals!

      const r = await dispatchWebPush(
        {
          title: 'Event Approved & Live!',
          body: 'Super Admin accepted your event request. Your Event QR is ready to share!',
          url: '/?portal=organiser',
          tag: `evt-approved-${eventId}`,
          type: 'event_approved',
        },
        (s) =>
          subHasValidIdentity(s) &&
          (s.role === 'organiser' || s.canOrganise === true) &&
          targetIds.some((tid) => subMatchesTargetId(s, tid)),
      );
      if (!options.silent) console.log(`[Push] Event approval pushed to ${r.sent}/${r.total} owner devices`);
      return;
    }

    // 2. Connection request -> Push strictly to the exact intended receiverId
    if (method === 'POST' && urlPath === '/api/v1/connections/request') {
      const receiverId = String(parsed.receiverId || '').trim();
      if (!receiverId) return;
      const r = await dispatchWebPush(
        {
          title: 'New Connection Request',
          body: 'Someone at your event wants to connect with you! Tap to view.',
          url: '/?open=notifications',
          tag: `conn-req-${Date.now()}`,
          type: 'connection_request',
        },
        (s) => subMatchesTargetId(s, receiverId),
      );
      if (!options.silent) console.log(`[Push] Connection request pushed to ${r.sent}/${r.total} devices`);
      return;
    }

    // 3. Connection accepted -> Resolve exact requester peerId from Rust and push ONLY to requester
    const respondMatch = method === 'PATCH' && urlPath.match(/^\/api\/v1\/connections\/([^/]+)\/respond$/);
    if (respondMatch) {
      if (String(parsed.action || '').toLowerCase() !== 'accept') return;
      const connId = decodeURIComponent(respondMatch[1]);
      let targetPeerId = (resJson && resJson.senderId) ? String(resJson.senderId).trim() : '';
      if (!targetPeerId && authHeader) {
        const listRes = await callRustApi('/api/v1/connections', 'GET', authHeader);
        const rows = (listRes.status === 200 && listRes.json && Array.isArray(listRes.json.data)) ? listRes.json.data : [];
        const match = rows.find((c) => c && String(c.id) === connId);
        if (match && match.peerId) targetPeerId = String(match.peerId).trim();
      }
      if (!targetPeerId) return; // Fail closed: never broadcast connection acceptance to unrelated devices!

      const r = await dispatchWebPush(
        {
          title: 'Connection Accepted!',
          body: 'Your connection request was accepted. You can now view full contact details & chat.',
          url: '/?open=notifications',
          tag: `conn-acc-${connId}`,
          type: 'connection_accepted',
        },
        (s) => subMatchesTargetId(s, targetPeerId),
      );
      if (!options.silent) console.log(`[Push] Connection accepted pushed to ${r.sent}/${r.total} devices`);
      return;
    }

    // 4. Direct private chat message -> Push strictly to exact intended peerId ONLY
    const chatMatch = method === 'POST' && urlPath.match(/^\/api\/v1\/chat\/([^/]+)\/messages$/);
    if (chatMatch) {
      const peerId = decodeURIComponent(chatMatch[1]).trim();
      if (!peerId) return;
      const text = String(parsed.body || 'Sent you a message').slice(0, 120);
      const r = await dispatchWebPush(
        {
          title: 'New Message · VConnect',
          body: text,
          url: '/?open=notifications',
          tag: `chat-${peerId}`,
          type: 'chat_message',
        },
        (s) => subMatchesTargetId(s, peerId),
      );
      if (!options.silent) console.log(`[Push] Chat message pushed to ${r.sent}/${r.total} devices`);
    }
  }

  async function proxyApiRequest(req, res, urlPath) {
    const shouldInspectBody =
      (req.method === 'POST' &&
        (urlPath === '/api/v1/organiser/announcements' ||
          urlPath === '/api/v1/organiser/alerts' ||
          urlPath === '/api/v1/connections/request' ||
          /^\/api\/v1\/admin\/events\/[^/]+\/approve$/.test(urlPath) ||
          /^\/api\/v1\/chat\/[^/]+\/messages$/.test(urlPath))) ||
      (req.method === 'PATCH' && /^\/api\/v1\/connections\/[^/]+\/respond$/.test(urlPath));

    let bodyBuf = null;
    if (shouldInspectBody) {
      try {
        bodyBuf = await readBody(req, MAX_JSON_BODY_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          return sendJson(req, res, 413, { message: err.message });
        }
        return sendJson(req, res, 400, { message: 'Invalid request body' });
      }
    } else {
      const cl = Number(req.headers['content-length']);
      if (Number.isFinite(cl) && cl > MAX_PROXY_BODY_BYTES) {
        req.resume();
        return sendJson(req, res, 413, { message: `Request body exceeds maximum allowed size (${MAX_PROXY_BODY_BYTES} bytes)` });
      }
    }

    const headers = Object.assign({}, req.headers, {
      host: `${API_HOST}:${API_PORT}`,
    });
    if (bodyBuf) {
      delete headers['transfer-encoding'];
      headers['content-length'] = Buffer.byteLength(bodyBuf);
    }

    const proxyReq = http.request(
      {
        hostname: API_HOST,
        port: API_PORT,
        path: req.url,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        const finalHeaders = mergeMissingSecurityHeaders(req, proxyRes.headers, corsCfg, 'api');
        if (shouldInspectBody && bodyBuf) {
          const resChunks = [];
          let resSize = 0;
          res.writeHead(proxyRes.statusCode || 502, finalHeaders);
          proxyRes.on('data', (chunk) => {
            resSize += chunk.length;
            if (resSize <= 256 * 1024) resChunks.push(chunk);
            res.write(chunk);
          });
          proxyRes.on('end', () => {
            res.end();
            let resJson = null;
            try { resJson = JSON.parse(Buffer.concat(resChunks).toString('utf8') || 'null'); } catch {}
            triggerPushFromApiMutation(
              req.method,
              urlPath,
              bodyBuf,
              proxyRes.statusCode || 500,
              String(req.headers.authorization || '').trim(),
              resJson,
            ).catch(() => {});
          });
        } else {
          res.writeHead(proxyRes.statusCode || 502, finalHeaders);
          proxyRes.pipe(res);
        }
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        sendJson(req, res, 502, { message: `Backend API unreachable (${err.message})` });
      }
    });

    if (bodyBuf) {
      proxyReq.end(bodyBuf);
    } else {
      let streamedBytes = 0;
      let aborted = false;
      req.on('data', (chunk) => {
        if (aborted) return;
        streamedBytes += chunk.length;
        if (streamedBytes > MAX_PROXY_BODY_BYTES) {
          aborted = true;
          proxyReq.destroy();
          req.resume();
          if (!res.headersSent) {
            sendJson(req, res, 413, { message: `Request body exceeds maximum allowed size (${MAX_PROXY_BODY_BYTES} bytes)` });
          }
          return;
        }
        proxyReq.write(chunk);
      });
      req.on('end', () => {
        if (!aborted) proxyReq.end();
      });
      req.on('error', () => {
        if (!aborted) proxyReq.destroy();
      });
    }
  }

  async function handleExcelMembersImport(req, res, eventId) {
    const excelMethods = 'POST, OPTIONS';
    if (req.method === 'OPTIONS') {
      return handlePreflight(req, res, excelMethods);
    }

    // 1. Authenticate BEFORE reading or parsing any Excel bytes (H-03)
    const auth = await verifyRequestAuth(req);
    if (!auth.ok) {
      req.resume();
      return sendJson(req, res, auth.status, { message: auth.message }, excelMethods);
    }

    // 2. Authorize organiser/super_admin role BEFORE parsing (H-03)
    if (!auth.user.canOrganise && !auth.user.isSuperAdmin) {
      req.resume();
      return sendJson(req, res, 403, { message: 'Organiser or Super Admin access required' }, excelMethods);
    }

    // 3. Verify event ownership in Rust BEFORE parsing Excel/CSV (prevents pre-auth/IDOR CPU DoS)
    const cleanEventId = String(eventId || '').trim();
    if (!cleanEventId || cleanEventId.length > 128) {
      req.resume();
      return sendJson(req, res, 400, { message: 'Invalid event ID' }, excelMethods);
    }
    const ownCheck = await callRustApi(
      `/api/v1/organiser/events/${encodeURIComponent(cleanEventId)}/members`,
      'GET',
      auth.authHeader,
    );
    if (ownCheck.status !== 200) {
      req.resume();
      const status = (ownCheck.status === 401 || ownCheck.status === 403 || ownCheck.status === 404)
        ? ownCheck.status
        : 502;
      const msg = (ownCheck.json && ownCheck.json.message) ||
        (status === 403 ? 'You do not have permission to import members into this event' :
          status === 404 ? 'Event not found' : 'Failed to verify event ownership');
      return sendJson(req, res, status, { message: msg }, excelMethods);
    }

    // 4. Enforce strict body size limit (5 MB -> HTTP 413)
    let raw;
    try {
      raw = await readBody(req, MAX_EXCEL_BODY_BYTES);
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        return sendJson(req, res, 413, { message: err.message }, excelMethods);
      }
      return sendJson(req, res, 400, { message: 'Failed reading upload body' }, excelMethods);
    }

    // 5. Strict JSON parsing & validation
    let body;
    try {
      body = JSON.parse(raw.toString('utf8') || '{}');
    } catch {
      return sendJson(req, res, 400, { message: 'Malformed JSON body' }, excelMethods);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(req, res, 400, { message: 'Invalid JSON payload' }, excelMethods);
    }
    if (typeof body.base64 !== 'string' || !body.base64.trim()) {
      return sendJson(req, res, 400, { message: 'Empty spreadsheet file' }, excelMethods);
    }

    const filename = String(body.filename || 'members.xlsx').toLowerCase().trim();
    if (!/\.(xlsx|xls|csv)$/.test(filename)) {
      return sendJson(req, res, 400, { message: 'Unsupported file type. Upload .xlsx, .xls, or .csv' }, excelMethods);
    }

    let buf;
    try {
      buf = Buffer.from(body.base64, 'base64');
    } catch {
      return sendJson(req, res, 400, { message: 'Invalid base64 spreadsheet encoding' }, excelMethods);
    }
    if (!buf.length) {
      return sendJson(req, res, 400, { message: 'Empty spreadsheet file' }, excelMethods);
    }
    if (buf.length > MAX_EXCEL_DECODED_BYTES) {
      return sendJson(req, res, 413, { message: 'Decoded spreadsheet exceeds maximum allowed size' }, excelMethods);
    }

    try {
      const members = [];
      const utf8Text = buf.toString('utf8').replace(/^\uFEFF/, '');
      if (filename.endsWith('.csv')) {
        const grid = parseCsvLines(utf8Text);
        if (grid.length < 2) {
          return sendJson(req, res, 400, { message: 'CSV has no participant rows' }, excelMethods);
        }
        let headerIdx = 0;
        let colMap = grid[0].map(matchImportCol);
        for (let r = 0; r < Math.min(5, grid.length); r++) {
          const candidate = grid[r].map(matchImportCol);
          if (candidate.includes('email')) {
            headerIdx = r;
            colMap = candidate;
            break;
          }
        }
        for (let r = headerIdx + 1; r < grid.length && members.length < MAX_EXCEL_ROWS; r++) {
          const obj = {};
          for (let c = 0; c < colMap.length; c++) {
            if (colMap[c]) obj[colMap[c]] = grid[r][c] || '';
          }
          if (obj.email && obj.email.includes('@')) members.push(obj);
        }
      } else if (/<table[\s>]/i.test(utf8Text)) {
        const trMatches = utf8Text.match(/<tr[\s\S]*?<\/tr>/gi) || [];
        const grid = trMatches.slice(0, MAX_EXCEL_ROWS + 5).map((tr) =>
          (tr.match(/<t[hd][\s\S]*?<\/t[hd]>/gi) || []).map((cell) =>
            cell
              .replace(/<[^>]+>/g, ' ')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
              .replace(/\s+/g, ' ')
              .trim(),
          ),
        );
        let headerIdx = 0;
        let colMap = [];
        for (let r = 0; r < Math.min(5, grid.length); r++) {
          const candidate = grid[r].map(matchImportCol);
          if (candidate.includes('email')) {
            headerIdx = r;
            colMap = candidate;
            break;
          }
        }
        for (let r = headerIdx + 1; r < grid.length && members.length < MAX_EXCEL_ROWS; r++) {
          const obj = {};
          for (let c = 0; c < colMap.length; c++) {
            if (colMap[c]) obj[colMap[c]] = grid[r][c] || '';
          }
          if (obj.email && obj.email.includes('@')) members.push(obj);
        }
      } else {
        if (!ExcelJS) {
          return sendJson(req, res, 500, { message: 'Excel parser unavailable on server' }, excelMethods);
        }
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        const sheet =
          wb.getWorksheet('Attendees') ||
          wb.worksheets.find((ws) => !ws.name.startsWith('_')) ||
          wb.worksheets[0];
        if (!sheet) {
          return sendJson(req, res, 400, { message: 'No worksheet found in Excel file' }, excelMethods);
        }
        let headerRowNum = 1;
        let colMap = {};
        for (let r = 1; r <= Math.min(5, sheet.rowCount || 5); r++) {
          const candidate = {};
          sheet.getRow(r).eachCell((cell, colNum) => {
            const key = matchImportCol(cellToString(cell.value));
            if (key) candidate[colNum] = key;
          });
          if (Object.values(candidate).includes('email')) {
            headerRowNum = r;
            colMap = candidate;
            break;
          }
        }
        sheet.eachRow((row, rowNum) => {
          if (rowNum <= headerRowNum || members.length >= MAX_EXCEL_ROWS) return;
          const obj = {};
          for (const [colNumStr, key] of Object.entries(colMap)) {
            obj[key] = cellToString(row.getCell(Number(colNumStr)).value);
          }
          if (obj.email && obj.email.includes('@')) members.push(obj);
        });
      }

      if (members.length === 0) {
        return sendJson(req, res, 400, {
          message: 'No valid participant emails found. Ensure the Excel has an Email column.',
        }, excelMethods);
      }

      const payloadBuf = Buffer.from(JSON.stringify({ members }), 'utf8');
      const proxyReq = http.request(
        {
          hostname: API_HOST,
          port: API_PORT,
          path: `/api/v1/organiser/events/${encodeURIComponent(cleanEventId)}/members/import`,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': payloadBuf.length,
            Authorization: auth.authHeader,
          },
        },
        (proxyRes) => {
          const mergedHeaders = Object.assign(
            mergeMissingSecurityHeaders(req, proxyRes.headers, corsCfg, 'api'),
            buildCorsHeaders(req, excelMethods, corsCfg),
          );
          res.writeHead(proxyRes.statusCode || 502, mergedHeaders);
          proxyRes.pipe(res);
        },
      );
      proxyReq.on('error', (err) => {
        if (!res.headersSent) {
          sendJson(req, res, 502, { message: `Backend API unreachable (${err.message})` }, excelMethods);
        }
      });
      proxyReq.end(payloadBuf);
    } catch {
      return sendJson(req, res, 400, { message: 'Failed reading Excel file. Ensure it is a valid .xlsx, .xls, or .csv file.' }, excelMethods);
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      let urlPath;
      try {
        urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      } catch {
        return sendJson(req, res, 400, { message: 'Malformed request URL' });
      }

      // Web Push REST endpoints
      if (urlPath.startsWith('/api/v1/push/')) {
        return await handlePushApi(req, res, urlPath);
      }

      // Organiser Pre-Registered Participants Excel/CSV Upload -> auth + role + ownership + bounded parse -> Rust API
      const excelImportMatch = urlPath.match(/^\/api\/v1\/organiser\/events\/([^/]+)\/members\/import-excel$/);
      if (excelImportMatch && (req.method === 'POST' || req.method === 'OPTIONS')) {
        return await handleExcelMembersImport(req, res, excelImportMatch[1]);
      }

      // Same-origin reverse proxy for Rust API (:3002)
      if (urlPath.startsWith('/api/')) {
        return await proxyApiRequest(req, res, urlPath);
      }

      // Dedicated Push-Only Service Worker
      if (urlPath === '/vims-push-sw.js') {
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          'Service-Worker-Allowed': '/',
        }, buildSecurityHeaders(req, corsCfg, 'web')));
        return res.end(PUSH_SW_JS);
      }

      // Browser Push helper JS
      if (urlPath === '/vims-push-client.js') {
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        }, buildSecurityHeaders(req, corsCfg, 'web')));
        return res.end(PUSH_CLIENT_JS);
      }

      // Android App Links verification (enables normal camera QR scan -> opens directly inside VConnect APK)
      if (urlPath === '/.well-known/assetlinks.json') {
        const fingerprints = String(process.env.ANDROID_APP_SHA256 || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const body = JSON.stringify([
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: 'com.vimsevents.vims_events_mobile',
              sha256_cert_fingerprints: fingerprints,
            },
          },
        ], null, 2);
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        }, buildSecurityHeaders(req, corsCfg, 'web')));
        return res.end(body);
      }

      // iOS Universal Links verification (enables iPhone Camera QR scan -> opens directly inside iOS app)
      if (urlPath === '/.well-known/apple-app-site-association' || urlPath === '/apple-app-site-association') {
        const appId = String(process.env.IOS_APP_ID || 'TEAMID.com.vimsevents.vimsEventsMobile').trim();
        const body = JSON.stringify({
          applinks: {
            apps: [],
            details: [
              {
                appID: appId,
                paths: ['/e/*'],
              },
            ],
          },
        }, null, 2);
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        }, buildSecurityHeaders(req, corsCfg, 'web')));
        return res.end(body);
      }

      // Self-destruct any previously registered legacy Flutter caching SW
      if (urlPath === '/flutter_service_worker.js') {
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        }, buildSecurityHeaders(req, corsCfg, 'web')));
        return res.end(SW_KILLER);
      }

      const resolved = resolveSafeStaticPath(ROOT, urlPath);
      if (!resolved.ok) {
        res.writeHead(403, buildSecurityHeaders(req, corsCfg, 'web'));
        return res.end('Forbidden');
      }
      let filePath = resolved.filePath;
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(path.resolve(ROOT), 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      const ver = buildVer();
      const webSecHeaders = buildSecurityHeaders(req, corsCfg, 'web');

      if (ext === '.html') {
        let html = fs.readFileSync(filePath, 'utf8');
        html = html
          .replace('flutter_bootstrap.js', `flutter_bootstrap.js?v=${ver}`)
          .replace('<head>', `<head>\n${SW_CLEANUP_HTML}`);
        return sendCompressed(
          req,
          res,
          200,
          Object.assign({
            'Content-Type': MIME['.html'],
            'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma': 'no-cache',
          }, webSecHeaders),
          Buffer.from(html, 'utf8'),
          `html:${ver}`,
        );
      }

      if (path.basename(filePath) === 'flutter_bootstrap.js') {
        let js = fs.readFileSync(filePath, 'utf8');
        js = js
          .replace(/"main\.dart\.js"/g, `"main.dart.js?v=${ver}"`)
          .replace(/serviceWorkerSettings\s*:\s*\{[^}]*\}/g, 'serviceWorkerSettings: null');
        const hasVerQuery = (req.url || '').includes('?v=');
        return sendCompressed(
          req,
          res,
          200,
          Object.assign({
            'Content-Type': MIME['.js'],
            'Cache-Control': hasVerQuery
              ? 'public, max-age=31536000, immutable'
              : 'no-store, no-cache, must-revalidate, max-age=0',
          }, webSecHeaders),
          Buffer.from(js, 'utf8'),
          `bootstrap:${ver}`,
        );
      }

      const hasVerQuery = (req.url || '').includes('?v=');
      const noCacheExts = new Set(['.js', '.mjs', '.json', '.css']);
      const cacheControl = hasVerQuery
        ? 'public, max-age=31536000, immutable'
        : noCacheExts.has(ext)
          ? 'no-store, no-cache, must-revalidate, max-age=0'
          : 'public, max-age=3600';

      if (COMPRESSIBLE_EXTS.has(ext)) {
        const stat = fs.statSync(filePath);
        const buf = fs.readFileSync(filePath);
        return sendCompressed(
          req,
          res,
          200,
          Object.assign({
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': cacheControl,
          }, webSecHeaders),
          buf,
          `${filePath}:${stat.mtimeMs}`,
        );
      }

      res.writeHead(200, Object.assign({
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': cacheControl,
      }, webSecHeaders));
      fs.createReadStream(filePath).pipe(res);
    } catch {
      if (!res.headersSent) {
        sendJson(req, res, 400, { message: 'Malformed request' });
      }
    }
  });

  // Transparent WebSocket proxy for /ws -> 127.0.0.1:3002/ws
  server.on('upgrade', (req, clientSocket, head) => {
    const upstream = net.connect(API_PORT, API_HOST, () => {
      let reqLine = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const v = k.toLowerCase() === 'host' ? `${API_HOST}:${API_PORT}` : req.rawHeaders[i + 1];
        reqLine += `${k}: ${v}\r\n`;
      }
      reqLine += '\r\n';
      upstream.write(reqLine);
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });

    upstream.on('error', () => {
      try { clientSocket.destroy(); } catch {}
    });
    clientSocket.on('error', () => {
      try { upstream.destroy(); } catch {}
    });
  });

  return {
    server,
    loadSubscriptions,
    saveSubscriptions,
    dispatchWebPush,
    corsCfg,
  };
}

module.exports = {
  createVimsServer,
  buildCorsConfig,
  isOriginAllowed,
  resolveSafeStaticPath,
  subHasValidIdentity,
  subMatchesTargetId,
  subBelongsToAuth,
  isValidPushSubscription,
  MAX_JSON_BODY_BYTES,
  MAX_EXCEL_BODY_BYTES,
  MAX_PROXY_BODY_BYTES,
};

if (require.main === module) {
  const PORT = Number(process.env.FLUTTER_PORT || 3003);
  const API_HOST = process.env.VIMS_API_HOST || '127.0.0.1';
  const API_PORT = Number(process.env.VIMS_API_PORT || 3002);
  const { server } = createVimsServer({ apiHost: API_HOST, apiPort: API_PORT });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `VConnect Flutter UI + Push Proxy listening on http://0.0.0.0:${PORT} -> API http://${API_HOST}:${API_PORT}`,
    );
  });
}
