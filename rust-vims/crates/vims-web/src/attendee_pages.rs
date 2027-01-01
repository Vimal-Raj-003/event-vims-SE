use axum::{extract::Path, routing::get, Router};
use maud::{html, Markup};

use crate::layout::{page_shell, PortalShell};

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/e/{slug}", get(event_checkin_page))
        .route("/home", get(attendee_home_page))
        .route("/scan", get(attendee_scan_page))
        .route("/connections", get(attendee_connections_page))
        .route("/directory", get(attendee_directory_page))
        .route("/profile", get(attendee_profile_page))
        .route("/card", get(attendee_profile_page))
}

async fn event_checkin_page(Path(slug): Path<String>) -> Markup {
    let body = html! {
        div id="event-hero" class="hero-card" {
            span class="pill pill-live" { "LIVE EVENT CHECK-IN" }
            h2 id="ev-name" style="margin-top:8px;font-size:20px;" { "Loading event…" }
            p id="ev-meta" class="muted" style="color:#CBD5E1;margin:4px 0 0;" { "" }
        }

        div id="step-identify" class="card stack" {
            h3 { "Enter Email or Mobile Number" }
            div class="field" {
                label { "Email or Mobile" }
                input id="ident-input" class="input" type="text" placeholder="e.g. attendee@test.com or 9876500001";
            }
            button type="button" class="btn btn-gold" onclick="checkRegistration()" { "Continue →" }
            div id="checkin-err" class="alert-err hidden" {}
        }

        div id="step-otp" class="card stack hidden" {
            h3 { "Verify OTP" }
            p id="otp-hint" class="muted" style="margin:0;" {}
            div class="field" {
                label { "6-Digit OTP" }
                input id="otp-input" class="input" type="text" inputmode="numeric" placeholder="Enter OTP";
            }
            button type="button" class="btn btn-teal" onclick="verifyOtp()" { "Verify & Continue →" }
        }

        div id="step-business-connect" class="card stack hidden" {
            h3 { "Business Details & Connect" }
            p class="muted" style="margin:0;" { "You're already registered for this event! Fill your business details and choose who to connect with." }
            div class="grid-2" {
                div class="field" { label { "Company" } input id="bc-company" class="input" placeholder="e.g. Acme Tech"; }
                div class="field" { label { "Designation" } input id="bc-desig" class="input" placeholder="e.g. Founder"; }
            }
            div class="grid-2" {
                div class="field" { label { "Industry" } input id="bc-industry" class="input" placeholder="e.g. Software"; }
                div class="field" { label { "City" } input id="bc-city" class="input" placeholder="e.g. Chennai"; }
            }
            label class="row" style="font-size:12px;font-weight:700;" {
                input id="bc-connect-all" type="checkbox" checked onchange="toggleCategoryBox('bc')";
                span { "Connect with all business members in this event (Default)" }
            }
            div id="bc-cat-wrap" class="field hidden" {
                label { "Want to specify a category? Select Industry / Category" }
                select id="bc-category" class="input" {
                    option value="" { "Select specific category…" }
                    option value="Software" { "Software & IT" }
                    option value="Manufacturing" { "Manufacturing" }
                    option value="Finance" { "Finance & Fintech" }
                    option value="Healthcare" { "Healthcare" }
                    option value="Real Estate" { "Real Estate" }
                    option value="Consulting" { "Consulting" }
                    option value="Retail" { "Retail & E-Commerce" }
                    option value="Education" { "Education" }
                    option value="Marketing" { "Marketing & Media" }
                    option value="Startup" { "Startups & Founders" }
                }
            }
            button type="button" class="btn btn-gold" onclick="submitBusinessConnect()" { "Connect & Enter Event →" }
        }

        div id="step-walkin" class="card stack hidden" {
            h3 { "Event Registration & Business Details" }
            p class="muted" style="margin:0;" { "New to this event? Register, add your business details & connect with event members." }
            div class="grid-2" {
                div class="field" { label { "First Name" } input id="wi-fname" class="input" placeholder="e.g. Priya"; }
                div class="field" { label { "Last Name" } input id="wi-lname" class="input" placeholder="e.g. Sharma"; }
            }
            div class="grid-2" {
                div class="field" { label { "Email" } input id="wi-email" class="input" type="email" placeholder="e.g. priya@acme.com"; }
                div class="field" { label { "Phone" } input id="wi-phone" class="input" type="tel" placeholder="e.g. 9876543210"; }
            }
            div class="grid-2" {
                div class="field" { label { "Company" } input id="wi-company" class="input" placeholder="e.g. Acme Tech"; }
                div class="field" { label { "Designation" } input id="wi-desig" class="input" placeholder="e.g. Founder"; }
            }
            div class="grid-2" {
                div class="field" { label { "Industry" } input id="wi-industry" class="input" placeholder="e.g. Software"; }
                div class="field" { label { "City" } input id="wi-city" class="input" placeholder="e.g. Chennai"; }
            }
            label class="row" style="font-size:12px;font-weight:700;" {
                input id="wi-connect-all" type="checkbox" checked onchange="toggleCategoryBox('wi')";
                span { "Connect with all business members in this event (Default)" }
            }
            div id="wi-cat-wrap" class="field hidden" {
                label { "Want to specify a category? Select Industry / Category" }
                select id="wi-category" class="input" {
                    option value="" { "Select specific category…" }
                    option value="Software" { "Software & IT" }
                    option value="Manufacturing" { "Manufacturing" }
                    option value="Finance" { "Finance & Fintech" }
                    option value="Healthcare" { "Healthcare" }
                    option value="Real Estate" { "Real Estate" }
                    option value="Consulting" { "Consulting" }
                    option value="Retail" { "Retail & E-Commerce" }
                    option value="Education" { "Education" }
                    option value="Marketing" { "Marketing & Media" }
                    option value="Startup" { "Startups & Founders" }
                }
            }
            button type="button" class="btn btn-gold" onclick="submitWalkIn()" { "Register, Connect & Enter Home →" }
        }
    };

    let script = format!(
        r#"
const EVENT_SLUG = {slug_json};
(async function loadEvent() {{
  try {{
    const ev = await vimsApi('/public/events/' + encodeURIComponent(EVENT_SLUG));
    document.getElementById('ev-name').textContent = ev.name;
    document.getElementById('ev-meta').textContent = ev.venue + ' · ' + ev.attendeeCount + ' attendees';
  }} catch (e) {{
    document.getElementById('ev-name').textContent = 'Event Check-In';
    document.getElementById('ev-meta').textContent = e.message;
  }}
}})();

async function checkRegistration() {{
  const ident = document.getElementById('ident-input').value.trim();
  const errEl = document.getElementById('checkin-err');
  errEl.classList.add('hidden');
  if (!ident) return vimsToast('Enter email or mobile');
  try {{
    const res = await vimsApi('/auth/attendee/check', {{
      method: 'POST',
      body: JSON.stringify({{ eventSlug: EVENT_SLUG, identifier: ident }}),
    }});
    if (res.registered) {{
      const otpRes = await vimsApi('/auth/attendee/send-otp', {{
        method: 'POST',
        body: JSON.stringify({{ eventSlug: EVENT_SLUG, identifier: ident }}),
      }});
      document.getElementById('step-identify').classList.add('hidden');
      document.getElementById('step-otp').classList.remove('hidden');
      document.getElementById('otp-input').value = otpRes.devOtp || '';
      document.getElementById('otp-hint').textContent = 'OTP sent to ' + otpRes.email + ' (auto-filled for quick test)';
    }} else {{
      document.getElementById('step-identify').classList.add('hidden');
      document.getElementById('step-walkin').classList.remove('hidden');
      if (ident.includes('@')) document.getElementById('wi-email').value = ident;
      else document.getElementById('wi-phone').value = ident;
    }}
  }} catch (e) {{
    errEl.textContent = e.message;
    errEl.classList.remove('hidden');
  }}
}}

function toggleCategoryBox(prefix) {{
  const checked = document.getElementById(prefix + '-connect-all').checked;
  document.getElementById(prefix + '-cat-wrap').classList.toggle('hidden', checked);
}}

async function verifyOtp() {{
  const ident = document.getElementById('ident-input').value.trim();
  const otp = document.getElementById('otp-input').value.trim();
  try {{
    const res = await vimsApi('/auth/attendee/verify-otp', {{
      method: 'POST',
      body: JSON.stringify({{ eventSlug: EVENT_SLUG, identifier: ident, otp }}),
    }});
    vimsSetSession(res.accessToken, res.user, 'attendee');
    if (res.needsOnboarding) {{
      document.getElementById('step-otp').classList.add('hidden');
      document.getElementById('step-business-connect').classList.remove('hidden');
      vimsToast('OTP verified — complete business details to connect!');
      return;
    }}
    vimsToast('Welcome!');
    location.href = '/home';
  }} catch (e) {{
    vimsToast(e.message);
  }}
}}

async function submitBusinessConnect() {{
  const connectAll = document.getElementById('bc-connect-all').checked;
  const connectCategory = connectAll ? null : (document.getElementById('bc-category').value || null);
  try {{
    await vimsApi('/attendees/me', {{
      method: 'PATCH',
      body: JSON.stringify({{
        company: document.getElementById('bc-company').value.trim() || undefined,
        designation: document.getElementById('bc-desig').value.trim() || undefined,
        industry: document.getElementById('bc-industry').value.trim() || undefined,
        city: document.getElementById('bc-city').value.trim() || undefined,
        connectAll,
        connectCategory,
      }}),
    }});
    vimsToast('Connected! Welcome!');
    location.href = '/home';
  }} catch (e) {{
    vimsToast(e.message);
  }}
}}

async function submitWalkIn() {{
  const connectAll = document.getElementById('wi-connect-all').checked;
  const connectCategory = connectAll ? null : (document.getElementById('wi-category').value || null);
  try {{
    const res = await vimsApi('/auth/attendee/walkin', {{
      method: 'POST',
      body: JSON.stringify({{
        eventSlug: EVENT_SLUG,
        firstName: document.getElementById('wi-fname').value.trim(),
        lastName: document.getElementById('wi-lname').value.trim(),
        email: document.getElementById('wi-email').value.trim(),
        phone: document.getElementById('wi-phone').value.trim(),
        company: document.getElementById('wi-company').value.trim(),
        designation: document.getElementById('wi-desig').value.trim(),
        industry: document.getElementById('wi-industry').value.trim(),
        city: document.getElementById('wi-city').value.trim(),
        connectAll,
        connectCategory,
      }}),
    }});
    vimsSetSession(res.accessToken, res.user, 'attendee');
    vimsToast('Registered & Connected! Welcome!');
    location.href = '/home';
  }} catch (e) {{
    vimsToast(e.message);
  }}
}}
"#,
        slug_json = js_string_literal(&slug)
    );

    page_shell("Event Check-In", PortalShell::Public, body, &script)
}

fn js_string_literal(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\'' => out.push_str("\\u0027"),
            '<' => out.push_str("\\u003c"),
            '>' => out.push_str("\\u003e"),
            '&' => out.push_str("\\u0026"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

async fn attendee_home_page() -> Markup {
    let body = html! {
        // Signature Live Event Hero with Networking Score Ring
        div id="home-hero" class="vims-hero" {
            div class="space-between" style="align-items:center;" {
                div style="min-width:0;" {
                    div class="row" style="flex-wrap:wrap;gap:6px;" {
                        span class="pill" style="background:rgba(255,255,255,.10);color:#E6DEC8;" {
                            span style="width:6px;height:6px;border-radius:999px;background:#34D399;display:inline-block;" {}
                            "LIVE EVENT"
                        }
                        span id="badge-events" class="pill hidden" style="background:rgba(212,180,131,.20);border:1px solid rgba(212,180,131,.38);color:#E6DEC8;" {
                            "1 Event Attended"
                        }
                    }
                    h1 id="live-event-name" style="margin:10px 0 4px;font-size:20px;font-weight:800;line-height:1.25;letter-spacing:-0.02em;color:#FFFFFF;" {
                        "VIMS TechSummit 2026"
                    }
                    p id="welcome-line" style="margin:0;font-size:12px;color:#CBD5E1;" {
                        "Hi · Profile 100%"
                    }
                }

                // Circular SVG Networking Score Ring
                div style="position:relative;width:64px;height:64px;flex-shrink:0;display:flex;align-items:center;justify-content:center;" {
                    (maud::PreEscaped(r##"<svg width="64" height="64" viewBox="0 0 36 36" style="transform:rotate(-90deg)"><circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(230,222,200,0.20)" stroke-width="2.8"/><circle id="score-ring" cx="18" cy="18" r="15.5" fill="none" stroke="#D4B483" stroke-width="2.8" stroke-dasharray="78 100" stroke-linecap="round"/></svg>"##))
                    span id="score-num" style="position:absolute;font-size:14px;font-weight:800;color:#FFFFFF;font-variant-numeric:tabular-nums;" { "78" }
                }
            }
        }

        // Live Updates Card
        div id="live-updates-card" class="card stack" style="gap:10px;" {
            div class="space-between" {
                span style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:var(--teal);" {
                    span style="width:6px;height:6px;border-radius:999px;background:#0D9488;display:inline-block;" {}
                    "Live Updates"
                }
                button type="button" onclick="vimsToggleNotifications(true)" style="background:none;border:none;font-size:11px;font-weight:700;color:var(--muted);cursor:pointer;padding:0;" { "All →" }
            }
            div id="alerts-list" class="stack" style="gap:8px;" {
                p class="muted" style="margin:0;" { "No announcements yet." }
            }
        }

        // Exact 2x2 Signature Tall Metric Cards (118px height)
        div class="grid-2" {
            a href="/connections" class="metric-card ios-glass" {
                div class="metric-top" {
                    span class="metric-lbl" { "Connections" }
                    span class="metric-ico teal" {
                        (maud::PreEscaped(r#"<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>"#))
                    }
                }
                div class="metric-bot" {
                    span id="st-conns" class="metric-num" { "0" }
                    span id="st-conns-cta" class="metric-cta" { "All Events →" }
                }
            }

            a href="/profile" class="metric-card ios-glass" {
                div class="metric-top" {
                    span class="metric-lbl" { "Card Shares" }
                    span class="metric-ico gold" {
                        (maud::PreEscaped(r#"<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>"#))
                    }
                }
                div class="metric-bot" {
                    span id="st-shares" class="metric-num" { "0" }
                    span class="metric-cta" { "Share →" }
                }
            }

            a href="/profile" class="metric-card ios-glass" {
                div class="metric-top" {
                    span class="metric-lbl" { "Profile Views" }
                    span class="metric-ico navy" {
                        (maud::PreEscaped(r#"<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>"#))
                    }
                }
                div class="metric-bot" {
                    span id="st-views" class="metric-num" { "0" }
                    span id="st-pct" class="muted" style="font-weight:700;" { "100%" }
                }
            }

            a href="/scan" class="metric-card ios-glass" {
                div class="metric-top" {
                    span class="metric-lbl" { "QR Scans" }
                    span class="metric-ico teal" {
                        (maud::PreEscaped(r#"<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3z"/></svg>"#))
                    }
                }
                div class="metric-bot" {
                    span id="st-scans" class="metric-num" { "0" }
                    span class="metric-cta" { "Scan →" }
                }
            }
        }

        // Previous Events History Card (Returning Users)
        div id="past-events-card" class="card stack hidden" {
            div class="space-between" {
                h2 id="past-events-title" style="margin:0;font-size:14px;" { "Previous Events" }
                a href="/directory" style="font-size:12px;font-weight:700;color:var(--teal);text-decoration:none;" { "People to Connect →" }
            }
            div id="past-events-list" class="stack" style="gap:8px;" {}
        }

        // Your Connections Preview with Initials Avatars
        div class="card stack" {
            div class="space-between" {
                h2 id="conns-preview-title" style="margin:0;font-size:14px;" { "Your Connections" }
                a href="/connections" style="font-size:12px;font-weight:700;color:var(--teal);text-decoration:none;" { "See All →" }
            }
            div id="recent-conns" class="stack" style="gap:8px;" {
                p class="muted" style="text-align:center;margin:8px 0;" { "No connections yet." }
            }
        }
    };

    let script = r#"
(async function initHome() {
  if (!vimsToken()) { location.href = '/e/techsummit-2026-demo'; return; }
  try {
    const [me, hist] = await Promise.all([
      vimsApi('/attendees/me'),
      vimsApi('/attendees/me/history'),
    ]);
    const fields = [me.firstName, me.lastName, me.email, me.phone, me.designation, me.company, me.industry, me.city];
    const pct = Math.round((fields.filter(Boolean).length / fields.length) * 100);
    document.getElementById('live-event-name').textContent = me.event.name;
    document.getElementById('welcome-line').textContent = 'Hi, ' + (me.firstName || 'Attendee') + ' · Profile ' + pct + '%';
    document.getElementById('st-pct').textContent = pct + '%';

    const stats = hist.lifetimeStats || {};
    const totalConns = stats.totalConnections || 0;
    const totalViews = stats.totalProfileViews || 0;
    const totalShares = stats.totalCardShares || 0;
    const totalScans = stats.totalQrScans || 0;
    const score = Math.min(100, Math.max(25, Math.round(pct * 0.4 + Math.min(60, totalConns * 4 + totalShares * 1.5))));

    document.getElementById('score-num').textContent = score;
    document.getElementById('score-ring').setAttribute('stroke-dasharray', score + ' 100');
    document.getElementById('st-conns').textContent = totalConns;
    document.getElementById('st-shares').textContent = totalShares;
    document.getElementById('st-views').textContent = totalViews;
    document.getElementById('st-scans').textContent = totalScans;

    if (hist.isReturningUser) {
      const b = document.getElementById('badge-events');
      b.textContent = (stats.totalEvents || 1) + ' Events Attended';
      b.classList.remove('hidden');
    } else {
      document.getElementById('st-conns-cta').textContent = 'View →';
    }

    const alerts = hist.liveAnnouncements || [];
    const alertsEl = document.getElementById('alerts-list');
    if (alerts.length) {
      alertsEl.innerHTML = alerts.slice(0, 2).map(a =>
        '<div class="list-row" style="display:block;"><b>' + vimsEsc(a.title) + '</b><div class="muted" style="margin-top:2px;">' + vimsEsc(a.body) + '</div></div>'
      ).join('');
    }

    const past = (hist.events || []).filter(e => !e.isLive);
    if (past.length) {
      document.getElementById('past-events-card').classList.remove('hidden');
      document.getElementById('past-events-title').textContent = 'Previous Events (' + past.length + ')';
      document.getElementById('past-events-list').innerHTML = past.slice(0, 3).map(e =>
        '<a href="/directory" class="list-row" style="text-decoration:none;color:var(--text);"><div style="min-width:0;"><b>' + vimsEsc(e.name) + '</b><div class="muted">' + vimsEsc(e.venue) + '</div></div><span class="pill pill-gold">' + vimsEsc(e.memberCount) + ' members</span></a>'
      ).join('');
    }

    const conns = hist.connections || [];
    document.getElementById('conns-preview-title').textContent = 'Your Connections (' + conns.length + ')';
    if (conns.length) {
      document.getElementById('recent-conns').innerHTML = conns.slice(0, 4).map(c => {
        const initials = (c.fullName || 'M').split(/\s+/).map(s => s[0] || '').join('').slice(0, 2).toUpperCase();
        return '<a href="/connections" class="list-row" style="text-decoration:none;color:var(--text);"><div class="row" style="min-width:0;"><div class="avatar-circle">' + vimsEsc(initials) + '</div><div style="min-width:0;"><b>' + vimsEsc(c.fullName) + '</b><div class="muted">' + vimsEsc([c.designation, c.company].filter(Boolean).join(' · ')) + '</div></div></div><span class="pill ' + (c.isLiveEvent ? 'pill-live' : 'pill-gold') + '">' + (c.isLiveEvent ? 'Live' : 'Past') + '</span></a>';
      }).join('');
    }

    vimsConnectWs((msg) => {
      if (msg.type === 'announcement') {
        vimsToast('🔔 ' + (msg.title || '') + ': ' + (msg.body || ''));
        const row = document.createElement('div');
        row.className = 'list-row';
        row.style.display = 'block';
        const b = document.createElement('b');
        b.textContent = msg.title || '';
        const bodyDiv = document.createElement('div');
        bodyDiv.className = 'muted';
        bodyDiv.style.marginTop = '2px';
        bodyDiv.textContent = msg.body || '';
        row.appendChild(b);
        row.appendChild(bodyDiv);
        alertsEl.prepend(row);
      }
    });
  } catch (e) {
    vimsToast('Session expired — please check in');
    location.href = '/e/techsummit-2026-demo';
  }
})();
"#;

    page_shell("Home", PortalShell::Attendee("home"), body, script)
}

async fn attendee_scan_page() -> Markup {
    let body = html! {
        div class="card stack" {
            div class="tabs" {
                button type="button" id="tab-qr-scan" class="tab-btn active" onclick="switchQrTab('scan')" { "Scan QR" }
                button type="button" id="tab-qr-code" class="tab-btn" onclick="switchQrTab('code')" { "Enter Event Code" }
            }

            div id="qr-panel-scan" class="stack" {
                button type="button" id="btn-open-qr" class="btn btn-primary" onclick="startLiveQrScanner()" { "⊞ Open QR Scanner" }
                div id="qr-cam-wrap" class="stack hidden" {
                    video id="qr-video" autoplay playsinline muted style="width:100%;border-radius:16px;background:#000;max-height:240px;object-fit:cover;" {}
                    button type="button" class="btn btn-outline" onclick="stopLiveQrScanner()" { "Close Camera" }
                }
                input id="qr-img-input" type="file" accept="image/jpeg,image/png,image/webp" class="hidden" onchange="decodeQrImage(this.files[0])";
                button type="button" class="btn btn-outline" onclick="document.getElementById('qr-img-input').click()" { "⬆ Upload QR Image" }
                div id="qr-err" class="alert-err hidden" {}
            }

            div id="qr-panel-code" class="stack hidden" {
                div class="row" {
                    input id="qr-slug-input" class="input" type="text" placeholder="e.g. techsummit-2026-demo";
                    button type="button" class="btn btn-gold" style="width:auto;padding:10px 18px;" onclick="openEventSlug()" { "Go →" }
                }
            }
        }

        div class="card stack" {
            div class="space-between" {
                h2 style="margin:0;" { "Visiting Cards" }
                span id="batch-badge" class="pill pill-gold hidden" { "0" }
            }

            // Separate camera-only input vs library/files-only upload input
            input id="cam-input" type="file" accept="image/*" capture="environment" class="hidden" onchange="handleFiles(this.files)";
            input id="up-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple class="hidden" onchange="handleFiles(this.files)";

            div class="grid-2" {
                button type="button" id="btn-cam" class="btn btn-primary" onclick="document.getElementById('cam-input').click()" { "📷 Take Photo" }
                button type="button" id="btn-up" class="btn btn-outline" onclick="document.getElementById('up-input').click()" { "🖼 Upload from Library" }
            }

            div id="scan-err" class="alert-err hidden" {}
            div id="scan-progress" class="muted hidden" style="font-weight:700;" {}

            div id="bulk-actions" class="grid-2 hidden" {
                button type="button" class="btn btn-teal" onclick="downloadExcel()" { "Export Excel" }
                button type="button" class="btn btn-gold" onclick="saveAllPhone()" { "Save All Contacts" }
            }

            div id="cards-list" class="stack" {}

            div id="history-wrap" class="hidden" style="border-top:1px solid var(--border);padding-top:12px;" {
                div class="space-between" {
                    button type="button" class="btn btn-outline" style="width:auto;padding:6px 10px;font-size:11px;" onclick="toggleHistory()" id="history-toggle" { "Previously Saved (0)" }
                    div class="row" {
                        button type="button" class="btn btn-teal" style="width:auto;padding:6px 10px;font-size:11px;" onclick="downloadExcel()" { "Excel" }
                        button type="button" class="btn btn-gold" style="width:auto;padding:6px 10px;font-size:11px;" onclick="saveHistoryPhone()" { "Save All" }
                    }
                }
                div id="history-list" class="stack hidden" style="margin-top:8px;" {}
            }
        }
    };

    let script = r#"
let activeCards = [];
let savedHistory = [];
let qrStream = null;
let qrTimer = null;

function switchQrTab(mode) {
  document.getElementById('tab-qr-scan').classList.toggle('active', mode === 'scan');
  document.getElementById('tab-qr-code').classList.toggle('active', mode === 'code');
  document.getElementById('qr-panel-scan').classList.toggle('hidden', mode !== 'scan');
  document.getElementById('qr-panel-code').classList.toggle('hidden', mode !== 'code');
  if (mode !== 'scan') stopLiveQrScanner();
}

function handleDecodedQr(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return false;
  stopLiveQrScanner();
  const m = txt.match(/\/e\/([^/?#]+)/);
  if (m && m[1]) {
    location.href = '/e/' + encodeURIComponent(m[1]);
    return true;
  }
  if (/^https?:\/\//i.test(txt)) {
    location.href = txt;
    return true;
  }
  location.href = '/e/' + encodeURIComponent(txt);
  return true;
}

async function startLiveQrScanner() {
  const errEl = document.getElementById('qr-err');
  errEl.classList.add('hidden');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    errEl.textContent = 'Live camera needs HTTPS on mobile — use Upload QR Image or Enter Event Code.';
    errEl.classList.remove('hidden');
    return;
  }
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = document.getElementById('qr-video');
    video.srcObject = qrStream;
    document.getElementById('qr-cam-wrap').classList.remove('hidden');
    if ('BarcodeDetector' in window) {
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      qrTimer = setInterval(async () => {
        try {
          const codes = await detector.detect(video);
          if (codes && codes.length && codes[0].rawValue) handleDecodedQr(codes[0].rawValue);
        } catch {}
      }, 450);
    } else {
      errEl.textContent = 'Camera open — if auto-detect is unsupported in this browser, use Upload QR Image or Enter Event Code.';
      errEl.classList.remove('hidden');
    }
  } catch (e) {
    errEl.textContent = 'Camera permission denied or unavailable — use Upload QR Image or Enter Event Code.';
    errEl.classList.remove('hidden');
  }
}

function stopLiveQrScanner() {
  if (qrTimer) { clearInterval(qrTimer); qrTimer = null; }
  if (qrStream) { qrStream.getTracks().forEach(t => t.stop()); qrStream = null; }
  const w = document.getElementById('qr-cam-wrap');
  if (w) w.classList.add('hidden');
}

async function decodeQrImage(file) {
  if (!file) return;
  const errEl = document.getElementById('qr-err');
  errEl.classList.add('hidden');
  try {
    if ('BarcodeDetector' in window) {
      const bmp = await createImageBitmap(file);
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bmp);
      if (codes && codes.length && codes[0].rawValue) {
        handleDecodedQr(codes[0].rawValue);
        return;
      }
    }
    errEl.textContent = 'Could not read QR from this image — try clearer lighting or Enter Event Code.';
    errEl.classList.remove('hidden');
  } catch {
    errEl.textContent = 'Could not decode QR image — try Enter Event Code.';
    errEl.classList.remove('hidden');
  } finally {
    document.getElementById('qr-img-input').value = '';
  }
}

function openEventSlug() {
  const v = document.getElementById('qr-slug-input').value.trim();
  if (v) location.href = '/e/' + encodeURIComponent(v);
}

async function compressImg(file) {
  if (file.size < 450 * 1024 && file.type === 'image/jpeg') return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const maxDim = 2400;
    const s = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
    return blob ? new File([blob], 'card.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
  finally { URL.revokeObjectURL(url); }
}

function norm10(p) {
  const d = (p || '').split('/')[0].replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
}

function renderActiveCards() {
  const list = document.getElementById('cards-list');
  const badge = document.getElementById('batch-badge');
  const bulk = document.getElementById('bulk-actions');
  badge.textContent = activeCards.length;
  badge.classList.toggle('hidden', activeCards.length === 0);
  bulk.classList.toggle('hidden', activeCards.length === 0);

  list.innerHTML = activeCards.map((c, idx) => {
    const safePreview = (typeof c.preview === 'string' && c.preview.startsWith('data:image/'))
      ? vimsEsc(c.preview)
      : '';
    return `
    <div class="card" style="padding:12px;">
      ${safePreview ? `<img src="${safePreview}" style="width:100%;max-height:130px;object-fit:contain;border-radius:12px;margin-bottom:8px;background:#0002;">` : ''}
      <div class="grid-2">
        <div class="field"><label>Name</label><input class="input" value="${vimsEsc(c.name)}" data-card-idx="${idx}" data-card-key="name" placeholder="e.g. Priya Sharma"></div>
        <div class="field"><label>Company Name</label><input class="input" value="${vimsEsc(c.company)}" data-card-idx="${idx}" data-card-key="company" placeholder="e.g. Acme Tech"></div>
      </div>
      <div class="field"><label>Contact</label><input class="input" type="tel" value="${vimsEsc(c.phone)}" data-card-idx="${idx}" data-card-key="phone" placeholder="e.g. +91 98765 43210"></div>
      <div class="field"><label>Email</label><input class="input" type="email" value="${vimsEsc(c.email)}" data-card-idx="${idx}" data-card-key="email" placeholder="e.g. priya@acmetech.com"></div>
      <div class="field"><label>Address</label><input class="input" value="${vimsEsc(c.address)}" data-card-idx="${idx}" data-card-key="address" placeholder="e.g. 12 Anna Salai, Chennai"></div>
      <div class="grid-2" style="margin-top:4px;">
        <button type="button" class="btn btn-danger" data-card-action="remove" data-card-idx="${idx}">Cancel</button>
        <button type="button" class="btn btn-primary" data-card-action="save" data-card-idx="${idx}">Save</button>
      </div>
    </div>
  `;
  }).join('');
}

document.getElementById('cards-list').addEventListener('change', (ev) => {
  const inp = ev.target.closest('input[data-card-idx][data-card-key]');
  if (!inp) return;
  editCard(Number(inp.dataset.cardIdx), inp.dataset.cardKey, inp.value);
});
document.getElementById('cards-list').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-card-action][data-card-idx]');
  if (!btn) return;
  const idx = Number(btn.dataset.cardIdx);
  if (btn.dataset.cardAction === 'remove') removeActive(idx);
  else if (btn.dataset.cardAction === 'save') saveOnePhone(idx);
});

function esc(s) {
  return vimsEsc(s);
}

async function editCard(idx, key, val) {
  const c = activeCards[idx];
  if (!c) return;
  c[key] = val;
  if (c.dbId && vimsToken()) {
    await vimsApi('/attendees/me/contacts/' + c.dbId, {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: c.name || c.company,
        company: c.company,
        phone: c.phone,
        email: c.email,
        city: (c.address || '').split(',').pop().trim(),
        notes: c.address,
      }),
    }).catch(() => {});
  }
}

async function removeActive(idx) {
  const c = activeCards[idx];
  activeCards.splice(idx, 1);
  renderActiveCards();
  if (c && c.dbId && vimsToken()) {
    await vimsApi('/attendees/me/contacts/' + c.dbId, { method: 'DELETE' }).catch(() => {});
  }
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []).slice(0, 50);
  if (!files.length) return;
  const errEl = document.getElementById('scan-err');
  const prog = document.getElementById('scan-progress');
  errEl.classList.add('hidden');
  prog.classList.remove('hidden');

  for (let i = 0; i < files.length; i++) {
    prog.textContent = `Scanning photo ${i + 1} / ${files.length}…`;
    try {
      const comp = await compressImg(files[i]);
      const fd = new FormData();
      fd.append('image', comp);
      const data = await vimsApi('/ocr/scan-card', { method: 'POST', body: fd });
      const rawCards = (Array.isArray(data.cards) && data.cards.length) ? data.cards : (data.fields ? [{ fields: data.fields, cropPreview: data.cropPreview }] : []);
      if (!rawCards.length) {
        errEl.textContent = 'No readable card text detected — try clearer lighting.';
        errEl.classList.remove('hidden');
        continue;
      }
      for (const entry of rawCards) {
        const f = entry.fields || {};
        const name = ((f.firstName || '') + ' ' + (f.lastName || '')).trim();
        const company = (f.company || '').trim();
        const phone = (Array.isArray(f.phones) && f.phones.length > 1) ? f.phones.join(' / ') : (f.phone || '').trim();
        const email = (f.email || '').trim();
        const address = (f.address || f.city || '').trim();
        if (!name && !company && !phone && !email) continue;

        const existing = activeCards.find(x => (email && x.email.toLowerCase() === email.toLowerCase()) || (norm10(phone).length === 10 && norm10(x.phone) === norm10(phone)));
        if (existing) {
          existing.name = existing.name || name;
          existing.company = existing.company || company;
          existing.phone = existing.phone || phone;
          existing.email = existing.email || email;
          if (address.length > existing.address.length) existing.address = address;
          if (existing.dbId && vimsToken()) {
            await vimsApi('/attendees/me/contacts/' + existing.dbId, {
              method: 'PATCH',
              body: JSON.stringify({ fullName: existing.name || existing.company, company: existing.company, phone: existing.phone, email: existing.email, notes: existing.address }),
            }).catch(() => {});
          }
          continue;
        }

        let dbId = null;
        if (vimsToken()) {
          const saved = await vimsApi('/attendees/me/contacts', {
            method: 'POST',
            body: JSON.stringify({ fullName: name || company, company, phone, email, city: address.split(',').pop().trim(), notes: address, source: 'ocr' }),
          }).catch(() => null);
          if (saved && saved.id) dbId = saved.id;
        }
        activeCards.unshift({ dbId, preview: entry.cropPreview || '', name, company, phone, email, address });
      }
      renderActiveCards();
    } catch (e) {
      errEl.textContent = e.message || 'Scan failed — please retry.';
      errEl.classList.remove('hidden');
    }
  }
  prog.classList.add('hidden');
  document.getElementById('cam-input').value = '';
  document.getElementById('up-input').value = '';
}

function buildVcfClient(list) {
  return list.map(c => {
    const n = (c.name || '').trim(), co = (c.company || '').trim();
    const fn = (n && co && n.toLowerCase() !== co.toLowerCase()) ? `${n} (${co})` : (n || co || 'Contact');
    const tels = (c.phone || '').split(/[\/,;]+/).map(x => x.trim()).filter(Boolean).map(p => 'TEL;TYPE=CELL,VOICE:' + p);
    const lines = ['BEGIN:VCARD','VERSION:3.0','N:;' + fn + ';;;','FN:' + fn];
    if (co) lines.push('ORG:' + co);
    lines.push(...tels);
    if ((c.email || '').trim()) lines.push('EMAIL;TYPE=WORK:' + c.email.trim());
    if ((c.address || '').trim()) lines.push('ADR;TYPE=WORK:;;' + c.address.trim() + ';;;;');
    lines.push('END:VCARD');
    return lines.join('\r\n');
  }).join('\r\n');
}

function postVcf(list, fname) {
  if (!list.length) return vimsToast('No contacts to save');
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/api/v1/vcard-bundle';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  [['vcf', buildVcfClient(list)], ['filename', fname], ['mode', ios ? 'inline' : 'attachment']].forEach(([k, v]) => {
    const inp = document.createElement('input');
    inp.type = 'hidden'; inp.name = k; inp.value = v;
    form.appendChild(inp);
  });
  document.body.appendChild(form);
  form.submit();
  setTimeout(() => form.remove(), 1200);
}

function saveOnePhone(idx) { postVcf([activeCards[idx]], 'contact.vcf'); }
function saveAllPhone() { postVcf(activeCards, 'vims-all-contacts.vcf'); }
function saveHistoryPhone() { postVcf(savedHistory, 'vims-saved-contacts.vcf'); }

async function downloadExcel() {
  if (!vimsToken()) return vimsToast('Please check in first to export Excel');
  try {
    const res = await fetch('/api/v1/attendees/me/contacts/export', {
      headers: { Authorization: 'Bearer ' + vimsToken() },
    });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vims-visiting-cards.xlsx';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    vimsToast('Excel downloaded!');
  } catch (e) { vimsToast(e.message); }
}

function toggleHistory() {
  document.getElementById('history-list').classList.toggle('hidden');
}

(async function loadSaved() {
  if (!vimsToken()) return;
  try {
    const res = await vimsApi('/attendees/me/contacts');
    savedHistory = (res.data || []).map(c => ({
      dbId: c.id, name: c.fullName || '', company: c.company || '',
      phone: c.phone || '', email: c.email || '', address: c.notes || c.city || ''
    }));
    if (savedHistory.length) {
      document.getElementById('history-wrap').classList.remove('hidden');
      document.getElementById('history-toggle').textContent = `Previously Saved (${savedHistory.length})`;
      document.getElementById('history-list').innerHTML = savedHistory.map(h =>
        `<div class="list-row"><div><b>${esc(h.name || h.company)}</b><div class="muted">${esc([h.company, h.phone, h.email].filter(Boolean).join(' · '))}</div></div></div>`
      ).join('');
    }
  } catch {}
})();
"#;

    page_shell("Scan & Cards", PortalShell::Attendee("scan"), body, script)
}

async fn attendee_connections_page() -> Markup {
    let body = html! {
        div class="card stack" {
            div {
                h2 style="margin:0;" { "Connected People" }
                p class="muted" style="margin:2px 0 0;" { "People you have connected with & incoming requests" }
            }
            div class="tabs" style="grid-template-columns:1fr 1fr 1fr;" {
                button type="button" class="tab-btn active" onclick="filterConns('all',this)" { "All" }
                button type="button" class="tab-btn" onclick="filterConns('live',this)" { "Live Event" }
                button type="button" class="tab-btn" onclick="filterConns('past',this)" { "Past Events" }
            }
            div id="conns-list" class="stack" { "Loading connections…" }
        }

        div id="chat-drawer" class="card stack hidden" {
            div class="space-between" {
                h3 id="chat-peer-name" style="margin:0;" { "Chat" }
                button type="button" class="btn btn-outline" style="width:auto;padding:5px 10px;font-size:11px;" onclick="document.getElementById('chat-drawer').classList.add('hidden')" { "Close" }
            }
            div id="chat-msgs" class="stack" style="max-height:240px;overflow-y:auto;" {}
            div class="row" {
                input id="chat-input" class="input" placeholder="Type a message…";
                button type="button" class="btn btn-teal" style="width:auto;padding:10px 14px;" onclick="sendChat()" { "Send" }
            }
        }
    };

    let script = r#"
let allConns = [];
let currentFilter = 'all';
let activePeerId = null;

function filterConns(mode, btn) {
  currentFilter = mode;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderConns();
}

function renderConns() {
  const list = allConns.filter(c => currentFilter === 'all' || (currentFilter === 'live' ? c.isLiveEvent : !c.isLiveEvent));
  const el = document.getElementById('conns-list');
  if (!list.length) { el.innerHTML = '<p class="muted">No connected people in this view yet.</p>'; return; }
  el.innerHTML = list.map(c => `
    <div class="list-row">
      <div>
        <b>${vimsEsc(c.fullName)}</b> <span class="pill ${c.status === 'ACCEPTED' ? 'pill-live' : 'pill-warn'}">${vimsEsc(c.status)}</span>
        <div class="muted">${vimsEsc(c.designation)} · ${vimsEsc(c.company)}</div>
        <div class="muted">${vimsEsc(c.eventName)}${c.phone ? ' · ' + vimsEsc(c.phone) : ''}</div>
      </div>
      <div>
        ${c.status === 'PENDING' && c.isIncoming
          ? `<button type="button" class="btn btn-teal" style="width:auto;padding:6px 10px;font-size:11px;" data-action="respond" data-conn-id="${vimsEsc(c.id)}" data-conn-action="accept">Accept</button>`
          : c.status === 'ACCEPTED'
            ? `<button type="button" class="btn btn-primary" style="width:auto;padding:6px 10px;font-size:11px;" data-action="chat" data-peer-id="${vimsEsc(c.peerId)}" data-peer-name="${vimsEsc(c.fullName)}">Chat</button>`
            : ''
        }
      </div>
    </div>
  `).join('');
}

document.getElementById('conns-list').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-action]');
  if (!btn) return;
  if (btn.dataset.action === 'respond') {
    respond(btn.dataset.connId || '', btn.dataset.connAction || 'accept');
  } else if (btn.dataset.action === 'chat') {
    openChat(btn.dataset.peerId || '', btn.dataset.peerName || '');
  }
});

async function respond(id, action) {
  await vimsApi('/connections/' + encodeURIComponent(id) + '/respond', { method: 'PATCH', body: JSON.stringify({ action }) });
  vimsToast('Connection updated!');
  loadConns();
}

async function openChat(peerId, name) {
  activePeerId = peerId;
  document.getElementById('chat-peer-name').textContent = 'Chat · ' + (name || '');
  document.getElementById('chat-drawer').classList.remove('hidden');
  const res = await vimsApi('/chat/' + encodeURIComponent(peerId) + '/messages');
  const box = document.getElementById('chat-msgs');
  box.textContent = '';
  const msgs = res.messages || [];
  if (!msgs.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'Say hello!';
    box.appendChild(empty);
    return;
  }
  msgs.forEach(m => {
    const bubble = document.createElement('div');
    bubble.style.alignSelf = m.isMe ? 'flex-end' : 'flex-start';
    bubble.style.background = m.isMe ? '#0D9488' : 'var(--surface-soft)';
    bubble.style.color = m.isMe ? '#fff' : 'var(--text)';
    bubble.style.padding = '8px 12px';
    bubble.style.borderRadius = '12px';
    bubble.style.fontSize = '12px';
    bubble.style.maxWidth = '80%';
    bubble.textContent = m.body == null ? '' : String(m.body);
    box.appendChild(bubble);
  });
}

async function sendChat() {
  const inp = document.getElementById('chat-input');
  const body = inp.value.trim();
  if (!body || !activePeerId) return;
  await vimsApi('/chat/' + encodeURIComponent(activePeerId) + '/messages', { method: 'POST', body: JSON.stringify({ body }) });
  inp.value = '';
  openChat(activePeerId, document.getElementById('chat-peer-name').textContent.replace('Chat · ', ''));
}

async function loadConns() {
  if (!vimsToken()) { location.href = '/e/techsummit-2026-demo'; return; }
  const res = await vimsApi('/connections');
  allConns = res.data || [];
  renderConns();
}
loadConns();
"#;

    page_shell("Connected", PortalShell::Attendee("connections"), body, script)
}

async fn attendee_directory_page() -> Markup {
    let body = html! {
        div class="card stack" {
            div {
                h2 style="margin:0;" { "People to Connect" }
                p class="muted" style="margin:2px 0 0;" { "Business members you can connect with across your events" }
            }
            div id="groups-list" class="row" style="flex-wrap:wrap;" { "Loading your events…" }
            input id="member-search" class="input" placeholder="Search name, company, or industry…" oninput="loadMembers(activeEventId)";
            div id="members-list" class="stack" { "Loading members…" }
        }
    };

    let script = r#"
let activeEventId = null;
(async function initGroups() {
  if (!vimsToken()) { location.href = '/e/techsummit-2026-demo'; return; }
  const hist = await vimsApi('/attendees/me/history');
  const events = hist.events || [];
  document.getElementById('groups-list').innerHTML = events.map((e, i) => `
    <button type="button" class="btn ${i===0?'btn-primary':'btn-outline'}" style="width:auto;padding:7px 12px;font-size:11px;border-radius:999px;" data-event-id="${vimsEsc(e.eventId)}">
      ${vimsEsc(e.name)}${e.isLive ? ' · LIVE' : ''}
    </button>
  `).join('');
  if (events.length) {
    activeEventId = events[0].eventId;
    loadMembers(activeEventId);
  }
})();

document.getElementById('groups-list').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-event-id]');
  if (!btn) return;
  selectEvent(btn.dataset.eventId || '', btn);
});

function selectEvent(eventId, btn) {
  activeEventId = eventId;
  document.querySelectorAll('#groups-list button').forEach(b => {
    b.classList.remove('btn-primary');
    b.classList.add('btn-outline');
  });
  if (btn) { btn.classList.remove('btn-outline'); btn.classList.add('btn-primary'); }
  loadMembers(eventId);
}

async function loadMembers(eventId) {
  if (!eventId) return;
  const q = document.getElementById('member-search').value.trim();
  const res = await vimsApi('/events/' + encodeURIComponent(eventId) + '/attendees?q=' + encodeURIComponent(q));
  const rank = s => s === 'NONE' ? 0 : s === 'PENDING' ? 1 : 2;
  const list = (res.data || []).slice().sort((a, b) => rank(a.connectionStatus) - rank(b.connectionStatus));
  document.getElementById('members-list').innerHTML = list.map(m => `
    <div class="list-row">
      <div>
        <b>${vimsEsc(m.fullName)}</b>
        <div class="muted">${vimsEsc(m.designation)} · ${vimsEsc(m.company)}</div>
        <div class="muted">${vimsEsc(m.industry)} · ${vimsEsc(m.city)}</div>
        ${m.connectionStatus === 'ACCEPTED' && (m.phone || m.email)
          ? `<div class="muted" style="color:var(--teal);">${vimsEsc([m.phone, m.email].filter(Boolean).join(' · '))}</div>`
          : ''}
      </div>
      <div>
        ${m.connectionStatus === 'NONE'
          ? `<button type="button" class="btn btn-teal" style="width:auto;padding:7px 12px;font-size:11px;" data-member-id="${vimsEsc(m.id)}">Connect</button>`
          : m.connectionStatus === 'ACCEPTED'
            ? `<span class="pill" style="background:rgba(16,185,129,0.16);color:#10B981;">Connected</span>`
            : `<span class="pill pill-warn">${vimsEsc(m.connectionStatus)}</span>`}
      </div>
    </div>
  `).join('') || '<p class="muted">No members found in this event yet.</p>';
}

document.getElementById('members-list').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-member-id]');
  if (!btn) return;
  connectMember(btn.dataset.memberId || '');
});

async function connectMember(receiverId) {
  await vimsApi('/connections/request', { method: 'POST', body: JSON.stringify({ receiverId, eventId: activeEventId }) });
  vimsToast('Connection request sent!');
  loadMembers(activeEventId);
}
"#;

    page_shell("People to Connect", PortalShell::Attendee("directory"), body, script)
}

async fn attendee_profile_page() -> Markup {
    let body = html! {
        div class="stack" {
            div class="space-between" style="padding:0 2px;" {
                h2 style="margin:0;font-size:18px;" { "My Business Card" }
                span class="flip-hint" { "Tap card to flip ↻" }
            }

            // Original Signature 3 Card Finishes (Navy, Ivory, Obsidian)
            div class="row" style="flex-wrap:wrap;" {
                button type="button" class="finish-swatch active" data-finish="navy" onclick="setCardFinish('navy')" {
                    span class="swatch-dot" style="background:#0E1F3D;" {}
                    "Navy"
                }
                button type="button" class="finish-swatch" data-finish="ivory" onclick="setCardFinish('ivory')" {
                    span class="swatch-dot" style="background:#F4EFE4;border-color:#9A6B3F;" {}
                    "Ivory"
                }
                button type="button" class="finish-swatch" data-finish="obsidian" onclick="setCardFinish('obsidian')" {
                    span class="swatch-dot" style="background:#090D16;" {}
                    "Obsidian"
                }
            }

            div class="flip-scene" onclick="toggleCardFlip()" role="button" tabindex="0" aria-label="Flip business card" {
                div id="business-flip-card" class="flip-card" {
                    // FRONT SIDE: Clean Luxury GlassCard (NO QR)
                    div id="card-front-face" class="flip-face flip-front finish-navy" {
                        div class="space-between" {
                            div class="row" {
                                img src="/assets/logo.png" alt="VConnect" style="width:28px;height:28px;border-radius:50%;object-fit:cover;border:1.2px solid rgba(212,180,131,0.5);";
                                span class="card-sub" style="font-size:10.5px;font-weight:800;letter-spacing:.08em;color:#E6DEC8;" { "VCONNECT" }
                            }
                            span id="card-industry" class="pill pill-gold" { "" }
                        }

                        div class="row" style="margin:14px 0 10px;gap:12px;" {
                            div id="card-initials" class="avatar-circle" style="width:46px;height:46px;font-size:15px;background:#E6DEC8;color:#0A1628;" { "M" }
                            div style="min-width:0;" {
                                h2 id="card-name" style="font-size:21px;margin:0;" { "Loading…" }
                                div id="card-role" class="card-sub" style="font-size:12.5px;color:#E6DEC8;margin-top:2px;font-weight:600;" {}
                            }
                        }

                        div class="card-div" style="border-top:1px solid rgba(212,180,131,.24);padding-top:10px;display:flex;flex-direction:column;gap:4px;" {
                            div id="card-phone" class="card-meta" style="font-size:12px;color:#CBD5E1;" {}
                            div id="card-email" class="card-meta" style="font-size:12px;color:#CBD5E1;" {}
                            div class="space-between" style="margin-top:2px;" {
                                span id="card-city" class="card-meta" style="font-size:11.5px;color:#94A3B8;" {}
                                span class="flip-hint" { "Flip for QR ↻" }
                            }
                        }
                    }

                    // BACK SIDE: Scannable QR Code Only
                    div id="card-back-face" class="flip-face flip-back finish-navy" {
                        div class="qr-box" style="padding:10px;border-radius:16px;" {
                            img id="card-qr" alt="Attendee QR" src="/api/v1/qr/svg?data=https://vims.events" style="width:146px;height:146px;";
                        }
                        div {
                            b id="card-back-name" style="font-size:14px;" { "" }
                            div class="flip-hint" style="justify-content:center;margin-top:3px;" { "Scan to Connect · Tap to flip back ↻" }
                        }
                    }
                }
            }
        }

        // SETTINGS ENTRY INSIDE PROFILE ONLY
        div class="card stack" {
            button type="button" class="btn btn-outline space-between" style="padding:12px 14px;" onclick="toggleSettingsPanel()" {
                span { "⚙ Settings" }
                span id="settings-chevron" style="color:var(--muted);" { "▾" }
            }

            div id="settings-panel" class="stack hidden" style="padding-top:6px;" {
                // Edit Business Details inside Settings
                div class="stack" style="padding:12px;border-radius:16px;background:var(--surface-soft);border:1px solid var(--border);" {
                    b style="font-size:13px;" { "Edit Business Details" }
                    div class="grid-2" {
                        div class="field" { label { "First Name" } input id="set-fname" class="input" placeholder="e.g. Priya"; }
                        div class="field" { label { "Last Name" } input id="set-lname" class="input" placeholder="e.g. Sharma"; }
                    }
                    div class="grid-2" {
                        div class="field" { label { "Company" } input id="set-company" class="input" placeholder="e.g. Acme Tech"; }
                        div class="field" { label { "Designation" } input id="set-desig" class="input" placeholder="e.g. Founder"; }
                    }
                    div class="grid-2" {
                        div class="field" { label { "Phone" } input id="set-phone" class="input" placeholder="e.g. +91 98765 43210"; }
                        div class="field" { label { "City" } input id="set-city" class="input" placeholder="e.g. Chennai"; }
                    }
                    div class="field" { label { "Industry" } input id="set-industry" class="input" placeholder="e.g. Software"; }
                    button type="button" class="btn btn-teal" onclick="saveProfileSettings()" { "Save Business Details" }
                }

                // Extra tools inside Settings
                div class="grid-2" {
                    button type="button" class="btn btn-outline" onclick="exportSavedExcel()" { "Export Cards Excel" }
                    button type="button" class="btn btn-danger" onclick="logoutAttendee()" { "Sign Out" }
                }
            }
        }
    };

    let script = r#"
function toggleCardFlip() {
  document.getElementById('business-flip-card').classList.toggle('flipped');
}

function setCardFinish(fin) {
  localStorage.setItem('vims:card_finish', fin);
  ['card-front-face', 'card-back-face'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('finish-navy', 'finish-ivory', 'finish-obsidian');
    el.classList.add('finish-' + fin);
  });
  document.querySelectorAll('.finish-swatch').forEach(b => {
    b.classList.toggle('active', b.dataset.finish === fin);
  });
}

function toggleSettingsPanel() {
  const p = document.getElementById('settings-panel');
  const open = p.classList.toggle('hidden');
  document.getElementById('settings-chevron').textContent = open ? '▾' : '▴';
}

function renderCardFromMe(me) {
  const full = ((me.firstName || '') + ' ' + (me.lastName || '')).trim() || 'Attendee';
  const initials = full.split(/\s+/).map(s => s[0] || '').join('').slice(0, 2).toUpperCase() || 'M';
  document.getElementById('card-initials').textContent = initials;
  document.getElementById('card-name').textContent = full;
  document.getElementById('card-back-name').textContent = full + (me.company ? ' · ' + me.company : '');
  document.getElementById('card-role').textContent = [me.designation, me.company].filter(Boolean).join(' · ');
  document.getElementById('card-industry').textContent = me.industry || 'Business';
  document.getElementById('card-phone').textContent = me.phone ? ('📞 ' + me.phone) : '';
  document.getElementById('card-email').textContent = me.email ? ('✉ ' + me.email) : '';
  document.getElementById('card-city').textContent = me.city ? ('📍 ' + me.city) : '';
  const qrUrl = location.origin + '/e/' + encodeURIComponent(me.event.slug);
  document.getElementById('card-qr').src = '/api/v1/qr/svg?data=' + encodeURIComponent(qrUrl);

  document.getElementById('set-fname').value = me.firstName || '';
  document.getElementById('set-lname').value = me.lastName || '';
  document.getElementById('set-company').value = me.company || '';
  document.getElementById('set-desig').value = me.designation || '';
  document.getElementById('set-phone').value = me.phone || '';
  document.getElementById('set-city').value = me.city || '';
  document.getElementById('set-industry').value = me.industry || '';
}

async function saveProfileSettings() {
  try {
    await vimsApi('/attendees/me', {
      method: 'PATCH',
      body: JSON.stringify({
        firstName: document.getElementById('set-fname').value.trim() || undefined,
        lastName: document.getElementById('set-lname').value.trim() || undefined,
        company: document.getElementById('set-company').value.trim() || undefined,
        designation: document.getElementById('set-desig').value.trim() || undefined,
        phone: document.getElementById('set-phone').value.trim() || undefined,
        city: document.getElementById('set-city').value.trim() || undefined,
        industry: document.getElementById('set-industry').value.trim() || undefined,
      }),
    });
    const fresh = await vimsApi('/attendees/me');
    renderCardFromMe(fresh);
    vimsToast('Profile updated!');
  } catch (e) { vimsToast(e.message); }
}

async function exportSavedExcel() {
  try {
    const res = await fetch('/api/v1/attendees/me/contacts/export', {
      headers: { Authorization: 'Bearer ' + vimsToken() },
    });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'vims-visiting-cards.xlsx';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    vimsToast('Excel downloaded!');
  } catch (e) { vimsToast(e.message); }
}

function logoutAttendee() {
  vimsConfirmSignOut();
}

(async function loadProfile() {
  if (!vimsToken()) { location.href = '/e/techsummit-2026-demo'; return; }
  const savedFin = localStorage.getItem('vims:card_finish');
  if (savedFin && ['navy','ivory','obsidian'].includes(savedFin)) setCardFinish(savedFin);
  const lbl = document.getElementById('theme-mode-label');
  if (lbl) lbl.textContent = document.documentElement.classList.contains('dark') ? 'Dark Mode' : 'Light Mode';
  try {
    const me = await vimsApi('/attendees/me');
    renderCardFromMe(me);
  } catch {
    location.href = '/e/techsummit-2026-demo';
  }
})();
"#;

    page_shell("Profile", PortalShell::Attendee("profile"), body, script)
}
