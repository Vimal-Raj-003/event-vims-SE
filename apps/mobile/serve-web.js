const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const GZIP_CACHE = new Map();
const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.wasm', '.ttf', '.otf']);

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
      'Vary': 'Accept-Encoding',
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

const ROOT = path.join(__dirname, 'build', 'web');
const PORT = Number(process.env.FLUTTER_PORT || 3003);
const API_HOST = process.env.VIMS_API_HOST || '127.0.0.1';
const API_PORT = Number(process.env.VIMS_API_PORT || 3002);

const PUSH_DIR = path.join(__dirname, '.push-data');
const VAPID_FILE = path.join(PUSH_DIR, 'vapid.json');
const SUBS_FILE = path.join(PUSH_DIR, 'subscriptions.json');

fs.mkdirSync(PUSH_DIR, { recursive: true });

// ── Persistent VAPID Keys ──
let vapidKeys = null;
if (webpush) {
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
  console.log('[Push] VAPID ready');
}

function loadSubscriptions() {
  if (!fs.existsSync(SUBS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSubscriptions(list) {
  try {
    fs.writeFileSync(SUBS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (e) {
    console.error('[Push] Failed saving subscriptions:', e.message);
  }
}

async function dispatchWebPush(payload, filterFn) {
  if (!webpush || !vapidKeys) return { sent: 0, total: 0 };
  const subs = loadSubscriptions();
  const targets = filterFn ? subs.filter(filterFn) : subs;
  const expiredEndpoints = new Set();
  let sent = 0;

  await Promise.all(
    targets.map(async (entry) => {
      try {
        await webpush.sendNotification(
          entry.subscription,
          JSON.stringify({
            title: payload.title || 'VIMS Events',
            body: payload.body || 'You have a new live notification',
            url: payload.url || '/?open=notifications',
            tag: payload.tag || `vims-${Date.now()}`,
            type: payload.type || 'general',
          }),
          { TTL: 3600, urgency: 'high' },
        );
        sent++;
      } catch (err) {
        const status = err && err.statusCode;
        if (status === 404 || status === 410) {
          expiredEndpoints.add(entry.subscription.endpoint);
        } else {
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

// Self-destruct only legacy Flutter caching SW (never our Web Push SW)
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

// Dedicated Push-Only Service Worker (zero app caching, works in background & locked screen)
const PUSH_SW_JS = `
self.addEventListener('install', function() {
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function(event) {
  var data = { title: 'VIMS Events', body: 'New live event update', url: '/?open=notifications', tag: 'vims-alert' };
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

// Browser-side Push Manager helper (works on Android Chrome, Desktop, and iOS 16.4+ Home Screen PWA)
const PUSH_CLIENT_JS = `
(function() {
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
        message: 'On iPhone, tap Share → Add to Home Screen, open VIMS Events from Home Screen, then tap Enable Live Alerts.'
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

      await fetch('/api/v1/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          userId: meta.userId || '',
          email: meta.email || '',
          eventId: meta.eventId || '',
          role: meta.role || 'attendee',
          userAgent: navigator.userAgent || ''
        })
      });

      return JSON.stringify({ ok: true, status: 'subscribed', message: 'Notifications enabled.' });
    } catch (_) {
      // Graceful fallback when browser lacks external FCM push service (e.g. embedded webviews / HTTP LAN):
      // OS notifications still work cleanly via WebSocket + Notification API without any error!
      return JSON.stringify({ ok: true, status: 'local_live', message: 'Notifications enabled.' });
    }
  }

  async function sendTestPush(delaySeconds, email) {
    try {
      var res = await fetch('/api/v1/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          delaySeconds: Number(delaySeconds || 0),
          email: email || '',
          title: 'VIMS Events · Live Alert',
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
          await reg.showNotification(title || 'VIMS Events', {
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
      new Notification(title || 'VIMS Events', { body: body || '', icon: '/assets/assets/logo.png' });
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

function buildVer() {
  const m = path.join(ROOT, 'main.dart.js');
  return fs.existsSync(m) ? Math.floor(fs.statSync(m).mtimeMs) : Date.now();
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(Buffer.alloc(0)));
  });
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  });
  res.end(body);
}

async function handlePushApi(req, res, urlPath) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    });
    return res.end();
  }

  if (urlPath === '/api/v1/push/vapid-public-key' && req.method === 'GET') {
    return sendJson(res, 200, {
      publicKey: vapidKeys ? vapidKeys.publicKey : '',
      enabled: Boolean(vapidKeys),
    });
  }

  if (urlPath === '/api/v1/push/subscribe' && req.method === 'POST') {
    const raw = await readBody(req);
    let body = {};
    try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
    if (!body.subscription || !body.subscription.endpoint) {
      return sendJson(res, 400, { ok: false, message: 'Invalid subscription' });
    }
    const subs = loadSubscriptions().filter(
      (s) => s.subscription && s.subscription.endpoint !== body.subscription.endpoint,
    );
    subs.push({
      subscription: body.subscription,
      userId: String(body.userId || ''),
      email: String(body.email || '').toLowerCase(),
      eventId: String(body.eventId || ''),
      role: String(body.role || 'attendee'),
      userAgent: String(body.userAgent || ''),
      updatedAt: new Date().toISOString(),
    });
    saveSubscriptions(subs);
    return sendJson(res, 200, { ok: true, subscribedDevices: subs.length });
  }

  if (urlPath === '/api/v1/push/unsubscribe' && req.method === 'POST') {
    const raw = await readBody(req);
    let body = {};
    try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
    const subs = loadSubscriptions().filter(
      (s) => !body.endpoint || (s.subscription && s.subscription.endpoint !== body.endpoint),
    );
    saveSubscriptions(subs);
    return sendJson(res, 200, { ok: true });
  }

  if (urlPath === '/api/v1/push/test' && req.method === 'POST') {
    const raw = await readBody(req);
    let body = {};
    try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
    const delaySec = Math.max(0, Math.min(30, Number(body.delaySeconds || 0)));
    const targetEmail = String(body.email || '').toLowerCase().trim();
    const filter = targetEmail
      ? (s) => !s.email || s.email === targetEmail
      : null;
    const payload = {
      title: body.title || 'VIMS Events · Live Alert',
      body: body.body || 'Real mobile push notification delivered!',
      url: '/?open=notifications',
      tag: `vims-test-${Date.now()}`,
      type: 'test',
    };

    if (delaySec > 0) {
      setTimeout(() => {
        dispatchWebPush(payload, filter).then((r) =>
          console.log(`[Push] Delayed test sent: ${r.sent}/${r.total}`),
        );
      }, delaySec * 1000);
      return sendJson(res, 200, {
        ok: true,
        scheduled: true,
        delaySeconds: delaySec,
        message: `Scheduled! Minimize or lock your phone — alert arrives in ${delaySec}s.`,
      });
    }

    const result = await dispatchWebPush(payload, filter);
    return sendJson(res, 200, { ok: true, ...result });
  }

  return sendJson(res, 404, { message: 'Unknown push endpoint' });
}

function triggerPushFromApiMutation(method, urlPath, reqBodyBuf, statusCode) {
  if (statusCode < 200 || statusCode >= 300) return;
  let parsed = {};
  try {
    parsed = JSON.parse(reqBodyBuf.toString('utf8') || '{}');
  } catch {
    parsed = {};
  }

  // 1. Organiser broadcast alert -> Push to all subscribed devices in that event (or all attendees)
  if (method === 'POST' && (urlPath === '/api/v1/organiser/announcements' || urlPath === '/api/v1/organiser/alerts')) {
    const title = parsed.title || 'Live Event Announcement';
    const body = parsed.body || 'Tap to view the latest update from the organiser.';
    const eventId = parsed.eventId || '';
    dispatchWebPush(
      { title, body, url: '/?open=notifications', tag: `alert-${Date.now()}`, type: 'announcement' },
      (s) => !eventId || !s.eventId || s.eventId === eventId,
    ).then((r) => console.log(`[Push] Organiser alert pushed to ${r.sent}/${r.total} devices`));
    return;
  }

  // 1b. Super Admin approved an event -> Push to organiser devices
  if (method === 'POST' && /^\/api\/v1\/admin\/events\/[^/]+\/approve$/.test(urlPath)) {
    dispatchWebPush({
      title: 'Event Approved & Live!',
      body: 'Super Admin accepted your event request. Your Event QR is ready to share!',
      url: '/?portal=organiser',
      tag: `evt-approved-${Date.now()}`,
      type: 'event_approved',
    }).then((r) => console.log(`[Push] Event approval pushed to ${r.sent}/${r.total} devices`));
    return;
  }

  // 2. Connection request -> Push to target attendee
  if (method === 'POST' && urlPath === '/api/v1/connections/request') {
    const receiverId = String(parsed.receiverId || '');
    dispatchWebPush(
      {
        title: 'New Connection Request',
        body: 'Someone at your event wants to connect with you! Tap to view.',
        url: '/?open=notifications',
        tag: `conn-req-${Date.now()}`,
        type: 'connection_request',
      },
      (s) => !receiverId || !s.userId || s.userId === receiverId,
    ).then((r) => console.log(`[Push] Connection request pushed to ${r.sent}/${r.total} devices`));
    return;
  }

  // 3. Connection accepted -> Push notification
  if (method === 'PATCH' && /^\/api\/v1\/connections\/[^/]+\/respond$/.test(urlPath)) {
    if (String(parsed.action || '').toLowerCase() === 'accept') {
      dispatchWebPush({
        title: 'Connection Accepted!',
        body: 'Your connection request was accepted. You can now view full contact details & chat.',
        url: '/?open=notifications',
        tag: `conn-acc-${Date.now()}`,
        type: 'connection_accepted',
      }).then((r) => console.log(`[Push] Connection accepted pushed to ${r.sent}/${r.total} devices`));
    }
    return;
  }

  // 4. Direct chat message -> Push notification to recipient
  const chatMatch = method === 'POST' && urlPath.match(/^\/api\/v1\/chat\/([^/]+)\/messages$/);
  if (chatMatch) {
    const peerId = decodeURIComponent(chatMatch[1]);
    const text = String(parsed.body || 'Sent you a message').slice(0, 120);
    dispatchWebPush(
      {
        title: 'New Message · VIMS Events',
        body: text,
        url: '/?open=notifications',
        tag: `chat-${peerId}`,
        type: 'chat_message',
      },
      (s) => !peerId || !s.userId || s.userId === peerId,
    ).then((r) => console.log(`[Push] Chat message pushed to ${r.sent}/${r.total} devices`));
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

  const bodyBuf = shouldInspectBody ? await readBody(req) : null;

  const headers = Object.assign({}, req.headers, {
    host: `${API_HOST}:${API_PORT}`,
  });
  if (bodyBuf) {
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
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
      if (shouldInspectBody && bodyBuf) {
        triggerPushFromApiMutation(req.method, urlPath, bodyBuf, proxyRes.statusCode || 500);
      }
    },
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, { message: `Backend API unreachable (${err.message})` });
    }
  });

  if (bodyBuf) {
    proxyReq.end(bodyBuf);
  } else {
    req.pipe(proxyReq);
  }
}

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
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

async function handleExcelMembersImport(req, res, eventId) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    });
    return res.end();
  }
  try {
    const raw = await readBody(req);
    const body = JSON.parse(raw.toString('utf8') || '{}');
    const filename = String(body.filename || 'members.xlsx').toLowerCase();
    const buf = Buffer.from(String(body.base64 || ''), 'base64');
    if (!buf.length) {
      return sendJson(res, 400, { message: 'Empty spreadsheet file' });
    }

    const members = [];
    const utf8Text = buf.toString('utf8').replace(/^\uFEFF/, '');
    if (filename.endsWith('.csv')) {
      const grid = parseCsvLines(utf8Text);
      if (grid.length < 2) {
        return sendJson(res, 400, { message: 'CSV has no participant rows' });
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
      for (let r = headerIdx + 1; r < grid.length; r++) {
        const obj = {};
        for (let c = 0; c < colMap.length; c++) {
          if (colMap[c]) obj[colMap[c]] = grid[r][c] || '';
        }
        if (obj.email && obj.email.includes('@')) members.push(obj);
      }
    } else if (/<table[\s>]/i.test(utf8Text)) {
      // Handle HTML-based .xls workbooks cleanly
      const trMatches = utf8Text.match(/<tr[\s\S]*?<\/tr>/gi) || [];
      const grid = trMatches.map((tr) =>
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
      for (let r = headerIdx + 1; r < grid.length; r++) {
        const obj = {};
        for (let c = 0; c < colMap.length; c++) {
          if (colMap[c]) obj[colMap[c]] = grid[r][c] || '';
        }
        if (obj.email && obj.email.includes('@')) members.push(obj);
      }
    } else {
      if (!ExcelJS) {
        return sendJson(res, 500, { message: 'Excel parser unavailable on server' });
      }
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const sheet =
        wb.getWorksheet('Attendees') ||
        wb.worksheets.find((ws) => !ws.name.startsWith('_')) ||
        wb.worksheets[0];
      if (!sheet) {
        return sendJson(res, 400, { message: 'No worksheet found in Excel file' });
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
        if (rowNum <= headerRowNum) return;
        const obj = {};
        for (const [colNumStr, key] of Object.entries(colMap)) {
          obj[key] = cellToString(row.getCell(Number(colNumStr)).value);
        }
        if (obj.email && obj.email.includes('@')) members.push(obj);
      });
    }

    if (members.length === 0) {
      return sendJson(res, 400, {
        message: 'No valid participant emails found. Ensure the Excel has an Email column.',
      });
    }

    const payloadBuf = Buffer.from(JSON.stringify({ members }), 'utf8');
    const proxyReq = http.request(
      {
        hostname: API_HOST,
        port: API_PORT,
        path: `/api/v1/organiser/events/${encodeURIComponent(eventId)}/members/import`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': payloadBuf.length,
          ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        sendJson(res, 502, { message: `Backend API unreachable (${err.message})` });
      }
    });
    proxyReq.end(payloadBuf);
  } catch (err) {
    return sendJson(res, 400, { message: `Failed reading Excel file: ${err.message}` });
  }
}

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  // Web Push REST endpoints
  if (urlPath.startsWith('/api/v1/push/')) {
    return handlePushApi(req, res, urlPath);
  }

  // Organiser Pre-Registered Participants Excel/CSV Upload -> parsed and forwarded to Rust API
  const excelImportMatch = urlPath.match(/^\/api\/v1\/organiser\/events\/([^/]+)\/members\/import-excel$/);
  if (excelImportMatch && (req.method === 'POST' || req.method === 'OPTIONS')) {
    return handleExcelMembersImport(req, res, decodeURIComponent(excelImportMatch[1]));
  }

  // Same-origin reverse proxy for Rust API (:3002)
  if (urlPath.startsWith('/api/')) {
    return proxyApiRequest(req, res, urlPath);
  }

  // Dedicated Push-Only Service Worker
  if (urlPath === '/vims-push-sw.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Service-Worker-Allowed': '/',
    });
    return res.end(PUSH_SW_JS);
  }

  // Browser Push helper JS
  if (urlPath === '/vims-push-client.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    });
    return res.end(PUSH_CLIENT_JS);
  }

  // Self-destruct any previously registered legacy Flutter caching SW
  if (urlPath === '/flutter_service_worker.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    });
    return res.end(SW_KILLER);
  }

  let filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(ROOT, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  const ver = buildVer();

  if (ext === '.html') {
    let html = fs.readFileSync(filePath, 'utf8');
    html = html
      .replace('flutter_bootstrap.js', `flutter_bootstrap.js?v=${ver}`)
      .replace('<head>', `<head>\n${SW_CLEANUP_HTML}`);
    return sendCompressed(
      req,
      res,
      200,
      {
        'Content-Type': MIME['.html'],
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
      },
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
      {
        'Content-Type': MIME['.js'],
        'Cache-Control': hasVerQuery
          ? 'public, max-age=31536000, immutable'
          : 'no-store, no-cache, must-revalidate, max-age=0',
      },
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
      {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': cacheControl,
      },
      buf,
      `${filePath}:${stat.mtimeMs}`,
    );
  }

  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
});

// Transparent WebSocket proxy for /ws -> 127.0.0.1:3002/ws (works over wss:// HTTPS tunnels!)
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

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `VIMS Events Flutter UI + Push Proxy listening on http://0.0.0.0:${PORT} -> API http://${API_HOST}:${API_PORT}`,
  );
});
