use maud::{html, Markup, PreEscaped, DOCTYPE};

pub enum PortalShell {
    Public,
    Attendee(&'static str),
    Organiser(&'static str),
    SuperAdmin(&'static str),
}

pub fn page_shell(title: &str, portal: PortalShell, content: Markup, page_script: &str) -> Markup {
    let is_attendee = matches!(portal, PortalShell::Attendee(_));
    let show_back = !matches!(portal, PortalShell::Public);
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
            body class="ios-canvas" {
                div class="phone-shell" {
                    header class="topbar ios-glass" {
                        a href=(if is_attendee { "/home" } else { "/" }) class="brand" {
                            img src="/assets/logo.png" alt="VIMS Events" class="brand-logo";
                            span class="brand-name" {
                                "VIMS " b { "Events" }
                                span class="live-dot" {}
                            }
                        }
                        div class="top-actions" {
                            @match portal {
                                PortalShell::Attendee(_) => {
                                    button type="button" class="icon-btn notif-btn" onclick="vimsToggleNotifications()" title="Notifications" aria-label="Notifications" {
                                        (svg_icon("alerts"))
                                        span id="notif-badge" class="notif-badge hidden" { "1" }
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

                    @if show_back {
                        button type="button" class="floating-back ios-glass-pill" onclick="window.history.length > 1 ? history.back() : (location.href = '/')" aria-label="Go back" title="Go back" {
                            (PreEscaped(r#"<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15.75 19.5L8.25 12l7.5-7.5"/></svg>"#))
                        }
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
    if name == "scan-animated" {
        return PreEscaped(
            r#"<span class="anim-scan-wrap"><svg class="nav-svg anim-qr" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"><path d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z"/><path d="M13.5 14.25h1.5v1.5h-1.5v-1.5zm3 0h3v1.5h-3v-1.5zm-3 3h3v1.5h-3v-1.5zm4.5 0h1.5v1.5H18v-1.5z"/></svg><svg class="nav-svg anim-card" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.75" y="5.25" width="18.5" height="13.5" rx="2.75"/><circle cx="8.25" cy="10.75" r="1.75"/><path d="M5.75 15.25c.65-1.15 1.6-1.7 2.5-1.7s1.85.55 2.5 1.7"/><path d="M13.25 10h5M13.25 13.5h3.5"/></svg></span>"#.to_string(),
        );
    }
    let path = match name {
        "home" => r#"<path d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25"/>"#,
        "user-plus" => r#"<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c0-3.2 2.7-5.2 6-5.2s6 2 6 5.2"/><path d="M18.5 8v6M15.5 11h6"/>"#,
        "connected" => r#"<path d="M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5zm6-10.125a1.875 1.875 0 11-3.75 0 1.875 1.875 0 013.75 0zm1.294 6.336a6.721 6.721 0 01-3.17.789 6.721 6.721 0 01-3.168-.789 3.376 3.376 0 016.338 0z"/>"#,
        "user" => r#"<path d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z"/>"#,
        "groups" => r#"<circle cx="9" cy="8.5" r="3"/><path d="M3.5 18.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="16.5" cy="9.5" r="2.2"/><path d="M16.5 14c2.2 0 4 1.4 4 4"/>"#,
        "alerts" => r#"<path d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"/>"#,
        "plus" => r#"<path d="M12 5v14M5 12h14"/>"#,
        "events" => r#"<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/>"#,
        "invites" => r#"<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>"#,
        "check" => r#"<circle cx="12" cy="12" r="9"/><path d="M8.5 12.2l2.4 2.4 4.8-5.2"/>"#,
        "audit" => r#"<path d="M6 4h9l4 4v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M9 12h6M9 16h4"/>"#,
        _ => r#"<circle cx="12" cy="12" r="6"/>"#,
    };
    PreEscaped(format!(
        r#"<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">{path}</svg>"#
    ))
}

struct NavTabDef {
    href: &'static str,
    label: &'static str,
    icon: &'static str,
    active: bool,
}

fn render_curved_liquid_nav(portal_key: &str, tabs: &[NavTabDef]) -> Markup {
    let active_idx = tabs.iter().position(|t| t.active).unwrap_or(0);
    let active_tab = &tabs[active_idx];
    let count = tabs.len();
    let cell_pct = 100.0 / (count as f64);

    html! {
        nav class="curved-nav-root" aria-label="Primary navigation" {
            div id="vims-curved-nav" class="curved-nav-box" data-portal=(portal_key) data-active=(active_idx) data-count=(count) {
                svg id="curved-nav-svg" class="curved-nav-svg" aria-hidden="true" {
                    path id="curved-nav-path" fill="#0A1628" d="" {}
                }

                @for (i, tab) in tabs.iter().enumerate() {
                    a href=(tab.href)
                      class=(if tab.active { "cnav-tab is-active" } else { "cnav-tab" })
                      data-idx=(i)
                      data-label=(tab.label)
                      aria-label=(tab.label)
                      style=(format!("left:{:.4}%;width:{:.4}%;", (i as f64) * cell_pct, cell_pct)) {
                        span class="cnav-icon" { (svg_icon(tab.icon)) }
                    }
                }

                div id="cnav-active-label" class="cnav-active-label" {
                    @if active_tab.icon == "scan-animated" {
                        span class="label-cycle-wrap" {
                            span class="lbl-qr" { "QR" }
                            span class="lbl-scan" { "SCAN" }
                        }
                    } @else {
                        span { (active_tab.label) }
                    }
                }

                a id="cnav-orb" href=(active_tab.href) class="cnav-orb" aria-label=(active_tab.label) {
                    (svg_icon(active_tab.icon))
                }
            }
            div class="curved-nav-safe" {}
        }
    }
}

fn bottom_nav(portal: &PortalShell) -> Markup {
    match portal {
        PortalShell::Public => html! {},
        PortalShell::Attendee(active) => render_curved_liquid_nav(
            "attendee",
            &[
                NavTabDef { href: "/home", label: "Home", icon: "home", active: *active == "home" },
                NavTabDef { href: "/directory", label: "Connect", icon: "user-plus", active: *active == "directory" },
                NavTabDef { href: "/scan", label: "Scan QR", icon: "scan-animated", active: *active == "scan" },
                NavTabDef { href: "/connections", label: "Connected", icon: "connected", active: *active == "connections" },
                NavTabDef { href: "/profile", label: "Profile", icon: "user", active: *active == "profile" || *active == "card" },
            ],
        ),
        PortalShell::Organiser(active) => render_curved_liquid_nav(
            "organiser",
            &[
                NavTabDef { href: "/dashboard", label: "Home", icon: "home", active: *active == "dashboard" },
                NavTabDef { href: "/organiser/alerts", label: "Alerts", icon: "alerts", active: *active == "alerts" },
                NavTabDef { href: "/organiser/events/new", label: "Create", icon: "plus", active: *active == "create" },
                NavTabDef { href: "/organiser/events", label: "Events", icon: "events", active: *active == "events" },
                NavTabDef { href: "/organiser/invitations", label: "Invites", icon: "invites", active: *active == "invitations" },
            ],
        ),
        PortalShell::SuperAdmin(active) => render_curved_liquid_nav(
            "admin",
            &[
                NavTabDef { href: "/admin/overview", label: "Overview", icon: "home", active: *active == "overview" },
                NavTabDef { href: "/admin/events", label: "Approvals", icon: "check", active: *active == "events" },
                NavTabDef { href: "/admin/organisers", label: "Organisers", icon: "groups", active: *active == "organisers" },
                NavTabDef { href: "/admin/audit", label: "Audit", icon: "audit", active: *active == "audit" },
            ],
        ),
    }
}

const APP_CSS: &str = r#"
:root {
  --bg: #F7F4EE;
  --surface: #FFFFFF;
  --surface-soft: #F7F4EE;
  --border: rgba(217, 206, 184, 0.85);
  --text: #0A1628;
  --muted: #5C6B82;
  --navy: #0E1F3D;
  --gold: #9A6B3F;
  --sand: #E6DEC8;
  --teal: #0D9488;
  --danger: #BE123C;
}
html.dark {
  --bg: #050911;
  --surface: #111F36;
  --surface-soft: rgba(255, 255, 255, 0.04);
  --border: rgba(212, 180, 131, 0.22);
  --text: #F5F0E6;
  --muted: #94A3B8;
  --gold: #D4B483;
  --teal: #5EEAD4;
}
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Inter", sans-serif;
  color: var(--text);
  min-height: 100vh;
  display: flex;
  justify-content: center;
}
.ios-canvas {
  background-color: #F7F4EE;
  background-image:
    radial-gradient(at 15% 6%, rgba(14, 31, 61, 0.05) 0px, transparent 40%),
    radial-gradient(at 88% 12%, rgba(212, 180, 131, 0.10) 0px, transparent 42%);
}
html.dark .ios-canvas {
  background-color: #050911;
  background-image:
    radial-gradient(at 16% 8%, rgba(27, 59, 122, 0.18) 0px, transparent 44%),
    radial-gradient(at 85% 14%, rgba(212, 180, 131, 0.08) 0px, transparent 38%);
}
.phone-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 430px;
  min-height: 100vh;
  background: var(--bg);
  overflow-x: clip;
}
@media (min-width: 520px) {
  .phone-shell {
    margin: 14px 0;
    min-height: calc(100vh - 28px);
    border-radius: 34px;
    border: 1px solid #DFD7C4;
    box-shadow: 0 24px 70px -18px rgba(10, 22, 40, 0.35);
  }
  html.dark .phone-shell {
    border-color: rgba(212, 180, 131, 0.25);
    box-shadow: 0 24px 70px -14px rgba(0, 0, 0, 0.72);
  }
  .topbar { border-top-left-radius: 34px; border-top-right-radius: 34px; }
}
.ios-glass {
  background: linear-gradient(180deg, #FFFFFF 0%, #FDFCF9 100%);
  border: 1px solid rgba(217, 206, 184, 0.78);
  box-shadow: 0 1px 2px rgba(10, 22, 40, 0.04), 0 10px 26px -16px rgba(10, 22, 40, 0.14);
}
html.dark .ios-glass {
  background: linear-gradient(180deg, #13223B 0%, #0E1A2F 100%);
  border: 1px solid rgba(212, 180, 131, 0.2);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 14px 32px -14px rgba(0, 0, 0, 0.62);
}
.ios-glass-pill {
  background: rgba(255, 255, 255, 0.90);
  backdrop-filter: blur(14px) saturate(150%);
  -webkit-backdrop-filter: blur(14px) saturate(150%);
  border: 1px solid rgba(223, 215, 196, 0.9);
  box-shadow: 0 4px 14px -4px rgba(10, 22, 40, 0.14);
}
html.dark .ios-glass-pill {
  background: rgba(20, 34, 58, 0.92);
  border: 1px solid rgba(212, 180, 131, 0.24);
  color: #F5F0E6;
  box-shadow: 0 6px 18px -4px rgba(0, 0, 0, 0.45);
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 56px;
  padding: 0 16px;
  background: rgba(247, 244, 238, 0.88) !important;
  backdrop-filter: blur(16px) saturate(150%);
  -webkit-backdrop-filter: blur(16px) saturate(150%);
  border-top: none; border-left: none; border-right: none;
  border-bottom: 1px solid rgba(223, 215, 196, 0.85);
}
html.dark .topbar {
  background: rgba(10, 22, 40, 0.86) !important;
  border-bottom: 1px solid rgba(212, 180, 131, 0.16);
}
.brand { display: flex; align-items: center; gap: 9px; text-decoration: none; color: var(--text); font-weight: 800; font-size: 14.5px; letter-spacing: -0.02em; }
.brand-logo { width: 32px; height: 32px; border-radius: 9px; object-fit: contain; display: block; }
.brand-name { display: inline-flex; align-items: center; gap: 5px; }
.brand-name b { color: var(--teal); font-weight: 800; }
.live-dot { width: 6px; height: 6px; border-radius: 999px; background: #0F766E; display: inline-block; }
.top-actions { display: flex; gap: 8px; }
.icon-btn {
  position: relative;
  width: 38px; height: 38px; border-radius: 12px;
  border: 1px solid transparent; background: transparent;
  color: var(--text); display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; text-decoration: none; font-size: 16px;
  transition: background 0.18s ease, transform 0.15s ease;
}
.icon-btn:hover { background: rgba(14, 31, 61, 0.06); }
html.dark .icon-btn:hover { background: rgba(255, 255, 255, 0.08); }
.icon-btn:active { transform: scale(0.92); }
.icon-btn .nav-svg { width: 20px; height: 20px; }
.notif-badge {
  position: absolute; top: 5px; right: 5px;
  min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px;
  background: #BE123C; color: #FFFFFF; font-size: 9px; font-weight: 800;
  display: inline-flex; align-items: center; justify-content: center;
}
.notif-drawer {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  width: calc(100% - 24px); max-width: 402px; max-height: 62vh; overflow-y: auto;
  z-index: 60; padding: 14px; border-radius: 22px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(22px) saturate(170%);
  border: 1px solid var(--border);
  box-shadow: 0 20px 44px rgba(10, 22, 40, 0.28);
}
html.dark .notif-drawer {
  background: rgba(14, 26, 47, 0.96);
  box-shadow: 0 20px 44px rgba(0, 0, 0, 0.65);
}
.content { flex: 1; padding: 16px 16px 116px; display: flex; flex-direction: column; gap: 16px; }
.card {
  background: linear-gradient(180deg, #FFFFFF 0%, #FDFCF9 100%);
  border: 1px solid rgba(217, 206, 184, 0.78);
  border-radius: 24px;
  padding: 16px;
  box-shadow: 0 1px 2px rgba(10, 22, 40, 0.04), 0 10px 26px -16px rgba(10, 22, 40, 0.14);
}
html.dark .card {
  background: linear-gradient(180deg, #13223B 0%, #0E1A2F 100%);
  border: 1px solid rgba(212, 180, 131, 0.20);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 14px 32px -14px rgba(0, 0, 0, 0.62);
}
.hero-card, .vims-hero {
  background: linear-gradient(135deg, #0A1628 0%, #102446 58%, #0C3542 100%);
  color: #FFFFFF;
  border: 1px solid rgba(230, 222, 200, 0.22);
  border-radius: 26px;
  padding: 20px;
  box-shadow: 0 16px 34px -12px rgba(10, 22, 40, 0.42);
}
.card h2, .hero-card h2 { margin: 0 0 6px; font-size: 16px; font-weight: 800; letter-spacing: -0.02em; }
.card h3 { margin: 0 0 8px; font-size: 14px; font-weight: 800; letter-spacing: -0.01em; }
.muted { color: var(--muted); font-size: 12px; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }

/* Signature 2x2 Home Metric Cards (matching original 118px enterprise cards) */
.metric-card {
  display: flex; flex-direction: column; justify-content: space-between;
  height: 118px; padding: 16px; border-radius: 20px;
  text-decoration: none; color: var(--text); text-align: left;
  cursor: pointer; transition: transform 0.14s ease;
}
.metric-card:active { transform: scale(0.98); }
.metric-top { display: flex; align-items: center; justify-content: space-between; width: 100%; }
.metric-lbl { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: var(--gold); }
.metric-ico {
  width: 28px; height: 28px; border-radius: 9px;
  display: inline-flex; align-items: center; justify-content: center;
}
.metric-ico.teal { background: rgba(13, 148, 136, 0.14); color: var(--teal); }
.metric-ico.gold { background: rgba(212, 180, 131, 0.22); color: var(--gold); }
.metric-ico.navy { background: rgba(14, 31, 61, 0.10); color: #0E1F3D; }
html.dark .metric-ico.navy { background: rgba(255, 255, 255, 0.10); color: #E6DEC8; }
.metric-bot { display: flex; align-items: flex-end; justify-content: space-between; width: 100%; }
.metric-num { font-size: 30px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; }
.metric-cta { font-size: 11px; font-weight: 700; color: var(--teal); }

.stat-box {
  background: var(--surface-soft); border: 1px solid var(--border);
  border-radius: 16px; padding: 12px; text-align: center;
}
.stat-box .num { font-size: 20px; font-weight: 900; color: var(--gold); font-variant-numeric: tabular-nums; }
.stat-box .lbl { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); margin-top: 2px; }
.avatar-circle {
  width: 40px; height: 40px; border-radius: 999px; flex-shrink: 0;
  background: #0E1F3D; color: #E6DEC8; border: 1px solid rgba(212, 180, 131, 0.35);
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 12px; font-weight: 800; letter-spacing: 0.02em;
}
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  width: 100%; border: none; border-radius: 14px; padding: 12px 14px;
  font-size: 13px; font-weight: 800; cursor: pointer; text-decoration: none;
  transition: transform .12s ease, opacity .15s ease;
}
.btn:active { transform: scale(.98); }
.btn:disabled { opacity: .55; cursor: not-allowed; }
.btn-primary { background: linear-gradient(135deg, #1B3B7A, #0E1F3D); color: #F7F4EE; border: 1px solid rgba(212,180,131,.35); }
.btn-teal { background: #0D9488; color: #FFFFFF; }
.btn-gold { background: linear-gradient(135deg, #F2EBDA 0%, #E6DEC8 45%, #C69B6D 100%); color: #0A1628; }
.btn-outline { background: var(--surface-soft); color: var(--text); border: 1px solid var(--border); }
.btn-danger { background: rgba(190,18,60,.12); color: #F43F5E; border: 1px solid rgba(190,18,60,.35); }
.field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
.field label { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding-left: 2px; }
.input, textarea, select {
  width: 100%; border-radius: 12px; border: 1px solid var(--border);
  background: var(--surface-soft); color: var(--text);
  padding: 10px 12px; font-size: 13px; outline: none;
}
.input:focus, textarea:focus, select:focus { border-color: #0D9488; }
.pill {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 3px 9px; border-radius: 999px;
  font-size: 10px; font-weight: 800; letter-spacing: .04em;
}
.pill-live { background: rgba(16,185,129,.15); color: #059669; border: 1px solid rgba(16,185,129,.35); }
html.dark .pill-live { color: #6EE7B7; }
.pill-gold { background: rgba(212,180,131,.20); color: #9A6B3F; border: 1px solid rgba(212,180,131,.40); }
html.dark .pill-gold { color: #E6DEC8; }
.pill-warn { background: rgba(245,158,11,.18); color: #D97706; border: 1px solid rgba(245,158,11,.4); }
html.dark .pill-warn { color: #FBBF24; }
.pill-red { background: rgba(220,38,38,.18); color: #DC2626; border: 1px solid rgba(220,38,38,.4); }
html.dark .pill-red { color: #FCA5A5; }
.list-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px; border-radius: 16px; background: var(--surface-soft);
  border: 1px solid var(--border);
}
.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; border-radius: 16px; background: #EFE9DC; }
html.dark .tabs { background: rgba(255, 255, 255, 0.08); }
.tab-btn { border: none; border-radius: 12px; padding: 9px; font-size: 12px; font-weight: 800; background: transparent; color: var(--muted); cursor: pointer; transition: all 0.18s ease; }
.tab-btn.active { background: #0E1F3D; color: #F7F4EE; box-shadow: 0 2px 8px rgba(10, 22, 40, 0.25); }
.alert-err { padding: 10px 12px; border-radius: 14px; background: rgba(190,18,60,.12); border: 1px solid rgba(190,18,60,.35); color: #F43F5E; font-size: 12px; font-weight: 700; }
.hidden { display: none !important; }

/* Floating Back Button (exact original bottom-24 left-4) */
.floating-back {
  position: fixed;
  bottom: calc(96px + env(safe-area-inset-bottom));
  left: 16px;
  z-index: 42;
  width: 40px; height: 40px; border-radius: 999px;
  display: flex; align-items: center; justify-content: center;
  color: var(--text); cursor: pointer;
}
@media (min-width: 520px) {
  .floating-back { left: calc(50% - 199px); }
}

/* ── EXACT ORIGINAL VIMS CURVED-DIP LIQUID NAVBAR ── */
.curved-nav-root {
  position: fixed;
  bottom: 0; left: 0; right: 0;
  z-index: 50;
  pointer-events: none;
}
.curved-nav-box {
  position: relative;
  margin: 0 auto;
  width: 100%;
  max-width: 430px;
  height: 92px; /* OVERHANG 28 + BAR_HEIGHT 64 */
  pointer-events: auto;
  user-select: none;
}
.curved-nav-svg {
  position: absolute;
  inset: 0;
  display: block;
  overflow: visible;
  filter: drop-shadow(0 -6px 18px rgba(10, 22, 40, 0.28));
}
.curved-nav-safe {
  margin: 0 auto;
  width: 100%;
  max-width: 430px;
  background: #0A1628;
  height: env(safe-area-inset-bottom);
}
.cnav-tab {
  position: absolute;
  top: 28px;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  transition: opacity 0.16s ease;
}
.cnav-tab.is-active { opacity: 0; pointer-events: none; }
.cnav-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #94A3B8;
  transition: color 0.18s ease;
}
.cnav-tab:hover .cnav-icon { color: #E6DEC8; }
.nav-svg { width: 21px; height: 21px; }
.cnav-active-label {
  position: absolute;
  top: 67px;
  transform: translateX(-50%);
  pointer-events: none;
  text-align: center;
  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #E6DEC8;
  white-space: nowrap;
}
.cnav-orb {
  position: absolute;
  transform: translateX(-50%);
  width: 50px;
  height: 50px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #0A1628;
  text-decoration: none;
  background: linear-gradient(135deg, #F2EBDA 0%, #E6DEC8 45%, #C69B6D 100%);
  box-shadow: 0 0 0 2px rgba(230, 222, 200, 0.30), 0 8px 22px -2px rgba(198, 155, 109, 0.55), 0 4px 10px rgba(10, 22, 40, 0.35);
}

/* Exact AnimatedScanIcon: QR <-> Visiting Card 3D Flip every 2.4s */
.anim-scan-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
}
.anim-scan-wrap svg {
  position: absolute;
  inset: 0;
  width: 21px;
  height: 21px;
}
.anim-qr { animation: vimsFlipA 4.8s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
.anim-card { animation: vimsFlipB 4.8s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
.label-cycle-wrap {
  position: relative;
  display: inline-block;
  min-width: 34px;
  height: 11px;
}
.lbl-qr, .lbl-scan {
  position: absolute;
  left: 0; right: 0; top: 0;
}
.lbl-qr { animation: vimsFlipA 4.8s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
.lbl-scan { animation: vimsFlipB 4.8s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
@keyframes vimsFlipA {
  0%, 42% { opacity: 1; transform: scale(1) rotateY(0deg); }
  50%, 92% { opacity: 0; transform: scale(0.76) rotateY(75deg); }
  100% { opacity: 1; transform: scale(1) rotateY(0deg); }
}
@keyframes vimsFlipB {
  0%, 42% { opacity: 0; transform: scale(0.76) rotateY(-75deg); }
  50%, 92% { opacity: 1; transform: scale(1) rotateY(0deg); }
  100% { opacity: 0; transform: scale(0.76) rotateY(-75deg); }
}

/* ── 3D FLIP BUSINESS CARD + 3 SIGNATURE FINISHES (Navy, Ivory, Obsidian) ── */
.finish-swatch {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 11px; border-radius: 999px; font-size: 11px; font-weight: 800;
  border: 1px solid var(--border); background: var(--surface); color: var(--text); cursor: pointer;
}
.finish-swatch.active { border-color: #0D9488; box-shadow: 0 0 0 2px rgba(13,148,136,.22); }
.swatch-dot { width: 12px; height: 12px; border-radius: 999px; display: inline-block; border: 1.5px solid #D4B483; }

.flip-scene { perspective: 1150px; width: 100%; cursor: pointer; }
.flip-card {
  position: relative; width: 100%; min-height: 256px;
  transform-style: preserve-3d;
  transition: transform 0.68s cubic-bezier(0.22, 1, 0.36, 1);
}
.flip-card.flipped { transform: rotateY(180deg); }
.flip-face {
  position: absolute; inset: 0;
  backface-visibility: hidden; -webkit-backface-visibility: hidden;
  border-radius: 26px; padding: 20px;
  display: flex; flex-direction: column; justify-content: space-between;
  box-shadow: 0 18px 38px -12px rgba(6, 14, 28, 0.50);
  overflow: hidden;
}
.flip-face.finish-navy {
  background: radial-gradient(at 88% 8%, rgba(212,180,131,0.28) 0px, transparent 48%),
              radial-gradient(at 10% 94%, rgba(94,234,212,0.14) 0px, transparent 44%),
              linear-gradient(135deg, #0A1628 0%, #102446 55%, #081222 100%);
  border: 1px solid rgba(212, 180, 131, 0.38);
  color: #FFFFFF;
}
.flip-face.finish-ivory {
  background: radial-gradient(at 90% 10%, rgba(154,107,63,0.14) 0px, transparent 50%),
              radial-gradient(at 12% 92%, rgba(13,148,136,0.08) 0px, transparent 45%),
              linear-gradient(135deg, #FBF9F4 0%, #F4EFE4 55%, #EAE2D0 100%);
  border: 1px solid #C8B99B;
  color: #0A1628;
}
.flip-face.finish-obsidian {
  background: radial-gradient(at 88% 8%, rgba(212,180,131,0.22) 0px, transparent 48%),
              linear-gradient(135deg, #060911 0%, #121926 55%, #05080F 100%);
  border: 1px solid rgba(212, 180, 131, 0.48);
  color: #F7F4EE;
}
.finish-ivory .card-sub { color: #1B3B7A !important; }
.finish-ivory .card-meta { color: rgba(14, 31, 61, 0.72) !important; }
.finish-ivory .card-div { border-color: rgba(14, 31, 61, 0.14) !important; }
.finish-ivory .flip-hint { color: #9A6B3F !important; }
.flip-back {
  transform: rotateY(180deg);
  align-items: center; justify-content: center; text-align: center; gap: 10px;
}
.flip-hint {
  font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em;
  color: #D4B483; display: inline-flex; align-items: center; gap: 4px;
}
.settings-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px 14px; border-radius: 16px;
  background: var(--surface-soft); border: 1px solid var(--border);
}
.toast {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  max-width: 390px; width: calc(100% - 28px); z-index: 70;
  background: #0E1F3D; color: #F7F4EE; border: 1px solid #D4B483;
  padding: 11px 14px; border-radius: 14px; font-size: 12px; font-weight: 700;
  box-shadow: 0 12px 30px rgba(0,0,0,.35); text-align: center;
}
.qr-box {
  background: #FFFFFF; padding: 12px; border-radius: 18px;
  display: flex; flex-direction: column; align-items: center; gap: 6px;
}
.qr-box img { width: 150px; height: 150px; }
.stack { display: flex; flex-direction: column; gap: 12px; }
.row { display: flex; align-items: center; gap: 8px; }
.space-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
"#;

const COMMON_JS: &str = r#"
(function(){
  const savedTheme = localStorage.getItem('vims_theme') || 'dark';
  document.documentElement.classList.toggle('dark', savedTheme === 'dark');
})();

// Exact Original VIMS Curved-Dip LiquidNavBar Geometry & Spring Animation
(function initCurvedLiquidNav(){
  const box = document.getElementById('vims-curved-nav');
  if (!box) return;
  const svg = document.getElementById('curved-nav-svg');
  const pathEl = document.getElementById('curved-nav-path');
  const orb = document.getElementById('cnav-orb');
  const lbl = document.getElementById('cnav-active-label');
  const tabs = Array.from(box.querySelectorAll('.cnav-tab'));

  const OVERHANG = 28, BAR_HEIGHT = 64, CIRCLE_RADIUS = 25, GAP = 7, SHOULDER = 18, DURATION_MS = 500;
  const TOTAL_H = OVERHANG + BAR_HEIGHT;
  const count = Number(box.dataset.count) || tabs.length || 5;
  const activeIdx = Number(box.dataset.active) || 0;
  const storeKey = 'vims_cnav_prev_' + (box.dataset.portal || 'default');

  const clamp01 = v => Math.max(0, Math.min(1, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutBack = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const easeInOutCubic = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  function buildDipPath(w, h, dipX, top, r, sh) {
    const half = r + sh, depth = r;
    const corner = Math.min(18, Math.max(0, dipX - half - 4));
    const rightCorner = Math.min(18, Math.max(0, w - (dipX + half) - 4));
    const x0 = Math.max(corner, dipX - half);
    const x1 = Math.min(w - rightCorner, dipX + half);
    const c1x = dipX - half + sh * 0.9;
    const c2x = dipX - r * 0.95;
    const c3x = dipX + r * 0.95;
    const c4x = dipX + half - sh * 0.9;
    return [
      `M 0 ${top + corner}`,
      corner > 0 ? `Q 0 ${top}, ${corner} ${top}` : `L 0 ${top}`,
      `L ${x0} ${top}`,
      `C ${c1x} ${top}, ${c2x} ${top + depth}, ${dipX} ${top + depth}`,
      `C ${c3x} ${top + depth}, ${c4x} ${top}, ${x1} ${top}`,
      `L ${w - rightCorner} ${top}`,
      rightCorner > 0 ? `Q ${w} ${top}, ${w} ${top + rightCorner}` : `L ${w} ${top}`,
      `L ${w} ${h}`,
      `L 0 ${h}`,
      'Z'
    ].join(' ');
  }

  let curCircle = activeIdx, curDip = activeIdx, curSink = 0;

  function draw() {
    const w = Math.max(280, Math.round(box.clientWidth || 430));
    svg.setAttribute('width', w);
    svg.setAttribute('height', TOTAL_H);
    svg.setAttribute('viewBox', `0 0 ${w} ${TOTAL_H}`);
    const dipX = ((curDip + 0.5) / count) * w;
    pathEl.setAttribute('d', buildDipPath(w, TOTAL_H, dipX, OVERHANG, CIRCLE_RADIUS + GAP, SHOULDER));
    const cellPct = 100 / count;
    orb.style.left = ((curCircle + 0.5) * cellPct) + '%';
    orb.style.top = (OVERHANG + 4 + curSink - CIRCLE_RADIUS) + 'px';
    lbl.style.left = ((curDip + 0.5) * cellPct) + '%';
  }

  function animateFromTo(fromIdx, toIdx) {
    const start = performance.now();
    function tick(now) {
      const t = clamp01((now - start) / DURATION_MS);
      curCircle = lerp(fromIdx, toIdx, easeOutBack(clamp01(t / 0.85)));
      curDip = lerp(fromIdx, toIdx, easeInOutCubic(clamp01((t - 0.1) / 0.9)));
      curSink = Math.sin(Math.PI * t) * 9;
      draw();
      if (t < 1) requestAnimationFrame(tick);
      else { curCircle = toIdx; curDip = toIdx; curSink = 0; draw(); }
    }
    requestAnimationFrame(tick);
  }

  const prev = sessionStorage.getItem(storeKey);
  if (prev !== null && Number(prev) !== activeIdx && Number(prev) >= 0 && Number(prev) < count) {
    curCircle = Number(prev);
    curDip = Number(prev);
    draw();
    animateFromTo(Number(prev), activeIdx);
  } else {
    draw();
  }
  sessionStorage.setItem(storeKey, String(activeIdx));

  tabs.forEach((t, idx) => {
    t.addEventListener('pointerdown', () => sessionStorage.setItem(storeKey, String(activeIdx)));
  });

  window.addEventListener('resize', draw);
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
  const badge = document.getElementById('notif-badge');
  if (badge) badge.classList.add('hidden');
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
      '<div class="list-row"><div><span class="pill pill-live" style="margin-bottom:4px;">' + n.tag + '</span><div><b>' + n.title + '</b></div><div class="muted">' + n.body + '</div></div></div>'
    ).join('');
  } catch {
    box.innerHTML = '<p class="muted" style="margin:4px 0;">Could not load notifications.</p>';
  }
}

(async function checkNotifBadge() {
  const badge = document.getElementById('notif-badge');
  if (!badge || !vimsToken()) return;
  try {
    const hist = await vimsApi('/attendees/me/history');
    const n = (hist.liveAnnouncements || []).length;
    if (n > 0) {
      badge.textContent = n > 9 ? '9+' : String(n);
      badge.classList.remove('hidden');
    }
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
