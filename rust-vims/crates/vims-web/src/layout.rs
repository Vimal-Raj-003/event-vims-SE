use maud::{html, Markup, PreEscaped, DOCTYPE};

pub enum PortalShell {
    Public,
    Attendee(&'static str),
    Organiser(&'static str),
    SuperAdmin(&'static str),
}

pub fn page_shell(title: &str, portal: PortalShell, content: Markup, page_script: &str) -> Markup {
    let is_attendee = matches!(portal, PortalShell::Attendee(_));
    html! {
        (DOCTYPE)
        html lang="en" class="dark" {
            head {
                meta charset="utf-8";
                meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover";
                title { (title) " · VIMS Events" }
                link rel="icon" type="image/png" href="/assets/logo.png";
                style {
                    (PreEscaped(APP_CSS))
                }
            }
            body {
                div class="app-frame" {
                    header class="topbar" {
                        a href=(if is_attendee { "/home" } else { "/" }) class="brand" {
                            img src="/assets/logo.png" alt="VIMS Events" class="brand-logo";
                            span class="brand-name" { "VIMS " b { "Events" } }
                        }
                        div class="top-actions" {
                            @match portal {
                                PortalShell::Attendee(_) => {
                                    button type="button" class="icon-btn notif-btn" onclick="vimsToggleNotifications()" title="Notifications" aria-label="Notifications" {
                                        (svg_icon("alerts"))
                                        span id="notif-dot" class="notif-dot hidden" {}
                                    }
                                }
                                PortalShell::Organiser(_) => {
                                    button type="button" class="icon-btn" onclick="vimsToggleTheme()" title="Toggle Theme" { "◐" }
                                    a href="/organiser/account" class="icon-btn" title="Profile" { (svg_icon("user")) }
                                }
                                _ => {
                                    button type="button" class="icon-btn" onclick="vimsToggleTheme()" title="Toggle Theme" { "◐" }
                                }
                            }
                        }
                    }

                    @if is_attendee {
                        div id="notif-drawer" class="notif-drawer hidden" {
                            div class="space-between" style="margin-bottom:8px;" {
                                b style="font-size:14px;" { "Notifications" }
                                button type="button" class="btn btn-outline" style="width:auto;padding:4px 10px;font-size:11px;" onclick="vimsToggleNotifications(false)" { "Close" }
                            }
                            div id="notif-items" class="stack" {
                                p class="muted" style="margin:4px 0;" { "Loading notifications…" }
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

fn svg_icon(name: &str) -> Markup {
    let path = match name {
        "home" => r#"<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/>"#,
        "user-plus" => r#"<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c0-3.2 2.7-5.2 6-5.2s6 2 6 5.2"/><path d="M18.5 8v6M15.5 11h6"/>"#,
        "qr" => r#"<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2"/><path d="M14 14h2.5v2.5H14zM18 14h2.5v2.5M14 18.5h2.5M18 18.5h2.5v2H18"/>"#,
        "scan" => r#"<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M6.5 12h11"/>"#,
        "connected" => r#"<circle cx="8.5" cy="8.5" r="3"/><path d="M3 18.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M15.5 12l2 2 4-4.2"/>"#,
        "user" => r#"<circle cx="12" cy="8.5" r="3.5"/><path d="M4.5 19.5c0-3.5 3.3-5.8 7.5-5.8s7.5 2.3 7.5 5.8"/>"#,
        "groups" => r#"<circle cx="9" cy="8.5" r="3"/><path d="M3.5 18.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="16.5" cy="9.5" r="2.2"/><path d="M16.5 14c2.2 0 4 1.4 4 4"/>"#,
        "alerts" => r#"<path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 15 18 9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>"#,
        "plus" => r#"<path d="M12 5v14M5 12h14"/>"#,
        "events" => r#"<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/>"#,
        "invites" => r#"<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>"#,
        "check" => r#"<circle cx="12" cy="12" r="9"/><path d="M8.5 12.2l2.4 2.4 4.8-5.2"/>"#,
        "audit" => r#"<path d="M6 4h9l4 4v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M9 12h6M9 16h4"/>"#,
        _ => r#"<circle cx="12" cy="12" r="6"/>"#,
    };
    PreEscaped(format!(
        r#"<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">{path}</svg>"#
    ))
}

fn bottom_nav(portal: &PortalShell) -> Markup {
    match portal {
        PortalShell::Public => html! {},
        PortalShell::Attendee(active) => html! {
            div class="liquid-dock-wrap" {
                nav class="liquid-nav" id="vims-liquid-nav" data-portal="attendee" {
                    div class="liquid-lens" id="liquid-lens" aria-hidden="true" {}
                    a href="/home" class=(nav_cls(*active == "home")) data-idx="0" { (svg_icon("home")) small { "Home" } }
                    a href="/directory" class=(nav_cls(*active == "directory")) data-idx="1" { (svg_icon("user-plus")) small { "Connect" } }
                    a href="/scan" class=(center_cls(*active == "scan")) data-idx="2" {
                        span class="liquid-orb orb-animated" {
                            span class="orb-icon-a" { (svg_icon("qr")) }
                            span class="orb-icon-b" { (svg_icon("scan")) }
                        }
                        small class="orb-label-cycle" {
                            span class="orb-lbl-a" { "QR" }
                            span class="orb-lbl-b" { "SCAN" }
                        }
                    }
                    a href="/connections" class=(nav_cls(*active == "connections")) data-idx="3" { (svg_icon("connected")) small { "Connected" } }
                    a href="/profile" class=(nav_cls(*active == "profile" || *active == "card")) data-idx="4" { (svg_icon("user")) small { "Profile" } }
                }
            }
        },
        PortalShell::Organiser(active) => html! {
            div class="liquid-dock-wrap" {
                nav class="liquid-nav" id="vims-liquid-nav" data-portal="organiser" {
                    div class="liquid-lens" id="liquid-lens" aria-hidden="true" {}
                    a href="/dashboard" class=(nav_cls(*active == "dashboard")) data-idx="0" { (svg_icon("home")) small { "Home" } }
                    a href="/organiser/alerts" class=(nav_cls(*active == "alerts")) data-idx="1" { (svg_icon("alerts")) small { "Alerts" } }
                    a href="/organiser/events/new" class=(center_cls(*active == "create")) data-idx="2" { span class="liquid-orb" { (svg_icon("plus")) } small { "Create" } }
                    a href="/organiser/events" class=(nav_cls(*active == "events")) data-idx="3" { (svg_icon("events")) small { "Events" } }
                    a href="/organiser/invitations" class=(nav_cls(*active == "invitations")) data-idx="4" { (svg_icon("invites")) small { "Invites" } }
                }
            }
        },
        PortalShell::SuperAdmin(active) => html! {
            div class="liquid-dock-wrap" {
                nav class="liquid-nav liquid-nav-4" id="vims-liquid-nav" data-portal="admin" {
                    div class="liquid-lens" id="liquid-lens" aria-hidden="true" {}
                    a href="/admin/overview" class=(nav_cls(*active == "overview")) data-idx="0" { (svg_icon("home")) small { "Overview" } }
                    a href="/admin/events" class=(nav_cls(*active == "events")) data-idx="1" { (svg_icon("check")) small { "Approvals" } }
                    a href="/admin/organisers" class=(nav_cls(*active == "organisers")) data-idx="2" { (svg_icon("groups")) small { "Organisers" } }
                    a href="/admin/audit" class=(nav_cls(*active == "audit")) data-idx="3" { (svg_icon("audit")) small { "Audit" } }
                }
            }
        },
    }
}

fn nav_cls(active: bool) -> &'static str {
    if active { "nav-item active" } else { "nav-item" }
}

fn center_cls(active: bool) -> &'static str {
    if active { "nav-item nav-center active" } else { "nav-item nav-center" }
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
.brand { display: flex; align-items: center; gap: 9px; text-decoration: none; color: var(--text); font-weight: 800; font-size: 16px; letter-spacing: -0.01em; }
.brand-logo {
  width: 32px; height: 32px; border-radius: 9px; object-fit: contain;
  display: block;
}
.brand-name b { color: var(--teal); }
.top-actions { display: flex; gap: 8px; }
.icon-btn {
  position: relative;
  width: 38px; height: 38px; border-radius: 999px;
  border: 1px solid var(--border); background: var(--surface-soft);
  color: var(--text); display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; text-decoration: none; font-size: 15px;
  transition: transform 0.16s ease, border-color 0.2s ease;
}
.icon-btn:active { transform: scale(0.92); }
.icon-btn .nav-svg { width: 19px; height: 19px; }
.notif-dot {
  position: absolute; top: 8px; right: 9px;
  width: 8px; height: 8px; border-radius: 999px;
  background: #14B8A6; box-shadow: 0 0 0 2px var(--surface);
}
.notif-drawer {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  width: calc(100% - 24px); max-width: 402px; max-height: 62vh; overflow-y: auto;
  z-index: 50; padding: 14px; border-radius: 22px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  border: 1px solid var(--border);
  box-shadow: 0 20px 44px rgba(3, 8, 20, 0.45);
}
/* ── 3D FLIP BUSINESS CARD ── */
.flip-scene {
  perspective: 1100px;
  width: 100%;
  cursor: pointer;
}
.flip-card {
  position: relative;
  width: 100%;
  min-height: 248px;
  transform-style: preserve-3d;
  transition: transform 0.68s cubic-bezier(0.22, 1, 0.36, 1);
}
.flip-card.flipped {
  transform: rotateY(180deg);
}
.flip-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  border-radius: 24px;
  padding: 20px;
  background: linear-gradient(135deg, #0E1F3D 0%, #152D57 60%, #0D3A47 100%);
  color: #F7F4EE;
  border: 1px solid rgba(212, 180, 131, 0.42);
  box-shadow: 0 18px 38px -10px rgba(6, 14, 28, 0.55), inset 0 1px 1px rgba(255,255,255,0.22);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.flip-back {
  transform: rotateY(180deg);
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
}
.flip-hint {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #D4B483;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  opacity: 0.92;
}
.settings-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px 14px; border-radius: 16px;
  background: var(--surface-soft); border: 1px solid var(--border);
}
.content { flex: 1; padding: 14px 14px 116px; display: flex; flex-direction: column; gap: 14px; }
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
/* ── LIQUID GLASS FLOATING NAVBAR ── */
.liquid-dock-wrap {
  position: fixed;
  bottom: calc(12px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  width: calc(100% - 22px);
  max-width: 406px;
  z-index: 40;
  pointer-events: none;
}
.liquid-nav {
  pointer-events: auto;
  position: relative;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  align-items: center;
  padding: 6px;
  border-radius: 999px;
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.78) 0%,
    rgba(247, 244, 238, 0.62) 100%
  );
  backdrop-filter: blur(28px) saturate(195%);
  -webkit-backdrop-filter: blur(28px) saturate(195%);
  border: 1px solid rgba(255, 255, 255, 0.75);
  box-shadow:
    inset 0 1.5px 1px rgba(255, 255, 255, 0.92),
    inset 0 -1px 2px rgba(14, 31, 61, 0.08),
    0 16px 38px -8px rgba(10, 22, 40, 0.24),
    0 4px 12px rgba(10, 22, 40, 0.10);
  overflow: visible;
}
.liquid-nav-4 {
  grid-template-columns: repeat(4, 1fr);
}
html.dark .liquid-nav {
  background: linear-gradient(
    180deg,
    rgba(20, 38, 68, 0.66) 0%,
    rgba(9, 19, 36, 0.78) 100%
  );
  border: 1px solid rgba(212, 180, 131, 0.28);
  box-shadow:
    inset 0 1.5px 1px rgba(255, 255, 255, 0.26),
    inset 0 -1.5px 3px rgba(0, 0, 0, 0.45),
    0 20px 44px -8px rgba(2, 6, 16, 0.72),
    0 0 0 1px rgba(255, 255, 255, 0.06);
}
.liquid-nav::before {
  content: "";
  position: absolute;
  inset: 1px 14px auto 14px;
  height: 44%;
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 100%);
  pointer-events: none;
  z-index: 0;
}
html.dark .liquid-nav::before {
  background: linear-gradient(180deg, rgba(255,255,255,0.13) 0%, rgba(255,255,255,0) 100%);
}
.liquid-lens {
  position: absolute;
  top: 3px;
  bottom: 7px;
  left: 0;
  width: 68px;
  border-radius: 999px;
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.96) 0%,
    rgba(236, 228, 212, 0.78) 100%
  );
  border: 1px solid rgba(212, 180, 131, 0.62);
  box-shadow:
    inset 0 1.5px 2px rgba(255, 255, 255, 0.98),
    inset 0 -2px 4px rgba(14, 31, 61, 0.08),
    0 10px 22px rgba(14, 31, 61, 0.18);
  transition: transform 0.44s cubic-bezier(0.32, 1.38, 0.52, 1), width 0.44s cubic-bezier(0.32, 1.38, 0.52, 1), opacity 0.25s ease;
  pointer-events: none;
  z-index: 1;
  opacity: 0;
}
html.dark .liquid-lens {
  background: linear-gradient(
    180deg,
    rgba(212, 180, 131, 0.32) 0%,
    rgba(13, 148, 136, 0.22) 100%
  );
  border: 1px solid rgba(212, 180, 131, 0.55);
  box-shadow:
    inset 0 1.5px 2px rgba(255, 255, 255, 0.38),
    inset 0 -2px 6px rgba(13, 148, 136, 0.25),
    0 10px 24px rgba(0, 0, 0, 0.42);
}
.liquid-lens.morphing {
  filter: blur(0.4px);
}
.nav-item {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 8px 4px;
  border-radius: 999px;
  text-decoration: none;
  color: var(--muted);
  transition: color 0.24s ease, transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1);
  user-select: none;
}
.nav-item:active {
  transform: scale(0.90);
}
.nav-svg {
  width: 20px;
  height: 20px;
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.nav-item small {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1;
}
.nav-item.active:not(.nav-center) {
  color: var(--navy);
  transform: translateY(-4px) scale(1.06);
}
html.dark .nav-item.active:not(.nav-center) {
  color: #F6E9CE;
}
.nav-item.active:not(.nav-center) .nav-svg {
  transform: translateY(-1px) scale(1.1);
}
.nav-center {
  padding: 4px 2px 6px;
}
.liquid-orb {
  position: relative;
  width: 46px;
  height: 46px;
  margin-top: -15px;
  border-radius: 999px;
  background: linear-gradient(145deg, #F6E9CE 0%, #D4B483 58%, #AE884E 100%);
  color: #0A1628;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid rgba(255, 255, 255, 0.78);
  box-shadow:
    inset 0 2px 3px rgba(255, 255, 255, 0.88),
    inset 0 -3px 6px rgba(10, 22, 40, 0.22),
    0 8px 22px rgba(212, 180, 131, 0.48),
    0 2px 8px rgba(0, 0, 0, 0.28);
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.3s ease;
  overflow: hidden;
}
.liquid-orb.orb-animated {
  animation: orbFloat 3.6s ease-in-out infinite;
}
.orb-icon-a, .orb-icon-b {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.orb-icon-a { animation: orbSwapA 4.4s ease-in-out infinite; }
.orb-icon-b { animation: orbSwapB 4.4s ease-in-out infinite; }
.orb-label-cycle {
  position: relative;
  display: inline-block;
  height: 11px;
  min-width: 34px;
  text-align: center;
  overflow: hidden;
}
.orb-lbl-a, .orb-lbl-b {
  position: absolute;
  left: 0; right: 0; top: 0;
  text-align: center;
}
.orb-lbl-a { animation: orbSwapA 4.4s ease-in-out infinite; }
.orb-lbl-b { animation: orbSwapB 4.4s ease-in-out infinite; }
@keyframes orbSwapA {
  0%, 40% { opacity: 1; transform: translateY(0) scale(1); }
  48%, 92% { opacity: 0; transform: translateY(-10px) scale(0.8); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes orbSwapB {
  0%, 40% { opacity: 0; transform: translateY(10px) scale(0.8); }
  48%, 92% { opacity: 1; transform: translateY(0) scale(1); }
  100% { opacity: 0; transform: translateY(10px) scale(0.8); }
}
@keyframes orbFloat {
  0%, 100% { box-shadow: inset 0 2px 3px rgba(255,255,255,0.88), 0 0 0 0 rgba(212,180,131,0.36), 0 8px 22px rgba(212,180,131,0.45); }
  50% { box-shadow: inset 0 2px 3px rgba(255,255,255,0.88), 0 0 0 6px rgba(212,180,131,0.16), 0 12px 26px rgba(212,180,131,0.60); }
}
.liquid-orb .nav-svg {
  width: 21px;
  height: 21px;
  stroke-width: 2.25;
}
.nav-center.active .liquid-orb {
  transform: translateY(-4px) scale(1.1);
  box-shadow:
    inset 0 2px 3px rgba(255, 255, 255, 0.92),
    0 0 0 5px rgba(13, 148, 136, 0.28),
    0 12px 26px rgba(212, 180, 131, 0.62);
}
.nav-center small {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: var(--navy);
}
html.dark .nav-center small {
  color: var(--gold);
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

(function initLiquidNav(){
  const nav = document.getElementById('vims-liquid-nav');
  const lens = document.getElementById('liquid-lens');
  if (!nav || !lens) return;
  const portal = nav.dataset.portal || 'default';
  const key = 'vims_liquid_prev_' + portal;
  const items = Array.from(nav.querySelectorAll('.nav-item'));
  const active = nav.querySelector('.nav-item.active');

  function placeLens(target, instant) {
    if (!target || target.classList.contains('nav-center')) {
      lens.style.opacity = '0';
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const left = r.left - navRect.left;
    const width = r.width;
    if (instant) {
      const prevTrans = lens.style.transition;
      lens.style.transition = 'none';
      lens.style.width = width + 'px';
      lens.style.transform = 'translateX(' + left + 'px)';
      lens.style.opacity = '1';
      void lens.offsetWidth;
      lens.style.transition = prevTrans;
    } else {
      lens.classList.add('morphing');
      lens.style.width = width + 'px';
      lens.style.transform = 'translateX(' + left + 'px)';
      lens.style.opacity = '1';
      clearTimeout(window.__lensTimer);
      window.__lensTimer = setTimeout(() => lens.classList.remove('morphing'), 420);
    }
  }

  // Smoothly glide from previously tapped tab to current active tab across page loads!
  const prevIdx = sessionStorage.getItem(key);
  if (prevIdx !== null && items[Number(prevIdx)] && items[Number(prevIdx)] !== active) {
    placeLens(items[Number(prevIdx)], true);
    requestAnimationFrame(() => requestAnimationFrame(() => placeLens(active, false)));
  } else {
    placeLens(active, true);
  }

  items.forEach((item, idx) => {
    item.addEventListener('pointerdown', () => {
      sessionStorage.setItem(key, String(idx));
      if (!item.classList.contains('nav-center')) placeLens(item, false);
    });
  });

  window.addEventListener('resize', () => placeLens(nav.querySelector('.nav-item.active'), true));
})();
function vimsToggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('vims_theme', isDark ? 'dark' : 'light');
  const lbl = document.getElementById('theme-mode-label');
  if (lbl) lbl.textContent = isDark ? 'Dark Mode' : 'Light Mode';
}
async function vimsToggleNotifications(force) {
  const drawer = document.getElementById('notif-drawer');
  if (!drawer) return;
  const open = typeof force === 'boolean' ? force : drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden', !open);
  if (!open) return;
  const dot = document.getElementById('notif-dot');
  if (dot) dot.classList.add('hidden');
  const box = document.getElementById('notif-items');
  if (!vimsToken()) {
    box.innerHTML = '<p class="muted" style="margin:4px 0;">Check in to an event to view notifications.</p>';
    return;
  }
  try {
    const [notifs, hist] = await Promise.all([
      vimsApi('/notifications').catch(() => ({ data: [] })),
      vimsApi('/attendees/me/history').catch(() => ({ liveAnnouncements: [] })),
    ]);
    const list = [
      ...(hist.liveAnnouncements || []).map(a => ({ title: a.title, body: a.body, tag: 'LIVE ALERT' })),
      ...(notifs.data || []).map(n => ({ title: n.title || 'Update', body: n.body || '', tag: 'NOTICE' })),
    ];
    if (!list.length) {
      box.innerHTML = '<p class="muted" style="margin:4px 0;">You are all caught up — no notifications yet.</p>';
      return;
    }
    box.innerHTML = list.map(n =>
      '<div class="list-row" style="margin-top:0;"><div><span class="pill pill-live" style="margin-bottom:4px;">' + n.tag + '</span><div><b>' + n.title + '</b></div><div class="muted">' + n.body + '</div></div></div>'
    ).join('');
  } catch {
    box.innerHTML = '<p class="muted" style="margin:4px 0;">Could not load notifications.</p>';
  }
}
(async function checkNotifBadge() {
  const dot = document.getElementById('notif-dot');
  if (!dot || !vimsToken()) return;
  try {
    const hist = await vimsApi('/attendees/me/history');
    if ((hist.liveAnnouncements || []).length > 0) dot.classList.remove('hidden');
  } catch {}
})();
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
