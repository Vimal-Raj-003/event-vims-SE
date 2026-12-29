use maud::{html, Markup, PreEscaped, DOCTYPE};

pub enum PortalShell {
    Public,
    Attendee(&'static str),
    Organiser(&'static str),
    SuperAdmin(&'static str),
}

pub fn page_shell(title: &str, portal: PortalShell, content: Markup, page_script: &str) -> Markup {
    html! {
        (DOCTYPE)
        html lang="en" class="dark" {
            head {
                meta charset="utf-8";
                meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover";
                title { (title) " · VIMS Events (Rust)" }
                style {
                    (PreEscaped(APP_CSS))
                }
            }
            body {
                div class="app-frame" {
                    header class="topbar" {
                        a href="/" class="brand" {
                            span class="brand-mark" { "V" }
                            span class="brand-name" { "VIMS " b { "Events" } }
                            span class="rust-pill" { "RUST" }
                        }
                        div class="top-actions" {
                            button type="button" class="icon-btn" onclick="vimsToggleTheme()" title="Toggle Theme" { "◐" }
                            @match portal {
                                PortalShell::Organiser(_) => {
                                    a href="/organiser/account" class="icon-btn" title="Profile & Card" { "👤" }
                                }
                                PortalShell::Attendee(_) => {
                                    a href="/card" class="icon-btn" title="My Business Card" { "🪪" }
                                }
                                _ => {}
                            }
                        }
                    }

                    main class="content" {
                        (content)
                    }

                    (bottom_nav(&portal))
                }

                div id="vims-toast" class="toast hidden" {}

                script {
                    (PreEscaped(COMMON_JS))
                }
                @if !page_script.is_empty() {
                    script {
                        (PreEscaped(page_script))
                    }
                }
            }
        }
    }
}

fn bottom_nav(portal: &PortalShell) -> Markup {
    match portal {
        PortalShell::Public => html! {},
        PortalShell::Attendee(active) => html! {
            nav class="bottom-nav" {
                a href="/home" class=(nav_cls(*active == "home")) { span { "⌂" } small { "Home" } }
                a href="/card" class=(nav_cls(*active == "card")) { span { "🪪" } small { "Card" } }
                a href="/scan" class="nav-center" { span class="pulse-orb" { "⊞" } small { "SCAN" } }
                a href="/directory" class=(nav_cls(*active == "directory")) { span { "◎" } small { "Groups" } }
                a href="/connections" class=(nav_cls(*active == "connections")) { span { "👥" } small { "People" } }
            }
        },
        PortalShell::Organiser(active) => html! {
            nav class="bottom-nav" {
                a href="/dashboard" class=(nav_cls(*active == "dashboard")) { span { "⌂" } small { "Home" } }
                a href="/organiser/alerts" class=(nav_cls(*active == "alerts")) { span { "🔔" } small { "Alerts" } }
                a href="/organiser/events/new" class="nav-center" { span class="pulse-orb" { "+" } small { "CREATE" } }
                a href="/organiser/events" class=(nav_cls(*active == "events")) { span { "▦" } small { "Events" } }
                a href="/organiser/invitations" class=(nav_cls(*active == "invitations")) { span { "✦" } small { "Invites" } }
            }
        },
        PortalShell::SuperAdmin(active) => html! {
            nav class="bottom-nav" {
                a href="/admin/overview" class=(nav_cls(*active == "overview")) { span { "⌂" } small { "Overview" } }
                a href="/admin/events" class=(nav_cls(*active == "events")) { span { "✓" } small { "Approvals" } }
                a href="/admin/organisers" class=(nav_cls(*active == "organisers")) { span { "👥" } small { "Organisers" } }
                a href="/admin/audit" class=(nav_cls(*active == "audit")) { span { "▤" } small { "Audit" } }
            }
        },
    }
}

fn nav_cls(active: bool) -> &'static str {
    if active { "nav-item active" } else { "nav-item" }
}

const APP_CSS: &str = r#"
:root {
  --bg: #F7F4EE;
  --surface: #FFFFFF;
  --surface-soft: #FBF9F5;
  --border: #E2DAC8;
  --text: #0E1F3D;
  --muted: #5C6B82;
  --navy: #0E1F3D;
  --gold: #D4B483;
  --teal: #0D9488;
  --danger: #DC2626;
}
html.dark {
  --bg: #07101F;
  --surface: #0D1A30;
  --surface-soft: #11223E;
  --border: rgba(212, 180, 131, 0.22);
  --text: #F7F4EE;
  --muted: #9FB0C9;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
}
.app-frame {
  max-width: 430px;
  margin: 0 auto;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--bg);
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--border);
}
.brand { display: flex; align-items: center; gap: 8px; text-decoration: none; color: var(--text); font-weight: 800; font-size: 15px; }
.brand-mark {
  width: 28px; height: 28px; border-radius: 9px;
  background: linear-gradient(135deg, #0E1F3D, #1B3B7A);
  color: #D4B483; display: inline-flex; align-items: center; justify-content: center;
  font-weight: 900; font-size: 14px; border: 1px solid rgba(212,180,131,.4);
}
.brand-name b { color: var(--teal); }
.rust-pill {
  font-size: 9px; font-weight: 800; letter-spacing: .08em;
  padding: 2px 6px; border-radius: 999px;
  background: rgba(212,180,131,.18); color: var(--gold); border: 1px solid rgba(212,180,131,.4);
}
.top-actions { display: flex; gap: 8px; }
.icon-btn {
  width: 34px; height: 34px; border-radius: 12px;
  border: 1px solid var(--border); background: var(--surface-soft);
  color: var(--text); display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; text-decoration: none; font-size: 14px;
}
.content { flex: 1; padding: 14px 14px 96px; display: flex; flex-direction: column; gap: 14px; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 22px;
  padding: 16px;
  box-shadow: 0 8px 24px rgba(7, 16, 31, 0.10);
}
.hero-card {
  background: linear-gradient(135deg, #0E1F3D 0%, #16305E 65%, #0D3D4A 100%);
  color: #F7F4EE;
  border: 1px solid rgba(212,180,131,.35);
  border-radius: 24px;
  padding: 18px;
}
.card h2, .hero-card h2 { margin: 0 0 6px; font-size: 16px; font-weight: 800; }
.card h3 { margin: 0 0 8px; font-size: 14px; font-weight: 800; }
.muted { color: var(--muted); font-size: 12px; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.stat-box {
  background: var(--surface-soft); border: 1px solid var(--border);
  border-radius: 16px; padding: 12px; text-align: center;
}
.stat-box .num { font-size: 20px; font-weight: 900; color: var(--gold); font-variant-numeric: tabular-nums; }
.stat-box .lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); margin-top: 2px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: 100%; border: none; border-radius: 14px; padding: 12px 14px;
  font-size: 13px; font-weight: 800; cursor: pointer; text-decoration: none;
  transition: transform .12s ease, opacity .15s ease;
}
.btn:active { transform: scale(.98); }
.btn:disabled { opacity: .55; cursor: not-allowed; }
.btn-primary { background: linear-gradient(135deg, #1B3B7A, #0E1F3D); color: #F7F4EE; border: 1px solid rgba(212,180,131,.35); }
.btn-teal { background: var(--teal); color: #FFFFFF; }
.btn-gold { background: linear-gradient(135deg, #D4B483, #B79259); color: #0A1628; }
.btn-outline { background: var(--surface-soft); color: var(--text); border: 1px solid var(--border); }
.btn-danger { background: rgba(220,38,38,.12); color: #F87171; border: 1px solid rgba(220,38,38,.35); }
.field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
.field label { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding-left: 2px; }
.input, textarea, select {
  width: 100%; border-radius: 12px; border: 1px solid var(--border);
  background: var(--surface-soft); color: var(--text);
  padding: 10px 12px; font-size: 13px; outline: none;
}
.input:focus, textarea:focus, select:focus { border-color: var(--gold); }
.pill {
  display: inline-block; padding: 3px 9px; border-radius: 999px;
  font-size: 10px; font-weight: 800; letter-spacing: .04em;
}
.pill-live { background: rgba(13,148,136,.18); color: #5EEAD4; border: 1px solid rgba(13,148,136,.4); }
.pill-gold { background: rgba(212,180,131,.18); color: #D4B483; border: 1px solid rgba(212,180,131,.4); }
.pill-warn { background: rgba(245,158,11,.18); color: #FBBF24; border: 1px solid rgba(245,158,11,.4); }
.pill-red { background: rgba(220,38,38,.18); color: #FCA5A5; border: 1px solid rgba(220,38,38,.4); }
.list-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px; border-radius: 16px; background: var(--surface-soft);
  border: 1px solid var(--border); margin-top: 8px;
}
.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; border-radius: 14px; background: var(--surface-soft); border: 1px solid var(--border); }
.tab-btn { border: none; border-radius: 10px; padding: 9px; font-size: 12px; font-weight: 800; background: transparent; color: var(--muted); cursor: pointer; }
.tab-btn.active { background: #0E1F3D; color: #F7F4EE; }
.alert-err { padding: 10px 12px; border-radius: 14px; background: rgba(220,38,38,.12); border: 1px solid rgba(220,38,38,.35); color: #FCA5A5; font-size: 12px; font-weight: 700; }
.hidden { display: none !important; }
.bottom-nav {
  position: fixed; bottom: 0; left: 50%; transform: translateX(-50%);
  width: 100%; max-width: 430px; z-index: 30;
  display: flex; align-items: center; justify-content: space-around;
  padding: 8px 6px calc(10px + env(safe-area-inset-bottom));
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(18px);
  border-top: 1px solid var(--border);
}
.nav-item {
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  text-decoration: none; color: var(--muted); font-size: 18px; min-width: 56px;
}
.nav-item small { font-size: 10px; font-weight: 700; }
.nav-item.active { color: var(--gold); }
.nav-center {
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  text-decoration: none; color: var(--gold); margin-top: -22px;
}
.pulse-orb {
  width: 52px; height: 52px; border-radius: 999px;
  background: linear-gradient(135deg, #F3E5C8, #D4B483);
  color: #0A1628; font-size: 24px; font-weight: 900;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 0 0 6px rgba(212,180,131,.18), 0 8px 20px rgba(0,0,0,.35);
  animation: vimsPulse 2.4s infinite ease-in-out;
}
.nav-center small { font-size: 9px; font-weight: 900; letter-spacing: .06em; }
@keyframes vimsPulse {
  0%, 100% { transform: scale(1); box-shadow: 0 0 0 5px rgba(212,180,131,.18); }
  50% { transform: scale(1.06); box-shadow: 0 0 0 10px rgba(212,180,131,.28); }
}
.toast {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  max-width: 390px; width: calc(100% - 28px); z-index: 60;
  background: #0E1F3D; color: #F7F4EE; border: 1px solid #D4B483;
  padding: 11px 14px; border-radius: 14px; font-size: 12px; font-weight: 700;
  box-shadow: 0 12px 30px rgba(0,0,0,.35); text-align: center;
}
.qr-box {
  background: #FFFFFF; padding: 14px; border-radius: 18px;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.qr-box img { width: 210px; height: 210px; }
.stack { display: flex; flex-direction: column; gap: 10px; }
.row { display: flex; align-items: center; gap: 8px; }
.space-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
"#;

const COMMON_JS: &str = r#"
(function(){
  const savedTheme = localStorage.getItem('vims_theme') || 'dark';
  document.documentElement.classList.toggle('dark', savedTheme === 'dark');
})();
function vimsToggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('vims_theme', isDark ? 'dark' : 'light');
}
function vimsToast(msg) {
  const el = document.getElementById('vims-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}
function vimsToken(roleKey) {
  return localStorage.getItem(roleKey || 'vims_rust_token') || '';
}
function vimsSetSession(token, user, role) {
  localStorage.setItem('vims_rust_token', token);
  localStorage.setItem('vims_rust_role', role);
  localStorage.setItem('vims_rust_user', JSON.stringify(user || {}));
}
async function vimsApi(path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  const tok = vimsToken();
  if (tok && !headers['Authorization']) headers['Authorization'] = 'Bearer ' + tok;
  if (!(opts.body instanceof FormData) && opts.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch('/api/v1' + path, Object.assign({}, opts, { headers }));
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || ('HTTP ' + res.status));
    return data;
  }
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res;
}
function vimsConnectWs(onMsg) {
  try {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const ws = new WebSocket(proto + location.host + '/ws');
    ws.onmessage = (ev) => {
      try { onMsg(JSON.parse(ev.data)); } catch {}
    };
    return ws;
  } catch { return null; }
}
"#;
