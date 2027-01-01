use axum::{routing::get, Router};
use maud::{html, Markup};

use crate::layout::{page_shell, PortalShell};

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/auth/organiser/login", get(organiser_login_page))
        .route("/dashboard", get(organiser_dashboard_page))
        .route("/organiser/events", get(organiser_events_page))
        .route("/organiser/events/new", get(organiser_create_event_page))
        .route("/organiser/alerts", get(organiser_alerts_page))
        .route("/organiser/invitations", get(organiser_invitations_page))
        .route("/organiser/account", get(organiser_account_page))
}

async fn organiser_login_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            span class="pill pill-gold" { "ORGANISER PORTAL" }
            h2 style="margin-top:8px;" { "Sign In" }
        }
        div class="card stack" {
            div class="field" { label { "Email" } input id="org-email" class="input" type="email" placeholder="organiser@company.com"; }
            div class="field" { label { "Password" } input id="org-pass" class="input" type="password" placeholder="Enter password"; }
            button type="button" class="btn btn-gold" onclick="orgLogin()" { "Login to Organiser App →" }
            div id="org-err" class="alert-err hidden" {}
        }
    };

    let script = r#"
async function orgLogin() {
  const errEl = document.getElementById('org-err');
  errEl.classList.add('hidden');
  try {
    const res = await vimsApi('/auth/organiser/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('org-email').value.trim(),
        password: document.getElementById('org-pass').value,
      }),
    });
    vimsSetSession(res.accessToken, res.user, 'organiser');
    location.href = '/dashboard';
  } catch (e) {
    errEl.textContent = e.message;
    errEl.classList.remove('hidden');
  }
}
"#;

    page_shell("Organiser Login", PortalShell::Public, body, script)
}

async fn organiser_dashboard_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            span class="pill pill-gold" { "ORGANISER HOME" }
            h2 id="org-title" style="margin-top:8px;" { "Loading…" }
            p id="org-sub" class="muted" style="color:#CBD5E1;margin:0;" {}
        }
        div class="grid-2" {
            div class="stat-box" { div id="os-events" class="num" { "0" } div class="lbl" { "Events" } }
            div class="stat-box" { div id="os-live" class="num" { "0" } div class="lbl" { "Live Events" } }
            div class="stat-box" { div id="os-att" class="num" { "0" } div class="lbl" { "Attendees" } }
            div class="stat-box" { div id="os-conn" class="num" { "0" } div class="lbl" { "Connections" } }
        }
        div class="card" {
            h3 { "Your Events" }
            div id="dash-events" {}
        }
    };

    let script = r#"
(async function initDash() {
  if (!vimsToken()) { location.href = '/auth/organiser/login'; return; }
  try {
    const data = await vimsApi('/organiser/overview');
    document.getElementById('org-title').textContent = data.organiser.name;
    document.getElementById('org-sub').textContent = data.organiser.organisation;
    document.getElementById('os-events').textContent = data.stats.totalEvents;
    document.getElementById('os-live').textContent = data.stats.liveEvents;
    document.getElementById('os-att').textContent = data.stats.totalAttendees;
    document.getElementById('os-conn').textContent = data.stats.totalConnections;
    document.getElementById('dash-events').innerHTML = (data.events || []).map(e => `
      <div class="list-row">
        <div>
          <b>${vimsEsc(e.name)}</b> <span class="pill ${e.status==='PUBLISHED'?'pill-live':'pill-warn'}">${vimsEsc(e.status)}</span>
          <div class="muted">${vimsEsc(e.venue)} · ${vimsEsc(e.attendeeCount)} joined</div>
        </div>
        <a href="/organiser/events" class="pill pill-gold" style="text-decoration:none;">View</a>
      </div>
    `).join('') || '<p class="muted">No events yet.</p>';
  } catch { location.href = '/auth/organiser/login'; }
})();
"#;

    page_shell("Organiser Home", PortalShell::Organiser("dashboard"), body, script)
}

async fn organiser_events_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Organised Events" }
            div id="org-ev-list" class="stack" { "Loading…" }
        }
        div id="org-members-card" class="card stack hidden" {
            div class="space-between" {
                h3 id="org-members-title" style="margin:0;" { "Members" }
                button type="button" class="btn btn-teal" style="width:auto;padding:7px 12px;font-size:11px;" onclick="exportMembersExcel()" { "Export Excel" }
            }
            div id="org-qr-wrap" class="qr-box hidden" {
                img id="org-ev-qr" alt="Event QR";
                small id="org-ev-url" style="color:#0E1F3D;font-weight:700;word-break:break-all;text-align:center;" {}
            }
            div id="org-members-list" class="stack" {}
        }
    };

    let script = r#"
let selectedEventId = null;
(async function loadEvents() {
  if (!vimsToken()) { location.href = '/auth/organiser/login'; return; }
  const res = await vimsApi('/organiser/events');
  document.getElementById('org-ev-list').innerHTML = (res.data || []).map(e => `
    <div class="list-row">
      <div>
        <b>${vimsEsc(e.name)}</b> <span class="pill ${e.status==='PUBLISHED'?'pill-live':'pill-warn'}">${vimsEsc(e.status)}</span>
        <div class="muted">${vimsEsc(e.venue)} · ${vimsEsc(e.attendeeCount)} members</div>
      </div>
      <button type="button" class="btn btn-primary" style="width:auto;padding:7px 10px;font-size:11px;" data-event-id="${vimsEsc(e.id)}" data-event-slug="${vimsEsc(e.slug)}" data-event-name="${vimsEsc(e.name)}">Open</button>
    </div>
  `).join('');
})();

document.getElementById('org-ev-list').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-event-id]');
  if (!btn) return;
  openEventMembers(
    btn.dataset.eventId || '',
    btn.dataset.eventSlug || '',
    btn.dataset.eventName || '',
  );
});

async function openEventMembers(id, slug, name) {
  selectedEventId = id;
  document.getElementById('org-members-card').classList.remove('hidden');
  document.getElementById('org-members-title').textContent = (name || '') + ' · Members';
  const checkInUrl = location.origin + '/e/' + encodeURIComponent(slug);
  document.getElementById('org-qr-wrap').classList.remove('hidden');
  document.getElementById('org-ev-qr').src = '/api/v1/qr/svg?data=' + encodeURIComponent(checkInUrl);
  document.getElementById('org-ev-url').textContent = checkInUrl;
  const res = await vimsApi('/organiser/events/' + encodeURIComponent(id) + '/members');
  document.getElementById('org-members-list').innerHTML = (res.data || []).map(m => `
    <div class="list-row">
      <div>
        <b>${vimsEsc(m.fullName)}</b>
        <div class="muted">${vimsEsc(m.company)} · ${vimsEsc(m.designation)}</div>
        <div class="muted">${vimsEsc(m.phone)} · ${vimsEsc(m.email)}</div>
      </div>
    </div>
  `).join('') || '<p class="muted">No members yet.</p>';
}

async function exportMembersExcel() {
  if (!selectedEventId) return;
  const res = await fetch('/api/v1/organiser/events/' + encodeURIComponent(selectedEventId) + '/export', {
    headers: { Authorization: 'Bearer ' + vimsToken() },
  });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'event-members.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  vimsToast('Members Excel exported!');
}
"#;

    page_shell("Events", PortalShell::Organiser("events"), body, script)
}

async fn organiser_create_event_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Create New Event" }
            div class="field" { label { "Event Title" } input id="ce-name" class="input" placeholder="e.g. Chennai Founders Summit 2026"; }
            div class="field" { label { "Venue" } input id="ce-venue" class="input" placeholder="e.g. ITC Grand Chola, Chennai"; }
            div class="grid-2" {
                div class="field" { label { "Start" } input id="ce-start" class="input" type="datetime-local" value="2026-12-31T10:00"; }
                div class="field" { label { "End" } input id="ce-end" class="input" type="datetime-local" value="2026-12-31T18:00"; }
            }
            div class="field" { label { "Description" } textarea id="ce-desc" rows="3" placeholder="Short event summary…"{} }
            button type="button" class="btn btn-gold" onclick="submitCreateEvent()" { "Create Event" }
            button type="button" id="btn-gen-qr" class="btn btn-teal hidden" onclick="showCreatedQr()" { "Generate Event QR" }
        }
        div id="created-qr-card" class="card stack hidden" {
            h3 { "Event Check-In QR" }
            div class="qr-box" {
                img id="created-qr-img" alt="Created Event QR";
                small id="created-qr-link" style="color:#0E1F3D;font-weight:800;word-break:break-all;text-align:center;" {}
            }
            button type="button" class="btn btn-outline" onclick="copyCreatedLink()" { "Copy Attendee Link" }
        }
    };

    let script = r#"
let createdSlug = null;
async function submitCreateEvent() {
  if (!vimsToken()) { location.href = '/auth/organiser/login'; return; }
  try {
    const res = await vimsApi('/organiser/events', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('ce-name').value.trim(),
        venue: document.getElementById('ce-venue').value.trim(),
        startAt: document.getElementById('ce-start').value,
        endAt: document.getElementById('ce-end').value,
        description: document.getElementById('ce-desc').value.trim(),
      }),
    });
    createdSlug = res.slug;
    vimsToast('Event created! Tap Generate Event QR when ready.');
    document.getElementById('btn-gen-qr').classList.remove('hidden');
  } catch (e) { vimsToast(e.message); }
}

function showCreatedQr() {
  if (!createdSlug) return;
  const link = location.origin + '/e/' + encodeURIComponent(createdSlug);
  document.getElementById('created-qr-img').src = '/api/v1/qr/svg?data=' + encodeURIComponent(link);
  document.getElementById('created-qr-link').textContent = link;
  document.getElementById('created-qr-card').classList.remove('hidden');
}

function copyCreatedLink() {
  const link = document.getElementById('created-qr-link').textContent;
  navigator.clipboard?.writeText(link);
  vimsToast('Link copied!');
}
"#;

    page_shell("Create Event", PortalShell::Organiser("new"), body, script)
}

async fn organiser_alerts_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Broadcast Live Alert" }
            div class="field" { label { "Event" } select id="al-event" {} }
            div class="field" { label { "Alert Title" } input id="al-title" class="input" placeholder="e.g. Keynote starting in Hall A"; }
            div class="field" { label { "Message" } textarea id="al-body" rows="3" placeholder="Live update for all attendees…"{} }
            button type="button" class="btn btn-teal" onclick="sendAlert()" { "Send Live Notification" }
        }
        div class="card stack" {
            h3 { "Sent Alerts" }
            div id="al-history" class="stack" {}
        }
    };

    let script = r#"
async function loadAlerts() {
  if (!vimsToken()) { location.href = '/auth/organiser/login'; return; }
  const [evs, anns] = await Promise.all([
    vimsApi('/organiser/events'),
    vimsApi('/organiser/announcements'),
  ]);
  document.getElementById('al-event').innerHTML = (evs.data || []).map(e =>
    `<option value="${vimsEsc(e.id)}">${vimsEsc(e.name)}</option>`
  ).join('');
  document.getElementById('al-history').innerHTML = (anns.data || []).map(a =>
    `<div class="list-row"><div><b>${vimsEsc(a.title)}</b><div class="muted">${vimsEsc(a.body)}</div><div class="muted">${vimsEsc(a.eventName)} · ${vimsEsc(a.recipientCount)} recipients</div></div></div>`
  ).join('') || '<p class="muted">No alerts sent yet.</p>';
}

async function sendAlert() {
  try {
    await vimsApi('/organiser/announcements', {
      method: 'POST',
      body: JSON.stringify({
        eventId: document.getElementById('al-event').value,
        title: document.getElementById('al-title').value.trim(),
        body: document.getElementById('al-body').value.trim(),
      }),
    });
    document.getElementById('al-title').value = '';
    document.getElementById('al-body').value = '';
    vimsToast('Live alert sent!');
    loadAlerts();
  } catch (e) { vimsToast(e.message); }
}
loadAlerts();
"#;

    page_shell("Live Alerts", PortalShell::Organiser("alerts"), body, script)
}

async fn organiser_invitations_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Invitation Studio" }
            div class="field" {
                label { "Prompt (Title, Date, Time, Venue)" }
                textarea id="inv-prompt" rows="2" placeholder="Title: VIMS TechSummit 2026, Date: 31 Dec 2026, Time: 10 AM - 6 PM, Venue: ITC Grand Chola Chennai"{}
            }
            button type="button" class="btn btn-gold" onclick="parseInvitePrompt()" { "Generate From Prompt" }
            div class="grid-2" {
                div class="field" { label { "Title" } input id="inv-title" class="input" value="VIMS TechSummit 2026"; }
                div class="field" { label { "Date" } input id="inv-date" class="input" value="31 Dec 2026"; }
            }
            div class="grid-2" {
                div class="field" { label { "Time" } input id="inv-time" class="input" value="10:00 AM - 6:00 PM"; }
                div class="field" { label { "Venue" } input id="inv-venue" class="input" value="ITC Grand Chola, Chennai"; }
            }
            div class="grid-2" {
                button type="button" class="btn btn-outline" onclick="setTheme(0)" { "Royal Navy" }
                button type="button" class="btn btn-outline" onclick="setTheme(1)" { "Obsidian Gold" }
                button type="button" class="btn btn-outline" onclick="setTheme(2)" { "Emerald Luxe" }
                button type="button" class="btn btn-outline" onclick="setTheme(3)" { "Ivory Editorial" }
            }
        }

        div id="inv-preview" class="hero-card stack" style="text-align:center;" {
            span class="pill pill-gold" { "YOU ARE INVITED" }
            h2 id="pv-title" style="font-size:22px;margin:6px 0;" { "VIMS TechSummit 2026" }
            div id="pv-dt" style="font-size:13px;font-weight:700;" { "31 Dec 2026 · 10:00 AM - 6:00 PM" }
            div id="pv-venue" class="muted" style="color:inherit;opacity:.85;" { "ITC Grand Chola, Chennai" }
            div class="qr-box" style="margin-top:8px;" {
                img id="pv-qr" src="/api/v1/qr/svg?data=http://localhost:3002/e/techsummit-2026-demo" alt="Invite QR";
                small style="color:#0E1F3D;font-weight:800;" { "Scan to Check In & View Event Details" }
            }
            div class="grid-2" {
                button type="button" class="btn btn-gold" onclick="copyInviteLink()" { "Copy Link" }
                button type="button" class="btn btn-teal" onclick="shareInvite()" { "Share" }
            }
        }
    };

    let script = r#"
const THEMES = [
  'linear-gradient(135deg,#0E1F3D,#1B3B7A)',
  'linear-gradient(135deg,#090D16,#1E293B)',
  'linear-gradient(135deg,#062C2B,#0D9488)',
  'linear-gradient(135deg,#F7F4EE,#E6DEC8);color:#0E1F3D',
];
function syncPreview() {
  const t = document.getElementById('inv-title').value;
  const d = document.getElementById('inv-date').value;
  const tm = document.getElementById('inv-time').value;
  const v = document.getElementById('inv-venue').value;
  document.getElementById('pv-title').textContent = t;
  document.getElementById('pv-dt').textContent = d + ' · ' + tm;
  document.getElementById('pv-venue').textContent = v;
  const link = location.origin + '/e/techsummit-2026-demo';
  document.getElementById('pv-qr').src = '/api/v1/qr/svg?data=' + encodeURIComponent(link);
}
['inv-title','inv-date','inv-time','inv-venue'].forEach(id => document.getElementById(id).addEventListener('input', syncPreview));
function setTheme(i) {
  const el = document.getElementById('inv-preview');
  el.style.background = THEMES[i].split(';')[0];
  el.style.color = i === 3 ? '#0E1F3D' : '#F7F4EE';
}
function parseInvitePrompt() {
  const raw = document.getElementById('inv-prompt').value;
  const grab = (k) => { const m = raw.match(new RegExp(k + ':\\s*([^,\\n]+)', 'i')); return m ? m[1].trim() : ''; };
  if (grab('Title')) document.getElementById('inv-title').value = grab('Title');
  if (grab('Date')) document.getElementById('inv-date').value = grab('Date');
  if (grab('Time')) document.getElementById('inv-time').value = grab('Time');
  if (grab('Venue')) document.getElementById('inv-venue').value = grab('Venue');
  syncPreview();
  vimsToast('Invitation updated!');
}
function copyInviteLink() {
  navigator.clipboard?.writeText(location.origin + '/e/techsummit-2026-demo');
  vimsToast('Invite link copied!');
}
function shareInvite() {
  const url = location.origin + '/e/techsummit-2026-demo';
  if (navigator.share) navigator.share({ title: document.getElementById('inv-title').value, url }).catch(() => {});
  else copyInviteLink();
}
syncPreview();
"#;

    page_shell("Invitations", PortalShell::Organiser("invitations"), body, script)
}

async fn organiser_account_page() -> Markup {
    let body = html! {
        div class="hero-card stack" {
            span class="pill pill-gold" { "ORGANISER BUSINESS CARD" }
            h2 id="acc-name" style="margin:4px 0 0;font-size:22px;" { "Loading…" }
            div id="acc-org" style="font-size:13px;font-weight:700;color:#D4B483;" {}
            div id="acc-contact" class="muted" style="color:#CBD5E1;" {}
            button type="button" class="btn btn-danger" style="margin-top:8px;" onclick="vimsConfirmSignOut()" { "Sign Out" }
        }
    };
    let script = r#"
(async function loadAcc() {
  if (!vimsToken()) { location.href = '/auth/organiser/login'; return; }
  const data = await vimsApi('/organiser/overview');
  const o = data.organiser;
  document.getElementById('acc-name').textContent = o.name;
  document.getElementById('acc-org').textContent = o.organisation;
  document.getElementById('acc-contact').textContent = o.email + ' · ' + o.mobile;
})();
"#;
    page_shell("Profile", PortalShell::Organiser("account"), body, script)
}
