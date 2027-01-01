const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createVimsServer,
  resolveSafeStaticPath,
  MAX_JSON_BODY_BYTES,
  MAX_EXCEL_BODY_BYTES,
} = require('./serve-web.js');

// Deterministic mock Rust API (:3002 stand-in) using exact Rust response contracts
function startMockRustApi() {
  const tokens = {
    'tok-attendee-a': {
      id: 'att-a',
      userId: 'user-a',
      attendeeId: 'att-a',
      email: 'alice@example.com',
      role: 'attendee',
      activeEventId: 'evt-1',
      capabilities: { attendee: true, organiser: false, admin: false },
    },
    'tok-attendee-b': {
      id: 'att-b',
      userId: 'user-b',
      attendeeId: 'att-b',
      email: 'bob@example.com',
      role: 'attendee',
      activeEventId: 'evt-1',
      capabilities: { attendee: true, organiser: false, admin: false },
    },
    'tok-org-owner': {
      id: 'org-1',
      userId: 'user-org-1',
      organiserId: 'org-1',
      email: 'owner@example.com',
      role: 'organiser',
      capabilities: { attendee: true, organiser: true, admin: false },
    },
    'tok-org-other': {
      id: 'org-2',
      userId: 'user-org-2',
      organiserId: 'org-2',
      email: 'otherorg@example.com',
      role: 'organiser',
      capabilities: { attendee: true, organiser: true, admin: false },
    },
    'tok-admin': {
      id: 'adm-1',
      userId: 'user-adm-1',
      superAdminId: 'adm-1',
      email: 'admin@vims.events',
      role: 'super_admin',
      capabilities: { attendee: true, organiser: true, admin: true },
    },
  };

  const importedPayloads = [];

  const server = http.createServer((req, res) => {
    const auth = String(req.headers.authorization || '');
    const tok = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const user = tokens[tok];

    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };

    if (req.url === '/api/v1/auth/me' && req.method === 'GET') {
      if (tok === 'tok-suspended') return send(403, { message: 'Account is suspended' });
      if (!user) return send(401, { message: 'Invalid or expired token' });
      return send(200, user);
    }

    if (req.url === '/api/v1/attendees/me' && req.method === 'GET') {
      if (tok === 'tok-legacy-att') {
        return send(200, { id: 'legacy-att-9', email: 'legacy@example.com', event: { id: 'evt-1' } });
      }
      return send(401, { message: 'Unauthorized' });
    }

    if (req.url === '/api/v1/organiser/events/evt-1/members' && req.method === 'GET') {
      if (!user) return send(401, { message: 'Unauthorized' });
      if (user.organiserId === 'org-1' || user.capabilities.admin) return send(200, { data: [] });
      return send(403, { message: 'You do not own this event' });
    }

    if (req.url === '/api/v1/organiser/events/evt-1/members/import' && req.method === 'POST') {
      if (!user || (!user.capabilities.organiser && !user.capabilities.admin)) {
        return send(403, { message: 'Forbidden' });
      }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        importedPayloads.push(body);
        send(200, { ok: true, imported: (body.members || []).length });
      });
      return;
    }

    if (req.url === '/api/v1/chat/att-b/messages' && req.method === 'POST') {
      if (!user) return send(401, { message: 'Unauthorized' });
      req.resume();
      return send(200, { id: 'msg-1' });
    }

    if (req.url === '/api/v1/connections/request' && req.method === 'POST') {
      if (!user) return send(401, { message: 'Unauthorized' });
      req.resume();
      return send(200, { id: 'conn-1', status: 'PENDING' });
    }

    if (req.url === '/api/v1/connections/conn-1/respond' && req.method === 'PATCH') {
      if (!user) return send(401, { message: 'Unauthorized' });
      req.resume();
      return send(200, { id: 'conn-1', status: 'ACCEPTED' });
    }

    if (req.url === '/api/v1/connections' && req.method === 'GET') {
      if (!user) return send(401, { message: 'Unauthorized' });
      return send(200, { data: [{ id: 'conn-1', peerId: 'att-a', status: 'ACCEPTED' }] });
    }

    if (req.url === '/api/v1/admin/events/evt-1/approve' && req.method === 'POST') {
      if (!user || !user.capabilities.admin) return send(403, { message: 'Forbidden' });
      return send(200, { id: 'evt-1', status: 'PUBLISHED', name: 'Summit' });
    }

    if (req.url === '/api/v1/admin/events' && req.method === 'GET') {
      if (!user || !user.capabilities.admin) return send(403, { message: 'Forbidden' });
      return send(200, { data: [{ id: 'evt-1', organiserId: 'org-1', ownerUserId: 'user-org-1' }] });
    }

    if (req.url === '/api/v1/health') {
      return send(200, { status: 'ok' });
    }

    req.resume();
    return send(404, { message: 'Not found' });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port, importedPayloads });
    });
  });
}

function httpReq(port, method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function makeSub(id) {
  return {
    endpoint: `https://push.example.test/sub/${id}`,
    keys: {
      p256dh: `p256dh-key-material-${id}-1234567890`,
      auth: `auth-secret-${id}-1234567890`,
    },
  };
}

test('H-02 & H-03 comprehensive security regression suite', async (t) => {
  const mockApi = await startMockRustApi();
  const tmpPushDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vims-push-test-'));
  const deliveredPushes = [];

  const app = createVimsServer({
    apiHost: '127.0.0.1',
    apiPort: mockApi.port,
    pushDir: tmpPushDir,
    disableVapidInit: true,
    silent: true,
    envOverride: {
      APP_ENV: 'production',
      FRONTEND_URL: 'https://events.vimsenterprise.com',
      ALLOWED_ORIGINS: 'https://events.vimsenterprise.com,http://localhost:3003',
    },
    pushSender: async (entry, payload) => {
      deliveredPushes.push({
        endpoint: entry.subscription.endpoint,
        userId: entry.userId,
        role: entry.role,
        payload,
      });
    },
  });

  const webPort = await new Promise((resolve) => {
    app.server.listen(0, '127.0.0.1', () => resolve(app.server.address().port));
  });

  t.after(() => {
    app.server.close();
    mockApi.server.close();
    fs.rmSync(tmpPushDir, { recursive: true, force: true });
  });

  // ── H-02.1: Anonymous push subscribe / unsubscribe / test MUST return 401 ──
  await t.test('H-02: Anonymous push subscribe, unsubscribe, and test are rejected with 401', async () => {
    const rSub = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json' },
      JSON.stringify({ subscription: makeSub('anon'), userId: 'user-a', role: 'super_admin' }),
    );
    assert.equal(rSub.status, 401);

    const rUnsub = await httpReq(webPort, 'POST', '/api/v1/push/unsubscribe',
      { 'Content-Type': 'application/json' },
      JSON.stringify({ endpoint: 'https://push.example.test/sub/a' }),
    );
    assert.equal(rUnsub.status, 401);

    const rTest = await httpReq(webPort, 'POST', '/api/v1/push/test',
      { 'Content-Type': 'application/json' },
      JSON.stringify({ title: 'SPAM', body: 'Phishing link' }),
    );
    assert.equal(rTest.status, 401);

    const rSusp = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-suspended' },
      JSON.stringify({ subscription: makeSub('susp') }),
    );
    assert.equal(rSusp.status, 403);
    assert.equal(app.loadSubscriptions().length, 0);
  });

  // ── H-02.2: Forged client userId, email & role are completely ignored ──
  await t.test('H-02: Forged userId, email, and role in subscribe body are ignored; derived from Rust auth', async () => {
    const r = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      JSON.stringify({
        subscription: makeSub('alice'),
        userId: 'user-adm-1',
        email: 'admin@vims.events',
        role: 'super_admin',
        isSuperAdmin: true,
      }),
    );
    assert.equal(r.status, 200);
    const subs = app.loadSubscriptions();
    assert.equal(subs.length, 1);
    assert.equal(subs[0].userId, 'user-a');
    assert.equal(subs[0].email, 'alice@example.com');
    assert.equal(subs[0].role, 'attendee');
    assert.equal(subs[0].isSuperAdmin, false);
    assert.ok(subs[0].identityIds.includes('att-a'));
  });

  // ── H-02.3: Cross-user endpoint hijacking / unsubscribe blocked ──
  await t.test('H-02: User B cannot hijack or unsubscribe User A subscription endpoint', async () => {
    // Attacker B tries to overwrite Alice's endpoint with different p256dh key
    const rHijack = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-b' },
      JSON.stringify({
        subscription: {
          endpoint: makeSub('alice').endpoint,
          keys: { p256dh: 'attacker-different-key-material', auth: 'attacker-auth-secret' },
        },
      }),
    );
    assert.equal(rHijack.status, 409);

    // Attacker B tries to unsubscribe Alice's endpoint
    const rUnsub = await httpReq(webPort, 'POST', '/api/v1/push/unsubscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-b' },
      JSON.stringify({ endpoint: makeSub('alice').endpoint }),
    );
    assert.equal(rUnsub.status, 200);
    assert.equal(rUnsub.json.removed, 0);
    assert.equal(app.loadSubscriptions().length, 1);
  });

  // ── H-02.4: Push test restricted strictly to Super Admin ──
  await t.test('H-02: /api/v1/push/test restricted strictly to Super Admin (403 for attendee/organiser, 200 for admin)', async () => {
    const rAtt = await httpReq(webPort, 'POST', '/api/v1/push/test',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      JSON.stringify({ title: 'Test' }),
    );
    assert.equal(rAtt.status, 403);

    const rOrg = await httpReq(webPort, 'POST', '/api/v1/push/test',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-org-owner' },
      JSON.stringify({ title: 'Test' }),
    );
    assert.equal(rOrg.status, 403);

    // Subscribe Super Admin and verify test succeeds and targets admin only
    const rAdmSub = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
      JSON.stringify({ subscription: makeSub('admin') }),
    );
    assert.equal(rAdmSub.status, 200);

    deliveredPushes.length = 0;
    const rAdmTest = await httpReq(webPort, 'POST', '/api/v1/push/test',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
      JSON.stringify({ title: 'Admin Check', body: 'Verified' }),
    );
    assert.equal(rAdmTest.status, 200);
    assert.equal(deliveredPushes.length, 1);
    assert.equal(deliveredPushes[0].userId, 'user-adm-1');
  });

  // ── H-02.5: Private chat, connection accepted & admin approval have ZERO cross-user leakage ──
  await t.test('H-02: Private chat, connection acceptance & admin approval target exact recipient only (empty userId never leaks)', async () => {
    // Subscribe Bob, Owner Organiser, and Other Organiser
    for (const [tok, subId] of [
      ['tok-attendee-b', 'bob'],
      ['tok-org-owner', 'org-owner'],
      ['tok-org-other', 'org-other'],
    ]) {
      const r = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
        { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        JSON.stringify({ subscription: makeSub(subId) }),
      );
      assert.equal(r.status, 200);
    }

    // Inject a legacy corrupt entry with empty userId directly onto disk to ensure defense-in-depth ignores it
    const subsPath = path.join(tmpPushDir, 'subscriptions.json');
    const diskSubs = JSON.parse(fs.readFileSync(subsPath, 'utf8'));
    diskSubs.push({ subscription: makeSub('corrupt-empty'), userId: '', email: '', role: 'attendee' });
    fs.writeFileSync(subsPath, JSON.stringify(diskSubs, null, 2));

    // 1. Private chat from Alice to Bob (att-b) -> MUST reach ONLY Bob (never Alice, empty userId, org, admin)
    deliveredPushes.length = 0;
    const rChat = await httpReq(webPort, 'POST', '/api/v1/chat/att-b/messages',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      JSON.stringify({ body: 'Top secret deal terms' }),
    );
    assert.equal(rChat.status, 200);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(deliveredPushes.length, 1, `Expected 1 chat push, got ${deliveredPushes.length}`);
    assert.equal(deliveredPushes[0].userId, 'user-b');
    assert.equal(deliveredPushes[0].payload.body, 'Top secret deal terms');

    // 2. Connection acceptance by Bob -> resolves requester att-a -> MUST reach ONLY Alice
    deliveredPushes.length = 0;
    const rAcc = await httpReq(webPort, 'PATCH', '/api/v1/connections/conn-1/respond',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-b' },
      JSON.stringify({ action: 'accept' }),
    );
    assert.equal(rAcc.status, 200);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(deliveredPushes.length, 1, `Expected 1 connection-accepted push, got ${deliveredPushes.length}`);
    assert.equal(deliveredPushes[0].userId, 'user-a');

    // 3. Super Admin approves evt-1 -> MUST reach ONLY org-owner (NEVER org-other, NEVER attendees, NEVER empty userId)
    deliveredPushes.length = 0;
    const rApprove = await httpReq(webPort, 'POST', '/api/v1/admin/events/evt-1/approve',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
      JSON.stringify({}),
    );
    assert.equal(rApprove.status, 200);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(deliveredPushes.length, 1, `Expected 1 organiser approval push, got ${deliveredPushes.length}`);
    assert.equal(deliveredPushes[0].userId, 'user-org-1');
  });

  // ── H-03.1: Pre-auth Excel parsing blocked (401 unauth, 403 non-organiser, 403 non-owner) ──
  await t.test('H-03: Excel import authenticates and authorizes BEFORE reading/parsing', async () => {
    const junkBody = JSON.stringify({ filename: 'bomb.xlsx', base64: Buffer.from('NOT_A_ZIP').toString('base64') });

    const rAnon = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      { 'Content-Type': 'application/json' },
      junkBody,
    );
    assert.equal(rAnon.status, 401);

    const rAtt = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      junkBody,
    );
    assert.equal(rAtt.status, 403);

    const rOtherOrg = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-org-other' },
      junkBody,
    );
    assert.equal(rOtherOrg.status, 403);
  });

  // ── H-03.2: Oversized request bodies return HTTP 413 ──
  await t.test('H-03: Oversized JSON (push) and Excel payloads rejected with HTTP 413', async () => {
    const bigJson = '{"a":"' + 'x'.repeat(MAX_JSON_BODY_BYTES + 2048) + '"}';
    const rBigPush = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      bigJson,
    );
    assert.equal(rBigPush.status, 413);

    const bigExcel = JSON.stringify({
      filename: 'huge.csv',
      base64: 'A'.repeat(MAX_EXCEL_BODY_BYTES + 4096),
    });
    const rBigExcel = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-org-owner' },
      bigExcel,
    );
    assert.equal(rBigExcel.status, 413);
  });

  // ── H-03.3: Malformed JSON, corrupt Excel, bad file extension, malformed URL handled safely ──
  await t.test('H-03: Malformed JSON, corrupt xlsx, invalid extension, and malformed URL return 400 without crashing', async () => {
    const rBadJson = await httpReq(webPort, 'POST', '/api/v1/push/subscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      '{not-valid-json',
    );
    assert.equal(rBadJson.status, 400);

    const rBadExt = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-org-owner' },
      JSON.stringify({ filename: 'malware.exe', base64: Buffer.from('MZ').toString('base64') }),
    );
    assert.equal(rBadExt.status, 400);

    const rCorruptXlsx = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-org-owner' },
      JSON.stringify({ filename: 'broken.xlsx', base64: Buffer.from('corrupted zip bytes').toString('base64') }),
    );
    assert.equal(rCorruptXlsx.status, 400);

    const rBadUrl = await httpReq(webPort, 'GET', '/%E0%A4%A');
    assert.equal(rBadUrl.status, 400);

    // Server still responds cleanly after malformed requests
    const rHealth = await httpReq(webPort, 'GET', '/api/v1/health');
    assert.equal(rHealth.status, 200);
  });

  // ── H-03.4: Strict environment-based CORS (no wildcard *) ──
  await t.test('H-03: Wildcard CORS removed; evil cross-origin blocked; allowed origins reflected strictly', async () => {
    const rEvilPreflight = await httpReq(webPort, 'OPTIONS', '/api/v1/push/subscribe', {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'POST',
    });
    assert.equal(rEvilPreflight.status, 403);
    assert.equal(rEvilPreflight.headers['access-control-allow-origin'], undefined);

    const rEvilExcel = await httpReq(webPort, 'OPTIONS', '/api/v1/organiser/events/evt-1/members/import-excel', {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'POST',
    });
    assert.equal(rEvilExcel.status, 403);
    assert.equal(rEvilExcel.headers['access-control-allow-origin'], undefined);

    const rEvilGet = await httpReq(webPort, 'GET', '/api/v1/push/vapid-public-key', {
      Origin: 'https://evil.example',
    });
    assert.equal(rEvilGet.status, 200);
    assert.equal(rEvilGet.headers['access-control-allow-origin'], undefined);

    // Production mode rejects unlisted tunnel/localhost ports
    const rUnlistedProd = await httpReq(webPort, 'OPTIONS', '/api/v1/push/subscribe', {
      Origin: 'https://random.trycloudflare.com',
      'Access-Control-Request-Method': 'POST',
    });
    assert.equal(rUnlistedProd.status, 403);

    // Configured allowed origin succeeds with exact reflection (not *)
    const rGood = await httpReq(webPort, 'OPTIONS', '/api/v1/push/subscribe', {
      Origin: 'https://events.vimsenterprise.com',
      'Access-Control-Request-Method': 'POST',
    });
    assert.equal(rGood.status, 204);
    assert.equal(rGood.headers['access-control-allow-origin'], 'https://events.vimsenterprise.com');
    assert.equal(rGood.headers['access-control-allow-credentials'], 'true');
  });

  // ── Legitimate authenticated organiser CSV/Excel upload + self-unsubscribe ──
  await t.test('Legitimate authenticated organiser Excel/CSV import and attendee self-unsubscribe work', async () => {
    const csv = 'Full Name,Email,Phone,Company,Designation\nPriya Nair,priya@acme.com,9876543210,Acme Tech,CTO\n';
    const rImport = await httpReq(webPort, 'POST', '/api/v1/organiser/events/evt-1/members/import-excel',
      {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-org-owner',
        Origin: 'https://events.vimsenterprise.com',
      },
      JSON.stringify({ filename: 'participants.csv', base64: Buffer.from(csv, 'utf8').toString('base64') }),
    );
    assert.equal(rImport.status, 200);
    assert.equal(rImport.json.imported, 1);
    assert.equal(rImport.headers['access-control-allow-origin'], 'https://events.vimsenterprise.com');
    assert.equal(mockApi.importedPayloads[0].members[0].email, 'priya@acme.com');

    // Alice can cleanly unsubscribe her own device
    const rSelfUnsub = await httpReq(webPort, 'POST', '/api/v1/push/unsubscribe',
      { 'Content-Type': 'application/json', Authorization: 'Bearer tok-attendee-a' },
      JSON.stringify({ endpoint: makeSub('alice').endpoint }),
    );
    assert.equal(rSelfUnsub.status, 200);
    assert.equal(rSelfUnsub.json.removed, 1);
  });

  // ── M-01: HTTP Security Headers (API CSP, Flutter Web CSP, HSTS in prod HTTPS only, zero duplicates) ──
  await t.test('M-01: Security headers emitted cleanly without duplicates; HSTS only in HTTPS production', async () => {
    // 1. Push API response in production HTTPS (app configured with APP_ENV=production & https:// FRONTEND_URL)
    const rPush = await httpReq(webPort, 'GET', '/api/v1/push/vapid-public-key', {
      'x-forwarded-proto': 'https',
    });
    assert.equal(rPush.status, 200);
    assert.equal(rPush.headers['x-content-type-options'], 'nosniff');
    assert.equal(rPush.headers['x-frame-options'], 'DENY');
    assert.equal(rPush.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(rPush.headers['content-security-policy'], "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    assert.equal(rPush.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');
    assert.ok(String(rPush.headers['permissions-policy'] || '').includes('camera=(self)'));

    // 2. Flutter Web / Push SW JS response has Flutter-compatible CSP (no object/frame embedding)
    const rSw = await httpReq(webPort, 'GET', '/vims-push-sw.js');
    assert.equal(rSw.status, 200);
    assert.equal(rSw.headers['x-content-type-options'], 'nosniff');
    assert.equal(rSw.headers['x-frame-options'], 'DENY');
    assert.ok(String(rSw.headers['content-security-policy']).includes("object-src 'none'"));
    assert.ok(String(rSw.headers['content-security-policy']).includes("frame-ancestors 'none'"));
    assert.ok(String(rSw.headers['content-security-policy']).includes("'wasm-unsafe-eval'"));

    // 3. Proxied /api/v1/health response gets single security headers (never arrays/duplicates)
    const rHealth = await httpReq(webPort, 'GET', '/api/v1/health');
    assert.equal(rHealth.status, 200);
    assert.equal(typeof rHealth.headers['x-content-type-options'], 'string');
    assert.equal(typeof rHealth.headers['x-frame-options'], 'string');
    assert.equal(typeof rHealth.headers['content-security-policy'], 'string');

    // 4. Non-production HTTP instance MUST NOT emit Strict-Transport-Security
    const devDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vims-dev-hdrs-'));
    const devApp = createVimsServer({
      apiHost: '127.0.0.1',
      apiPort: mockApi.port,
      pushDir: devDir,
      disableVapidInit: true,
      silent: true,
      envOverride: { APP_ENV: 'development', FRONTEND_URL: 'http://localhost:3003' },
    });
    const devPort = await new Promise((resolve) => devApp.server.listen(0, '127.0.0.1', () => resolve(devApp.server.address().port)));
    try {
      const rDev = await httpReq(devPort, 'GET', '/api/v1/push/vapid-public-key');
      assert.equal(rDev.status, 200);
      assert.equal(rDev.headers['x-content-type-options'], 'nosniff');
      assert.equal(rDev.headers['strict-transport-security'], undefined);
    } finally {
      devApp.server.close();
      fs.rmSync(devDir, { recursive: true, force: true });
    }
  });

  // ── L-01 & L-02: Static Path Traversal, Sibling-Prefix Bypass, Dotfiles & APK Blocking ──
  await t.test('L-01 & L-02: Path traversal, encoded traversal, sibling-prefix bypass, dotfiles and .apk blocked with 403', async () => {
    // 1. Unit-level sibling-prefix & traversal checks on resolveSafeStaticPath
    const tmpParent = fs.mkdtempSync(path.join(os.tmpdir(), 'vims-static-l01-'));
    const webRoot = path.join(tmpParent, 'web');
    const siblingDir = path.join(tmpParent, 'web-secret');
    fs.mkdirSync(webRoot, { recursive: true });
    fs.mkdirSync(siblingDir, { recursive: true });
    fs.writeFileSync(path.join(webRoot, 'index.html'), '<html>OK</html>');
    fs.writeFileSync(path.join(siblingDir, 'secret.txt'), 'TOP_SECRET');
    try {
      assert.equal(resolveSafeStaticPath(webRoot, '/index.html').ok, true);
      assert.equal(resolveSafeStaticPath(webRoot, '/../web-secret/secret.txt').ok, false);
      assert.equal(resolveSafeStaticPath(webRoot, '/../../serve-web.js').ok, false);
      assert.equal(resolveSafeStaticPath(webRoot, '/%2e%2e/serve-web.js').ok, false);
      assert.equal(resolveSafeStaticPath(webRoot, '/..\\web-secret\\secret.txt').ok, false);
      assert.equal(resolveSafeStaticPath(webRoot, '/.env').ok, false);
      assert.equal(resolveSafeStaticPath(webRoot, '/vims-events.apk').ok, false);
      assert.equal(resolveSafeStaticPath(webRoot, '/index.html\0.png').ok, false);

      // 2. HTTP-level checks against live test server
      for (const badPath of [
        '/..%2f..%2fserve-web.js',
        '/%2e%2e%2fserve-web.js',
        '/%252e%252e%252fserve-web.js',
        '/..%5cserve-web.js',
        '/.env',
        '/vims-events.apk',
      ]) {
        const r = await httpReq(webPort, 'GET', badPath);
        assert.equal(r.status, 403, `Expected 403 for ${badPath}, got ${r.status}`);
      }
    } finally {
      fs.rmSync(tmpParent, { recursive: true, force: true });
    }
  });
});
