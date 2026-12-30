const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'build', 'web');
const PORT = Number(process.env.FLUTTER_PORT || 3003);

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

const SW_CLEANUP_HTML = `<script>
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(function(regs) {
    regs.forEach(function(r) { r.unregister(); });
  });
}
if ('caches' in window) {
  caches.keys().then(function(keys) {
    keys.forEach(function(k) { caches.delete(k); });
  });
}
</script>`;

function buildVer() {
  const m = path.join(ROOT, 'main.dart.js');
  return fs.existsSync(m) ? Math.floor(fs.statSync(m).mtimeMs) : Date.now();
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  // Self-destruct any previously registered Flutter Service Worker immediately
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
    res.writeHead(200, {
      'Content-Type': MIME['.html'],
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Clear-Site-Data': '"cache"',
      'Pragma': 'no-cache',
    });
    return res.end(html);
  }

  if (path.basename(filePath) === 'flutter_bootstrap.js') {
    let js = fs.readFileSync(filePath, 'utf8');
    // Force fresh main.dart.js URL and disable serviceWorkerVersion registration
    js = js
      .replace(/"main\.dart\.js"/g, `"main.dart.js?v=${ver}"`)
      .replace(/serviceWorkerSettings\s*:\s*\{[^}]*\}/g, 'serviceWorkerSettings: null');
    res.writeHead(200, {
      'Content-Type': MIME['.js'],
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    });
    return res.end(js);
  }

  const noCacheExts = new Set(['.js', '.mjs', '.json', '.css']);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': noCacheExts.has(ext)
      ? 'no-store, no-cache, must-revalidate, max-age=0'
      : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`VIMS Events Flutter UI listening on http://0.0.0.0:${PORT} (SW disabled + cache-busted)`);
});
