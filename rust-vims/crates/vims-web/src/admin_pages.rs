use axum::{routing::get, Router};
use maud::{html, Markup};

use crate::layout::{page_shell, PortalShell};

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/auth/super-admin/login", get(admin_login_page))
        .route("/admin/overview", get(admin_overview_page))
        .route("/admin/events", get(admin_events_page))
        .route("/admin/organisers", get(admin_organisers_page))
        .route("/admin/audit", get(admin_audit_page))
}

async fn admin_login_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            span class="pill pill-gold" { "SUPER ADMIN PORTAL" }
            h2 style="margin-top:8px;" { "Admin Sign In" }
            p class="muted" style="color:#CBD5E1;margin:0;" {
                "Platform governance, live event monitoring, organiser & attendee analytics, and exports."
            }
        }
        div class="card stack" {
            div class="field" { label { "Admin Email" } input id="sa-email" class="input" type="email" placeholder="admin@vims.events"; }
            div class="field" { label { "Password" } input id="sa-pass" class="input" type="password" placeholder="Enter admin password"; }
            button type="button" class="btn btn-gold" onclick="saLogin()" { "Sign In to Admin Console →" }
            div id="sa-err" class="alert-err hidden" {}
        }
    };

    let script = r##"
async function saLogin() {
  const errEl = document.getElementById('sa-err');
  errEl.classList.add('hidden');
  try {
    const res = await vimsApi('/auth/super-admin/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('sa-email').value.trim(),
        password: document.getElementById('sa-pass').value,
      }),
    });
    vimsSetSession(res.accessToken, res.user, 'super-admin');
    location.href = '/admin/overview';
  } catch (e) {
    errEl.textContent = e.message;
    errEl.classList.remove('hidden');
  }
}
"##;
    page_shell("Super Admin Login", PortalShell::Public, body, script)
}

async fn admin_overview_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            div class="space-between" style="flex-wrap:wrap;gap:10px;" {
                div {
                    div class="row" {
                        span class="pulse-dot" {}
                        span class="pill pill-live" { "PLATFORM CONTROL CENTER" }
                    }
                    h2 style="margin-top:8px;font-size:22px;" { "Super Admin Analytics & Live Monitor" }
                    p class="muted" style="color:#CBD5E1;margin:0;" {
                        "Real-time organisers & attendees charts, live events monitoring, request approvals, and per-event Excel exports."
                    }
                }
                div class="row" style="flex-wrap:wrap;" {
                    button type="button" class="btn btn-gold btn-sm" onclick="vimsToggleAdminNotifs(true)" { "Notifications & Requests" }
                    button type="button" class="btn btn-outline btn-sm" style="color:#F5F0E6;border-color:rgba(255,255,255,0.25);" onclick="initSaOverview()" { "Refresh" }
                }
            }
        }

        // 6 Executive KPI Cards
        div class="admin-kpi-grid" {
            div class="kpi-tile" onclick="location.href='/admin/events'" {
                div class="k-lbl" { "Live Events" }
                div id="k-live" class="k-num" style="color:#10B981;" { "0" }
                div id="k-live-sub" class="k-sub" { "of 0 total" }
            }
            div class="kpi-tile" onclick="location.href='/admin/events'" {
                div class="k-lbl" { "Pending Requests" }
                div id="k-pend" class="k-num" style="color:#F59E0B;" { "0" }
                div id="k-pend-sub" class="k-sub" { "events + org apps" }
            }
            div class="kpi-tile" onclick="location.href='/admin/organisers'" {
                div class="k-lbl" { "Organisers" }
                div id="k-org" class="k-num" style="color:var(--gold);" { "0" }
                div id="k-org-sub" class="k-sub" { "0 active" }
            }
            div class="kpi-tile" onclick="location.href='/admin/organisers'" {
                div class="k-lbl" { "Attendees" }
                div id="k-att" class="k-num" style="color:var(--teal);" { "0" }
                div id="k-att-sub" class="k-sub" { "0% checked in" }
            }
            div class="kpi-tile" onclick="location.href='/admin/overview'" {
                div class="k-lbl" { "Connections" }
                div id="k-conn" class="k-num" style="color:#60A5FA;" { "0" }
                div id="k-conn-sub" class="k-sub" { "accepted matches" }
            }
            div class="kpi-tile" onclick="location.href='/admin/organisers'" {
                div class="k-lbl" { "Total Users" }
                div id="k-users" class="k-num" { "0" }
                div id="k-users-sub" class="k-sub" { "0 blocked" }
            }
        }

        // Live Events Happening Now / Active Monitor
        div class="card stack" {
            div class="space-between" style="flex-wrap:wrap;" {
                div {
                    div class="row" {
                        span class="pulse-dot" {}
                        h2 style="margin:0;" { "Live Events Happening Now" }
                    }
                    div class="muted" { "Published & currently active events with live attendance, check-in progress, QR, broadcast & specific-event Excel export." }
                }
                a href="/admin/events" class="btn btn-outline btn-sm" { "Manage All Events →" }
            }
            div id="live-events-grid" class="admin-grid-3" {
                p class="muted" { "Loading live events…" }
            }
        }

        // Pending Organiser Event Requests Quick Queue
        div id="pending-reqs-card" class="card stack" {
            div class="space-between" style="flex-wrap:wrap;" {
                div {
                    h2 style="margin:0;" { "Pending Event Requests from Organisers" }
                    div class="muted" { "Approve to publish immediately & unlock Event QR, or reject with feedback." }
                }
                span id="pending-badge-pill" class="pill pill-warn" { "0 Pending" }
            }
            div id="pending-reqs-list" class="stack" {
                p class="muted" { "Checking pending requests…" }
            }
        }

        // Analytical Charts Row 1: Registrations/Connections Trend + Event Status Donut
        div class="admin-grid-2" {
            div class="card stack" {
                div class="space-between" {
                    div {
                        h2 style="margin:0;" { "Attendee & Connection Growth Trend" }
                        div class="muted" { "Daily attendee registrations (teal) & accepted connections (gold)" }
                    }
                    span class="pill pill-live" { "14-DAY" }
                }
                div id="chart-trend" { p class="muted" { "Loading chart…" } }
            }
            div class="card stack" {
                div class="space-between" {
                    div {
                        h2 style="margin:0;" { "Event Status & Platform Health" }
                        div class="muted" { "Distribution of live, pending, draft & rejected events" }
                    }
                    span class="pill pill-gold" { "BREAKDOWN" }
                }
                div id="chart-donut" { p class="muted" { "Loading chart…" } }
            }
        }

        // Analytical Charts Row 2: Organiser Performance + Attendee Turnout by Event
        div class="admin-grid-2" {
            div class="card stack" {
                div class="space-between" {
                    div {
                        h2 style="margin:0;" { "Organiser Analytics" }
                        div class="muted" { "Top organisers ranked by attendees, live events & connections" }
                    }
                    button type="button" class="btn btn-outline btn-sm" onclick="vimsDownloadFile('/admin/export/organisers','vims-organisers.xlsx')" { "Export .xlsx" }
                }
                div id="chart-organisers" { p class="muted" { "Loading chart…" } }
            }
            div class="card stack" {
                div class="space-between" {
                    div {
                        h2 style="margin:0;" { "Attendee Turnout & Check-In by Event" }
                        div class="muted" { "Registered vs Checked-In attendees per event" }
                    }
                    button type="button" class="btn btn-outline btn-sm" onclick="vimsDownloadFile('/admin/export/attendees','vims-attendees.xlsx')" { "Export .xlsx" }
                }
                div id="chart-attendees" { p class="muted" { "Loading chart…" } }
            }
        }

        // Analytical Charts Row 3: Industry Breakdown + Specific Event Export Hub
        div class="admin-grid-2" {
            div class="card stack" {
                h2 style="margin:0;" { "Attendee Industry Breakdown" }
                div class="muted" { "Dominant industries represented across platform attendees" }
                div id="chart-industries" { p class="muted" { "Loading chart…" } }
            }
            div class="card stack" {
                h2 style="margin:0;" { "Data Export Center (.xlsx)" }
                div class="muted" { "Export specific event organiser + attendee details, or download full platform datasets." }
                div class="field" style="margin-top:6px;" {
                    label { "Select Specific Event (Organiser + Attendees + Connections)" }
                    select id="export-event-select" class="input" {
                        option value="" { "Loading events…" }
                    }
                }
                button type="button" class="btn btn-gold" onclick="exportSelectedEvent()" { "Export Selected Event (Organiser + Attendees .xlsx)" }
                div class="grid-3" style="margin-top:4px;" {
                    button type="button" class="btn btn-teal btn-sm" style="width:100%;" onclick="vimsDownloadFile('/admin/export/organisers','vims-organisers.xlsx')" { "All Organisers" }
                    button type="button" class="btn btn-primary btn-sm" style="width:100%;" onclick="vimsDownloadFile('/admin/export/events','vims-events.xlsx')" { "All Events" }
                    button type="button" class="btn btn-outline btn-sm" style="width:100%;" onclick="vimsDownloadFile('/admin/export/attendees','vims-attendees.xlsx')" { "All Attendees" }
                }
            }
        }

        // Reusable Modal for QR & Broadcast
        div id="ov-modal" class="modal-backdrop hidden" onclick="if(event.target===this)closeOvModal()" {
            div class="modal-card stack" {
                div class="space-between" {
                    h2 id="ov-modal-title" style="margin:0;" { "Details" }
                    button type="button" class="btn btn-outline btn-sm" onclick="closeOvModal()" { "Close" }
                }
                div id="ov-modal-body" class="stack" {}
            }
        }
    };

    let script = r##"
let __ovAnalytics = null;
let __ovEvents = [];

function closeOvModal() { document.getElementById('ov-modal').classList.add('hidden'); }
function openOvModal(title, html) {
  document.getElementById('ov-modal-title').textContent = title;
  document.getElementById('ov-modal-body').innerHTML = html;
  document.getElementById('ov-modal').classList.remove('hidden');
}

function renderTrendSvg(regTrend, connTrend) {
  const daysSet = new Set([...(regTrend || []).map(x => x.day), ...(connTrend || []).map(x => x.day)]);
  const days = Array.from(daysSet).sort();
  if (!days.length) {
    return '<p class="muted" style="padding:18px 0;text-align:center;">No registration activity recorded yet.</p>';
  }
  const regMap = Object.fromEntries((regTrend || []).map(x => [x.day, Number(x.count || 0)]));
  const connMap = Object.fromEntries((connTrend || []).map(x => [x.day, Number(x.count || 0)]));
  const rVals = days.map(d => regMap[d] || 0);
  const cVals = days.map(d => connMap[d] || 0);
  const maxV = Math.max(1, ...rVals, ...cVals);
  const W = 480, H = 175, padL = 30, padR = 14, padT = 16, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const xAt = i => days.length === 1 ? padL + plotW / 2 : padL + (i / (days.length - 1)) * plotW;
  const yAt = v => padT + plotH - (v / maxV) * plotH;

  const rPts = rVals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
  const cPts = cVals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
  const rArea = `${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${rPts} ${xAt(days.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;

  const gridLines = [0, 0.5, 1].map(f => {
    const y = (padT + plotH - f * plotH).toFixed(1);
    const lbl = Math.round(maxV * f);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3 3"/>
            <text x="${padL - 6}" y="${Number(y) + 3}" fill="#94A3B8" font-size="9" text-anchor="end">${lbl}</text>`;
  }).join('');

  const xLabels = days.map((d, i) => {
    if (days.length > 7 && i % 2 !== 0 && i !== days.length - 1) return '';
    return `<text x="${xAt(i).toFixed(1)}" y="${H - 8}" fill="#94A3B8" font-size="9" text-anchor="middle">${vimsEsc(String(d || '').slice(5))}</text>`;
  }).join('');

  const rDots = rVals.map((v, i) => `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(v).toFixed(1)}" r="3.5" fill="#14B8A6"><title>${vimsEsc(days[i])}: ${Number(v)} attendees</title></circle>`).join('');
  const cDots = cVals.map((v, i) => `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(v).toFixed(1)}" r="3.2" fill="#D4B483"><title>${vimsEsc(days[i])}: ${Number(v)} connections</title></circle>`).join('');

  return `<svg class="svg-chart" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="vimsTealArea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#14B8A6" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="#14B8A6" stop-opacity="0.02"/>
      </linearGradient>
    </defs>
    ${gridLines}
    <polygon points="${rArea}" fill="url(#vimsTealArea)"/>
    <polyline points="${rPts}" fill="none" stroke="#14B8A6" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <polyline points="${cPts}" fill="none" stroke="#D4B483" stroke-width="2.2" stroke-dasharray="4 3" stroke-linejoin="round"/>
    ${rDots}${cDots}${xLabels}
  </svg>
  <div class="row" style="justify-content:center;gap:16px;font-size:11px;color:var(--muted);">
    <span><b style="color:#14B8A6;">●</b> Attendee Registrations (${rVals.reduce((a,b)=>a+b,0)})</span>
    <span><b style="color:#D4B483;">●</b> Connections (${cVals.reduce((a,b)=>a+b,0)})</span>
  </div>`;
}

function renderStatusDonut(a) {
  const s = a.eventsByStatus || {};
  const segs = [
    { label: 'Live / Published', val: Number(s.published || 0), color: '#10B981' },
    { label: 'Pending Approval', val: Number(s.pending || 0), color: '#F59E0B' },
    { label: 'Draft', val: Number(s.draft || 0), color: '#60A5FA' },
    { label: 'Rejected', val: Number(s.rejected || 0), color: '#F43F5E' },
  ];
  const total = segs.reduce((acc, x) => acc + x.val, 0);
  const r = 52, cx = 74, cy = 74, circ = 2 * Math.PI * r;
  let offset = 0;
  const arcs = total > 0 ? segs.filter(x => x.val > 0).map(x => {
    const dash = (x.val / total) * circ;
    const html = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${x.color}" stroke-width="18"
      stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 ${cx} ${cy})"/>`;
    offset += dash;
    return html;
  }).join('') : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="18"/>`;

  const legend = segs.map(x => {
    const pct = total > 0 ? Math.round((x.val / total) * 100) : 0;
    return `<div class="space-between" style="font-size:12px;">
      <span class="row" style="gap:6px;"><span style="width:10px;height:10px;border-radius:3px;background:${x.color};display:inline-block;"></span>${x.label}</span>
      <b>${x.val} <span class="muted">(${pct}%)</span></b>
    </div>`;
  }).join('');

  return `<div class="row" style="gap:18px;flex-wrap:wrap;align-items:center;">
    <svg width="148" height="148" viewBox="0 0 148 148" style="flex-shrink:0;">
      ${arcs}
      <text x="${cx}" y="${cy - 3}" text-anchor="middle" fill="var(--text)" font-size="22" font-weight="900">${total}</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#94A3B8" font-size="9" font-weight="700">EVENTS</text>
    </svg>
    <div class="stack" style="flex:1;min-width:160px;gap:8px;">
      ${legend}
      <div class="space-between" style="border-top:1px solid var(--border);padding-top:6px;font-size:11.5px;">
        <span class="muted">Open Tickets / DPDP Deletions</span>
        <b>${Number(a.openSupportTickets || 0)} / ${Number(a.pendingDeletionRequests || 0)}</b>
      </div>
    </div>
  </div>`;
}

function renderOrganiserChart(list) {
  if (!list || !list.length) return '<p class="muted">No organisers yet.</p>';
  const maxScore = Math.max(1, ...list.map(o => Number(o.attendeeCount || 0) + Number(o.eventCount || 0) * 2));
  return list.slice(0, 6).map(o => {
    const score = Number(o.attendeeCount || 0) + Number(o.eventCount || 0) * 2;
    const pct = Math.max(8, Math.round((score / maxScore) * 100));
    return `<div class="bar-row">
      <div class="space-between" style="font-size:12px;">
        <span><b>${vimsEsc(o.organisation || o.name)}</b> <span class="muted">(${vimsEsc(o.name)})</span></span>
        <span class="muted"><b style="color:var(--gold);">${Number(o.eventCount || 0)}</b> ev · <b style="color:var(--teal);">${Number(o.attendeeCount || 0)}</b> att · <b>${Number(o.connectionCount || 0)}</b> conn</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:linear-gradient(90deg,#0D9488,#D4B483);"></div></div>
    </div>`;
  }).join('');
}

function renderAttendeeEventChart(list) {
  if (!list || !list.length) return '<p class="muted">No event attendance data yet.</p>';
  const maxAtt = Math.max(1, ...list.map(e => Number(e.attendeeCount || 0)));
  return list.slice(0, 6).map(e => {
    const reg = Number(e.attendeeCount || 0);
    const ci = Number(e.checkedInCount || 0);
    const pctReg = Math.max(reg > 0 ? 10 : 3, Math.round((reg / maxAtt) * 100));
    const pctCi = reg > 0 ? Math.round((ci / reg) * 100) : 0;
    return `<div class="bar-row">
      <div class="space-between" style="font-size:12px;">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:58%;"><b>${vimsEsc(e.name)}</b></span>
        <span class="muted"><b style="color:var(--teal);">${reg}</b> reg · <b style="color:#10B981;">${ci}</b> in (${pctCi}%)</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${pctReg}%;background:linear-gradient(90deg,#2563EB,#14B8A6);"></div></div>
    </div>`;
  }).join('');
}

function renderIndustriesChart(list) {
  if (!list || !list.length) return '<p class="muted">No attendee industry data yet.</p>';
  const total = Math.max(1, list.reduce((s, x) => s + Number(x.count || 0), 0));
  const palette = ['#14B8A6', '#D4B483', '#60A5FA', '#A78BFA', '#F472B6', '#34D399', '#FBBF24', '#FB7185'];
  return list.map((x, idx) => {
    const pct = Math.round((Number(x.count || 0) / total) * 100);
    return `<div class="bar-row">
      <div class="space-between" style="font-size:12px;">
        <b>${vimsEsc(x.industry)}</b>
        <span class="muted">${Number(x.count || 0)} (${pct}%)</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(5, pct)}%;background:${palette[idx % palette.length]};"></div></div>
    </div>`;
  }).join('');
}

function safeQrDataUrl(url) {
  return (typeof url === 'string' && url.startsWith('data:image/')) ? vimsEsc(url) : '';
}

async function openEventQrModal(evId) {
  try {
    const q = await vimsApi('/admin/events/' + encodeURIComponent(evId) + '/qr', { method: 'POST' });
    const safeImg = safeQrDataUrl(q.qrDataUrl);
    openOvModal('Event QR · ' + (q.name || ''), `
      <div class="qr-box">
        ${safeImg ? `<img src="${safeImg}" alt="Event QR" style="width:200px;height:200px;"/>` : '<p class="muted">QR unavailable</p>'}
        <div style="color:#0A1628;font-weight:800;font-size:13px;">${vimsEsc(q.name)}</div>
        <div style="color:#5C6B82;font-size:11px;">${vimsEsc(q.venue)}</div>
      </div>
      <div class="muted" style="word-break:break-all;">Check-in Link: <b>${vimsEsc(q.qrUrl)}</b></div>
    `);
  } catch (e) { vimsToast(e.message); }
}

function openBroadcastModal(evId, evName) {
  openOvModal('Broadcast Live Alert · ' + (evName || ''), `
    <div class="field"><label>Alert Title</label><input id="bc-title" class="input" placeholder="e.g. Keynote starting in Hall A"/></div>
    <div class="field"><label>Message Body</label><textarea id="bc-body" class="input" rows="3" placeholder="Message to all attendees of this event…"></textarea></div>
    <button type="button" class="btn btn-teal" data-ov-action="send-broadcast" data-event-id="${vimsEsc(evId)}">Send Live Broadcast →</button>
  `);
}

async function sendAdminBroadcast(evId) {
  const title = document.getElementById('bc-title').value.trim();
  const body = document.getElementById('bc-body').value.trim();
  if (!title || !body) { vimsToast('Enter both title and message.'); return; }
  try {
    const res = await vimsApi('/admin/announcements', { method: 'POST', body: JSON.stringify({ eventId: evId, title, body }) });
    closeOvModal();
    vimsToast(res.message || 'Broadcast sent!');
  } catch (e) { vimsToast(e.message); }
}

function exportSelectedEvent() {
  const id = document.getElementById('export-event-select').value;
  if (!id) { vimsToast('Please select an event first.'); return; }
  vimsDownloadFile('/admin/export/event/' + encodeURIComponent(id), 'vims-event-report.xlsx');
}

async function ovDecideEvent(id, action) {
  const encId = encodeURIComponent(id);
  try {
    if (action === 'approve') {
      await vimsApi('/admin/events/' + encId + '/approve', { method: 'POST', body: '{}' });
      vimsToast('Event approved & published!');
    } else {
      const reason = prompt('Enter rejection reason (min 3 chars):', 'Please update event schedule/details');
      if (!reason || reason.trim().length < 3) return;
      await vimsApi('/admin/events/' + encId + '/reject', { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      vimsToast('Event rejected.');
    }
    initSaOverview();
    vimsRefreshAdminNotifBadge();
  } catch (e) { vimsToast(e.message); }
}

async function initSaOverview() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  try {
    const [a, evRes] = await Promise.all([
      vimsApi('/admin/analytics'),
      vimsApi('/admin/events?pageSize=100'),
    ]);
    __ovAnalytics = a;
    __ovEvents = evRes.data || [];

    const checkRate = a.totalAttendees > 0 ? Math.round((a.totalCheckedIn / a.totalAttendees) * 100) : 0;
    const pendTotal = (a.pendingEvents || 0) + (a.pendingOrganiserApplications || 0);
    document.getElementById('k-live').textContent = a.publishedEvents || 0;
    document.getElementById('k-live-sub').textContent = `of ${a.totalEvents || 0} total`;
    document.getElementById('k-pend').textContent = pendTotal;
    document.getElementById('k-pend-sub').textContent = `${a.pendingEvents || 0} events · ${a.pendingOrganiserApplications || 0} org apps`;
    document.getElementById('k-org').textContent = a.totalOrganisers || 0;
    document.getElementById('k-org-sub').textContent = `${a.activeOrganisers || 0} active · ${a.suspendedOrganisers || 0} suspended`;
    document.getElementById('k-att').textContent = a.totalAttendees || 0;
    document.getElementById('k-att-sub').textContent = `${a.totalCheckedIn || 0} checked in (${checkRate}%)`;
    document.getElementById('k-conn').textContent = a.totalConnections || 0;
    document.getElementById('k-conn-sub').textContent = `${a.totalAnnouncements || 0} announcements sent`;
    document.getElementById('k-users').textContent = a.totalUsers || 0;
    document.getElementById('k-users-sub').textContent = `${a.activeUsers || 0} active · ${a.blockedUsers || 0} blocked`;

    // Live Events Monitor
    const live = a.liveEvents || [];
    const liveBox = document.getElementById('live-events-grid');
    liveBox.innerHTML = live.length ? live.map(e => {
      const cap = e.expectedCount || Math.max(e.attendeeCount || 1, 50);
      const pct = Math.min(100, Math.round(((e.attendeeCount || 0) / cap) * 100));
      return `<div class="live-ev-card">
        <div class="space-between">
          <span class="pill pill-live">${e.isHappeningNow ? '● HAPPENING NOW' : '● LIVE'}</span>
          <span class="muted" style="font-size:10.5px;">${vimsEsc(String(e.startAt || '').slice(0, 10))}</span>
        </div>
        <b style="font-size:14.5px;">${vimsEsc(e.name)}</b>
        <div class="muted">${vimsEsc(e.organisation)} (${vimsEsc(e.organiserName)}) · ${vimsEsc(e.venue)}</div>
        <div class="space-between" style="font-size:11.5px;margin-top:2px;">
          <span><b style="color:var(--teal);">${Number(e.attendeeCount || 0)}</b> attendees · <b>${Number(e.checkedInCount || 0)}</b> checked-in</span>
          <span><b style="color:var(--gold);">${Number(e.connectionCount || 0)}</b> conns</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, pct)}%;background:#10B981;"></div></div>
        <div class="row" style="flex-wrap:wrap;margin-top:4px;">
          <button type="button" class="btn btn-gold btn-sm" style="flex:1;" data-ov-action="export-event" data-event-id="${vimsEsc(e.id)}" data-event-slug="${vimsEsc(e.slug)}">Export .xlsx</button>
          <button type="button" class="btn btn-outline btn-sm" data-ov-action="qr" data-event-id="${vimsEsc(e.id)}">QR</button>
          <button type="button" class="btn btn-teal btn-sm" data-ov-action="broadcast" data-event-id="${vimsEsc(e.id)}" data-event-name="${vimsEsc(e.name)}">Alert</button>
        </div>
      </div>`;
    }).join('') : '<p class="muted">No live published events right now.</p>';

    // Pending Event Requests
    const pendingEvs = __ovEvents.filter(e => e.status === 'PENDING_APPROVAL');
    document.getElementById('pending-badge-pill').textContent = pendingEvs.length + ' Pending';
    document.getElementById('pending-reqs-list').innerHTML = pendingEvs.length ? pendingEvs.map(e => `
      <div class="list-row" style="flex-wrap:wrap;">
        <div style="flex:1;min-width:220px;">
          <div class="row"><span class="pill pill-warn">EVENT REQUEST</span><b>${vimsEsc(e.name)}</b></div>
          <div class="muted" style="margin-top:3px;">Organiser: <b>${vimsEsc(e.organiserName)}</b> (${vimsEsc(e.organisation)}) · ${vimsEsc(e.venue)} · ${vimsEsc(String(e.startAt || '').slice(0, 16).replace('T', ' '))}</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-teal btn-sm" data-ov-action="decide-event" data-event-id="${vimsEsc(e.id)}" data-decision="approve">Approve &amp; Publish</button>
          <button type="button" class="btn btn-danger btn-sm" data-ov-action="decide-event" data-event-id="${vimsEsc(e.id)}" data-decision="reject">Reject</button>
        </div>
      </div>
    `).join('') : '<p class="muted" style="margin:4px 0;">No pending event requests from organisers right now.</p>';

    // Charts
    document.getElementById('chart-trend').innerHTML = renderTrendSvg(a.registrationTrend, a.connectionTrend);
    document.getElementById('chart-donut').innerHTML = renderStatusDonut(a);
    document.getElementById('chart-organisers').innerHTML = renderOrganiserChart(a.organiserStats);
    document.getElementById('chart-attendees').innerHTML = renderAttendeeEventChart(a.attendeeByEvent);
    document.getElementById('chart-industries').innerHTML = renderIndustriesChart(a.attendeeIndustryBreakdown);

    // Export dropdown
    const sel = document.getElementById('export-event-select');
    sel.innerHTML = __ovEvents.length
      ? __ovEvents.map(e => `<option value="${vimsEsc(e.id)}">${vimsEsc(e.name)} — ${vimsEsc(e.organisation)} (${Number(e.attendeeCount || 0)} attendees)</option>`).join('')
      : '<option value="">No events available</option>';
  } catch (e) {
    if (String(e.message).includes('401') || String(e.message).includes('Unauthorized')) {
      location.href = '/auth/super-admin/login';
    } else {
      vimsToast('Error loading analytics: ' + e.message);
    }
  }
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-ov-action]');
  if (!btn) return;
  const act = btn.dataset.ovAction;
  const id = btn.dataset.eventId || '';
  if (act === 'export-event') {
    const safeSlug = String(btn.dataset.eventSlug || 'event').replace(/[^a-zA-Z0-9_-]/g, '');
    vimsDownloadFile('/admin/export/event/' + encodeURIComponent(id), 'vims-' + (safeSlug || 'event') + '.xlsx');
  } else if (act === 'qr') {
    openEventQrModal(id);
  } else if (act === 'broadcast') {
    openBroadcastModal(id, btn.dataset.eventName || '');
  } else if (act === 'send-broadcast') {
    sendAdminBroadcast(id);
  } else if (act === 'decide-event') {
    ovDecideEvent(id, btn.dataset.decision || '');
  }
});

window.__vimsAdminReload = initSaOverview;
initSaOverview();
"##;
    page_shell("Admin Overview", PortalShell::SuperAdmin("overview"), body, script)
}

async fn admin_events_page() -> Markup {
    let body = html! {
        div class="card stack" {
            div class="space-between" style="flex-wrap:wrap;gap:10px;" {
                div {
                    h2 style="margin:0;font-size:19px;" { "Events, Approvals & Organiser Requests" }
                    div class="muted" { "Add, edit, approve, reject, archive events, manage event attendees, broadcast alerts & export specific event reports." }
                }
                div class="row" style="flex-wrap:wrap;" {
                    button type="button" class="btn btn-gold btn-sm" onclick="openAddEventModal()" { "+ Add Event" }
                    button type="button" class="btn btn-outline btn-sm" onclick="vimsDownloadFile('/admin/export/events','vims-events.xlsx')" { "Export All Events .xlsx" }
                }
            }
            div class="chip-row" {
                button type="button" id="etab-all" class="chip-btn active" onclick="setEventsMainTab('all')" { "All Events" }
                button type="button" id="etab-pend" class="chip-btn" onclick="setEventsMainTab('pending')" { "Pending Event Requests" }
                button type="button" id="etab-apps" class="chip-btn" onclick="setEventsMainTab('apps')" { "Organiser Applications" }
            }
            div id="ev-filters" class="row" style="flex-wrap:wrap;" {
                input id="ev-search" class="input" style="flex:1;min-width:180px;" placeholder="Search event name, venue, or organiser…" oninput="renderEventsList()";
                select id="ev-status-filter" class="input" style="width:auto;min-width:140px;" onchange="renderEventsList()" {
                    option value="" { "All Statuses" }
                    option value="PUBLISHED" { "Live / Published" }
                    option value="PENDING_APPROVAL" { "Pending Approval" }
                    option value="DRAFT" { "Draft" }
                    option value="REJECTED" { "Rejected" }
                }
                select id="ev-org-filter" class="input" style="width:auto;min-width:160px;" onchange="renderEventsList()" {
                    option value="" { "All Organisers" }
                }
            }
        }

        div id="ev-content" class="stack" {
            div class="card" { p class="muted" { "Loading events…" } }
        }

        // Modal for Create/Edit Event, Event Attendees, QR, Broadcast
        div id="ev-modal" class="modal-backdrop hidden" onclick="if(event.target===this)closeEvModal()" {
            div class="modal-card stack" {
                div class="space-between" {
                    h2 id="ev-modal-title" style="margin:0;" { "Event" }
                    button type="button" class="btn btn-outline btn-sm" onclick="closeEvModal()" { "Close" }
                }
                div id="ev-modal-body" class="stack" {}
            }
        }
    };

    let script = r##"
let __allEvents = [];
let __allOrgs = [];
let __orgApps = [];
let __evMainTab = 'all';

function closeEvModal() { document.getElementById('ev-modal').classList.add('hidden'); }
function openEvModal(title, html) {
  document.getElementById('ev-modal-title').textContent = title;
  document.getElementById('ev-modal-body').innerHTML = html;
  document.getElementById('ev-modal').classList.remove('hidden');
}

function setEventsMainTab(tab) {
  __evMainTab = tab;
  ['all', 'pend', 'apps'].forEach(k => {
    const el = document.getElementById('etab-' + k);
    if (el) el.classList.toggle('active', (k === 'all' && tab === 'all') || (k === 'pend' && tab === 'pending') || (k === 'apps' && tab === 'apps'));
  });
  document.getElementById('ev-filters').classList.toggle('hidden', tab === 'apps');
  renderEventsList();
}

function orgSelectOptions(selectedId) {
  return __allOrgs.map(o => `<option value="${vimsEsc(o.id)}" ${o.id === selectedId ? 'selected' : ''}>${vimsEsc(o.organisation)} (${vimsEsc(o.name)})</option>`).join('');
}

function openAddEventModal() {
  const nowIso = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
  const endIso = new Date(Date.now() + 86400000 + 28800000).toISOString().slice(0, 16);
  openEvModal('Add New Event (Auto-Published)', `
    <div class="field"><label>Assign to Organiser</label><select id="ne-org" class="input">${orgSelectOptions('')}</select></div>
    <div class="field"><label>Event Name *</label><input id="ne-name" class="input" placeholder="e.g. Global FinTech Expo 2026"/></div>
    <div class="field"><label>Venue *</label><input id="ne-venue" class="input" placeholder="e.g. ITC Grand Chola, Chennai"/></div>
    <div class="grid-2">
      <div class="field"><label>Start Date &amp; Time</label><input id="ne-start" type="datetime-local" class="input" value="${nowIso}"/></div>
      <div class="field"><label>End Date &amp; Time</label><input id="ne-end" type="datetime-local" class="input" value="${endIso}"/></div>
    </div>
    <div class="field"><label>Expected Attendees</label><input id="ne-cap" type="number" class="input" value="200"/></div>
    <div class="field"><label>Description</label><textarea id="ne-desc" class="input" rows="3" placeholder="Brief overview of the event…"></textarea></div>
    <button type="button" class="btn btn-gold" onclick="submitCreateEvent()">Create &amp; Publish Event →</button>
  `);
}

async function submitCreateEvent() {
  const payload = {
    organiserId: document.getElementById('ne-org').value,
    name: document.getElementById('ne-name').value.trim(),
    venue: document.getElementById('ne-venue').value.trim(),
    startAt: document.getElementById('ne-start').value,
    endAt: document.getElementById('ne-end').value,
    expectedCount: Number(document.getElementById('ne-cap').value) || 100,
    description: document.getElementById('ne-desc').value.trim(),
  };
  if (!payload.name || !payload.venue) { vimsToast('Event name and venue are required.'); return; }
  try {
    await vimsApi('/admin/events', { method: 'POST', body: JSON.stringify(payload) });
    closeEvModal();
    vimsToast('Event created & published!');
    loadSaEvents();
  } catch (e) { vimsToast(e.message); }
}

function openEditEventModal(id) {
  const e = __allEvents.find(x => x.id === id);
  if (!e) return;
  const st = String(e.startAt || '').slice(0, 16);
  const en = String(e.endAt || '').slice(0, 16);
  openEvModal('Edit Event · ' + (e.name || ''), `
    <div class="field"><label>Organiser</label><select id="ee-org" class="input">${orgSelectOptions(e.organiserId)}</select></div>
    <div class="field"><label>Event Name</label><input id="ee-name" class="input" value="${vimsEsc(e.name)}"/></div>
    <div class="field"><label>Venue</label><input id="ee-venue" class="input" value="${vimsEsc(e.venue)}"/></div>
    <div class="grid-2">
      <div class="field"><label>Start</label><input id="ee-start" type="datetime-local" class="input" value="${vimsEsc(st)}"/></div>
      <div class="field"><label>End</label><input id="ee-end" type="datetime-local" class="input" value="${vimsEsc(en)}"/></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Expected Count</label><input id="ee-cap" type="number" class="input" value="${vimsEsc(e.expectedCount || '')}"/></div>
      <div class="field"><label>Status</label>
        <select id="ee-status" class="input">
          ${['PUBLISHED','PENDING_APPROVAL','DRAFT','REJECTED'].map(s => `<option value="${s}" ${e.status===s?'selected':''}>${s}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="field"><label>Description</label><textarea id="ee-desc" class="input" rows="3">${vimsEsc(e.description || '')}</textarea></div>
    <button type="button" class="btn btn-teal" data-ev-action="submit-edit" data-event-id="${vimsEsc(e.id)}">Save Changes</button>
  `);
}

async function submitEditEvent(id) {
  const payload = {
    organiserId: document.getElementById('ee-org').value,
    name: document.getElementById('ee-name').value.trim(),
    venue: document.getElementById('ee-venue').value.trim(),
    startAt: document.getElementById('ee-start').value,
    endAt: document.getElementById('ee-end').value,
    expectedCount: Number(document.getElementById('ee-cap').value) || null,
    status: document.getElementById('ee-status').value,
    description: document.getElementById('ee-desc').value.trim(),
  };
  try {
    await vimsApi('/admin/events/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(payload) });
    closeEvModal();
    vimsToast('Event updated!');
    loadSaEvents();
  } catch (e) { vimsToast(e.message); }
}

async function openEventAttendeesModal(evId, evName) {
  openEvModal('Event Attendees · ' + (evName || ''), '<p class="muted">Loading attendees…</p>');
  try {
    const res = await vimsApi('/admin/attendees?eventId=' + encodeURIComponent(evId) + '&pageSize=200');
    const list = res.data || [];
    const rows = list.length ? list.map(a => `
      <div class="list-row" style="flex-wrap:wrap;">
        <div style="flex:1;min-width:180px;">
          <b>${vimsEsc(a.fullName)}</b> <span class="pill ${a.isPaused?'pill-warn':'pill-live'}">${vimsEsc(a.role)}</span>
          <div class="muted">${vimsEsc(a.email)} · ${vimsEsc(a.phone || '')}</div>
          <div class="muted">${vimsEsc(a.designation)} @ ${vimsEsc(a.company)} (${vimsEsc(a.city)})</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-outline btn-sm" data-ev-action="toggle-att-pause" data-att-id="${vimsEsc(a.id)}" data-next-pause="${a.isPaused ? '0' : '1'}" data-event-id="${vimsEsc(evId)}" data-event-name="${vimsEsc(evName)}">${a.isPaused?'Resume':'Pause'}</button>
          <button type="button" class="btn btn-danger btn-sm" data-ev-action="remove-att" data-att-id="${vimsEsc(a.id)}" data-event-id="${vimsEsc(evId)}" data-event-name="${vimsEsc(evName)}">Delete</button>
        </div>
      </div>
    `).join('') : '<p class="muted">No attendees registered for this event yet.</p>';

    document.getElementById('ev-modal-body').innerHTML = `
      <div class="row" style="flex-wrap:wrap;">
        <button type="button" class="btn btn-gold btn-sm" data-ev-action="export-event" data-event-id="${vimsEsc(evId)}" data-event-slug="report">Export Organiser + Attendees .xlsx</button>
        <button type="button" class="btn btn-outline btn-sm" data-ev-action="toggle-add-att">+ Add Attendee</button>
      </div>
      <div id="add-att-box" class="card stack hidden" style="padding:12px;">
        <b style="font-size:13px;">Add Attendee to Event</b>
        <div class="grid-2">
          <input id="na-fn" class="input" placeholder="First Name *"/>
          <input id="na-ln" class="input" placeholder="Last Name"/>
        </div>
        <div class="grid-2">
          <input id="na-em" class="input" placeholder="Email *"/>
          <input id="na-ph" class="input" placeholder="Phone"/>
        </div>
        <div class="grid-2">
          <input id="na-co" class="input" placeholder="Company"/>
          <input id="na-dg" class="input" placeholder="Designation"/>
        </div>
        <button type="button" class="btn btn-teal btn-sm" data-ev-action="submit-add-att" data-event-id="${vimsEsc(evId)}" data-event-name="${vimsEsc(evName)}">Save Attendee</button>
      </div>
      <div class="stack" style="max-height:46vh;overflow-y:auto;">${rows}</div>
    `;
  } catch (e) {
    document.getElementById('ev-modal-body').innerHTML = `<p class="alert-err">${vimsEsc(e.message)}</p>`;
  }
}

async function submitAddAttendee(evId, evName) {
  const payload = {
    firstName: document.getElementById('na-fn').value.trim(),
    lastName: document.getElementById('na-ln').value.trim(),
    email: document.getElementById('na-em').value.trim(),
    phone: document.getElementById('na-ph').value.trim(),
    company: document.getElementById('na-co').value.trim(),
    designation: document.getElementById('na-dg').value.trim(),
  };
  if (!payload.firstName || !payload.email) { vimsToast('First name and email required.'); return; }
  try {
    await vimsApi('/admin/events/' + encodeURIComponent(evId) + '/attendees', { method: 'POST', body: JSON.stringify(payload) });
    vimsToast('Attendee added!');
    openEventAttendeesModal(evId, evName);
    loadSaEvents();
  } catch (e) { vimsToast(e.message); }
}

async function toggleAttPause(attId, pause, evId, evName) {
  try {
    await vimsApi('/admin/attendees/' + encodeURIComponent(attId) + '/pause', { method: 'PATCH', body: JSON.stringify({ isPaused: pause }) });
    vimsToast(pause ? 'Attendee paused' : 'Attendee resumed');
    openEventAttendeesModal(evId, evName);
  } catch (e) { vimsToast(e.message); }
}

async function removeAtt(attId, evId, evName) {
  if (!confirm('Permanently delete this attendee from the event?')) return;
  try {
    await vimsApi('/admin/attendees/' + encodeURIComponent(attId), { method: 'DELETE' });
    vimsToast('Attendee deleted.');
    openEventAttendeesModal(evId, evName);
    loadSaEvents();
  } catch (e) { vimsToast(e.message); }
}

async function decideEvent(id, action) {
  const encId = encodeURIComponent(id);
  try {
    if (action === 'approve') {
      await vimsApi('/admin/events/' + encId + '/approve', { method: 'POST', body: '{}' });
      vimsToast('Event approved & published!');
    } else {
      const reason = prompt('Enter rejection reason (min 3 chars):', 'Event details incomplete');
      if (!reason || reason.trim().length < 3) return;
      await vimsApi('/admin/events/' + encId + '/reject', { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      vimsToast('Event rejected.');
    }
    loadSaEvents();
    vimsRefreshAdminNotifBadge();
  } catch (e) { vimsToast(e.message); }
}

async function deleteEventItem(id, name) {
  if (!confirm(`Archive / Delete event "${name}"?`)) return;
  try {
    await vimsApi('/admin/events/' + encodeURIComponent(id), { method: 'DELETE' });
    vimsToast('Event deleted/archived.');
    loadSaEvents();
  } catch (e) { vimsToast(e.message); }
}

async function decideOrgApp(id, action) {
  const encId = encodeURIComponent(id);
  try {
    if (action === 'approve') {
      await vimsApi('/admin/organiser-applications/' + encId + '/approve', { method: 'PATCH' });
      vimsToast('Organiser application approved!');
    } else {
      const reason = prompt('Rejection reason (min 3 chars):', 'Verification pending');
      if (!reason || reason.trim().length < 3) return;
      await vimsApi('/admin/organiser-applications/' + encId + '/reject', { method: 'PATCH', body: JSON.stringify({ reason: reason.trim() }) });
      vimsToast('Organiser application rejected.');
    }
    loadSaEvents();
    vimsRefreshAdminNotifBadge();
  } catch (e) { vimsToast(e.message); }
}

async function showEvQr(id) {
  try {
    const q = await vimsApi('/admin/events/' + encodeURIComponent(id) + '/qr', { method: 'POST' });
    const safeImg = (typeof q.qrDataUrl === 'string' && q.qrDataUrl.startsWith('data:image/')) ? vimsEsc(q.qrDataUrl) : '';
    openEvModal('Event QR · ' + (q.name || ''), `
      <div class="qr-box">${safeImg ? `<img src="${safeImg}" style="width:200px;height:200px;"/>` : '<p class="muted">QR unavailable</p>'}</div>
      <div class="muted" style="word-break:break-all;">${vimsEsc(q.qrUrl)}</div>
    `);
  } catch (e) { vimsToast(e.message); }
}

function renderEventsList() {
  const box = document.getElementById('ev-content');
  if (__evMainTab === 'apps') {
    box.innerHTML = __orgApps.length ? __orgApps.map(a => `
      <div class="card stack">
        <div class="space-between" style="flex-wrap:wrap;">
          <div>
            <span class="pill ${a.status==='APPROVED'?'pill-live':a.status==='PENDING'?'pill-warn':'pill-red'}">${vimsEsc(a.status)}</span>
            <b style="margin-left:8px;font-size:15px;">${vimsEsc(a.contactName)} · ${vimsEsc(a.organisation)}</b>
            <div class="muted" style="margin-top:4px;">${vimsEsc(a.contactEmail)} · ${vimsEsc(a.contactMobile || '')}</div>
            ${a.description ? `<div class="muted" style="margin-top:4px;">${vimsEsc(a.description)}</div>` : ''}
          </div>
          ${a.status === 'PENDING' ? `<div class="row">
            <button type="button" class="btn btn-teal btn-sm" data-ev-action="decide-app" data-app-id="${vimsEsc(a.id)}" data-decision="approve">Approve Organiser</button>
            <button type="button" class="btn btn-danger btn-sm" data-ev-action="decide-app" data-app-id="${vimsEsc(a.id)}" data-decision="reject">Reject</button>
          </div>` : ''}
        </div>
      </div>
    `).join('') : '<div class="card"><p class="muted">No organiser applications found.</p></div>';
    return;
  }

  const q = (document.getElementById('ev-search').value || '').trim().toLowerCase();
  const stF = __evMainTab === 'pending' ? 'PENDING_APPROVAL' : document.getElementById('ev-status-filter').value;
  const orgF = document.getElementById('ev-org-filter').value;

  const list = __allEvents.filter(e => {
    if (stF && e.status !== stF) return false;
    if (orgF && e.organiserId !== orgF) return false;
    if (!q) return true;
    return [e.name, e.venue, e.organisation, e.organiserName].some(v => String(v || '').toLowerCase().includes(q));
  });

  box.innerHTML = list.length ? list.map(e => `
    <div class="card stack" style="gap:10px;">
      <div class="space-between" style="flex-wrap:wrap;gap:8px;">
        <div>
          <div class="row" style="flex-wrap:wrap;">
            <span class="pill ${e.status==='PUBLISHED'?'pill-live':e.status==='PENDING_APPROVAL'?'pill-warn':e.status==='DRAFT'?'pill-gold':'pill-red'}">${e.isHappeningNow ? '● LIVE NOW' : vimsEsc(e.status)}</span>
            <b style="font-size:15.5px;">${vimsEsc(e.name)}</b>
          </div>
          <div class="muted" style="margin-top:4px;">
            Organiser: <b>${vimsEsc(e.organiserName)}</b> (${vimsEsc(e.organisation)}) · ${vimsEsc(e.venue)} · ${vimsEsc(String(e.startAt || '').slice(0, 16).replace('T', ' '))}
          </div>
          <div class="muted" style="margin-top:2px;">
            Attendees: <b style="color:var(--teal);">${Number(e.attendeeCount || 0)}</b> (${Number(e.checkedInCount || 0)} checked-in) · Connections: <b style="color:var(--gold);">${Number(e.connectionCount || 0)}</b> · Capacity: ${vimsEsc(e.expectedCount || '—')}
          </div>
        </div>
        <div class="row" style="flex-wrap:wrap;">
          ${e.status === 'PENDING_APPROVAL' ? `
            <button type="button" class="btn btn-teal btn-sm" data-ev-action="decide-event" data-event-id="${vimsEsc(e.id)}" data-decision="approve">Approve</button>
            <button type="button" class="btn btn-danger btn-sm" data-ev-action="decide-event" data-event-id="${vimsEsc(e.id)}" data-decision="reject">Reject</button>
          ` : ''}
          <button type="button" class="btn btn-outline btn-sm" data-ev-action="edit-event" data-event-id="${vimsEsc(e.id)}">Edit</button>
          <button type="button" class="btn btn-outline btn-sm" data-ev-action="view-attendees" data-event-id="${vimsEsc(e.id)}" data-event-name="${vimsEsc(e.name)}">Attendees (${Number(e.attendeeCount || 0)})</button>
          <button type="button" class="btn btn-gold btn-sm" data-ev-action="export-event" data-event-id="${vimsEsc(e.id)}" data-event-slug="${vimsEsc(e.slug)}">Export .xlsx</button>
          ${e.status === 'PUBLISHED' ? `<button type="button" class="btn btn-outline btn-sm" data-ev-action="show-qr" data-event-id="${vimsEsc(e.id)}">QR</button>` : ''}
          <button type="button" class="btn btn-danger btn-sm" data-ev-action="delete-event" data-event-id="${vimsEsc(e.id)}" data-event-name="${vimsEsc(e.name)}">Delete</button>
        </div>
      </div>
    </div>
  `).join('') : '<div class="card"><p class="muted">No events match your current filters.</p></div>';
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-ev-action]');
  if (!btn) return;
  const act = btn.dataset.evAction;
  const evId = btn.dataset.eventId || '';
  const evName = btn.dataset.eventName || '';
  if (act === 'submit-edit') submitEditEvent(evId);
  else if (act === 'toggle-att-pause') toggleAttPause(btn.dataset.attId || '', btn.dataset.nextPause === '1', evId, evName);
  else if (act === 'remove-att') removeAtt(btn.dataset.attId || '', evId, evName);
  else if (act === 'toggle-add-att') document.getElementById('add-att-box')?.classList.toggle('hidden');
  else if (act === 'submit-add-att') submitAddAttendee(evId, evName);
  else if (act === 'decide-app') decideOrgApp(btn.dataset.appId || '', btn.dataset.decision || '');
  else if (act === 'decide-event') decideEvent(evId, btn.dataset.decision || '');
  else if (act === 'edit-event') openEditEventModal(evId);
  else if (act === 'view-attendees') openEventAttendeesModal(evId, evName);
  else if (act === 'export-event') {
    const safeSlug = String(btn.dataset.eventSlug || 'event').replace(/[^a-zA-Z0-9_-]/g, '');
    vimsDownloadFile('/admin/export/event/' + encodeURIComponent(evId), 'vims-' + (safeSlug || 'event') + '.xlsx');
  } else if (act === 'show-qr') showEvQr(evId);
  else if (act === 'delete-event') deleteEventItem(evId, evName);
});

async function loadSaEvents() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  try {
    const [evRes, orgRes, appRes] = await Promise.all([
      vimsApi('/admin/events?pageSize=200'),
      vimsApi('/admin/organisers?pageSize=200'),
      vimsApi('/admin/organiser-applications'),
    ]);
    __allEvents = evRes.data || [];
    __allOrgs = orgRes.data || [];
    __orgApps = appRes.data || [];

    const pendEv = __allEvents.filter(e => e.status === 'PENDING_APPROVAL').length;
    const pendApp = __orgApps.filter(a => a.status === 'PENDING').length;
    document.getElementById('etab-all').textContent = `All Events (${__allEvents.length})`;
    document.getElementById('etab-pend').textContent = `Pending Event Requests (${pendEv})`;
    document.getElementById('etab-apps').textContent = `Organiser Applications (${pendApp})`;

    const orgFilter = document.getElementById('ev-org-filter');
    const prevVal = orgFilter.value;
    orgFilter.innerHTML = '<option value="">All Organisers</option>' + orgSelectOptions(prevVal);

    renderEventsList();
  } catch (e) { vimsToast(e.message); }
}

window.__vimsAdminReload = loadSaEvents;
loadSaEvents();
"##;
    page_shell("Events & Requests", PortalShell::SuperAdmin("events"), body, script)
}

async fn admin_organisers_page() -> Markup {
    let body = html! {
        div class="card stack" {
            div class="space-between" style="flex-wrap:wrap;gap:10px;" {
                div {
                    h2 style="margin:0;font-size:19px;" { "Organisers, Users & Attendees Management" }
                    div class="muted" { "Full data handle: add, edit, suspend, unblock or delete organisers, platform users & event attendees, plus Excel exports." }
                }
                div class="row" style="flex-wrap:wrap;" {
                    button type="button" class="btn btn-gold btn-sm" onclick="openAddOrgModal()" { "+ Add Organiser" }
                    button type="button" class="btn btn-teal btn-sm" onclick="vimsDownloadFile('/admin/export/organisers','vims-organisers.xlsx')" { "Export Organisers .xlsx" }
                    button type="button" class="btn btn-outline btn-sm" onclick="vimsDownloadFile('/admin/export/attendees','vims-attendees.xlsx')" { "Export Attendees .xlsx" }
                }
            }
            div class="chip-row" {
                button type="button" id="otab-orgs" class="chip-btn active" onclick="setOrgTab('orgs')" { "Organisers" }
                button type="button" id="otab-users" class="chip-btn" onclick="setOrgTab('users')" { "All Platform Users" }
                button type="button" id="otab-atts" class="chip-btn" onclick="setOrgTab('atts')" { "Attendees Directory" }
            }
            div class="row" style="flex-wrap:wrap;" {
                input id="org-search" class="input" style="flex:1;min-width:180px;" placeholder="Search name, organisation, email, company…" oninput="renderOrgTab()";
                select id="att-event-filter" class="input hidden" style="width:auto;min-width:200px;" onchange="loadAttendeesForFilter()" {
                    option value="" { "All Events" }
                }
            }
        }

        div id="org-content" class="card stack" {
            p class="muted" { "Loading…" }
        }

        div id="org-modal" class="modal-backdrop hidden" onclick="if(event.target===this)closeOrgModal()" {
            div class="modal-card stack" {
                div class="space-between" {
                    h2 id="org-modal-title" style="margin:0;" { "Organiser" }
                    button type="button" class="btn btn-outline btn-sm" onclick="closeOrgModal()" { "Close" }
                }
                div id="org-modal-body" class="stack" {}
            }
        }
    };

    let script = r##"
let __orgs = [];
let __users = [];
let __atts = [];
let __orgEvs = [];
let __curOrgTab = 'orgs';

function closeOrgModal() { document.getElementById('org-modal').classList.add('hidden'); }
function openOrgModal(title, html) {
  document.getElementById('org-modal-title').textContent = title;
  document.getElementById('org-modal-body').innerHTML = html;
  document.getElementById('org-modal').classList.remove('hidden');
}

function setOrgTab(t) {
  __curOrgTab = t;
  ['orgs', 'users', 'atts'].forEach(k => document.getElementById('otab-' + k).classList.toggle('active', k === t));
  document.getElementById('att-event-filter').classList.toggle('hidden', t !== 'atts');
  renderOrgTab();
}

function openAddOrgModal() {
  openOrgModal('Add New Organiser', `
    <div class="field"><label>Full Name *</label><input id="no-name" class="input" placeholder="e.g. Arjun Mehta"/></div>
    <div class="field"><label>Organisation *</label><input id="no-org" class="input" placeholder="e.g. SummitCraft India"/></div>
    <div class="field"><label>Email *</label><input id="no-email" type="email" class="input" placeholder="organiser@company.com"/></div>
    <div class="field"><label>Mobile</label><input id="no-mob" class="input" placeholder="+919876543210"/></div>
    <div class="field"><label>Initial Password (min 8 chars) *</label><input id="no-pass" type="password" class="input" placeholder="Minimum 8 characters"/></div>
    <button type="button" class="btn btn-gold" onclick="submitCreateOrg()">Create Organiser Account →</button>
  `);
}

async function submitCreateOrg() {
  const payload = {
    name: document.getElementById('no-name').value.trim(),
    organisation: document.getElementById('no-org').value.trim(),
    email: document.getElementById('no-email').value.trim(),
    mobile: document.getElementById('no-mob').value.trim(),
    password: document.getElementById('no-pass').value,
  };
  try {
    await vimsApi('/admin/organisers', { method: 'POST', body: JSON.stringify(payload) });
    closeOrgModal();
    vimsToast('Organiser created!');
    loadAllOrgData();
  } catch (e) { vimsToast(e.message); }
}

function openEditOrgModal(id) {
  const o = __orgs.find(x => x.id === id);
  if (!o) return;
  openOrgModal('Edit Organiser · ' + (o.name || ''), `
    <div class="field"><label>Full Name</label><input id="eo-name" class="input" value="${vimsEsc(o.name)}"/></div>
    <div class="field"><label>Organisation</label><input id="eo-org" class="input" value="${vimsEsc(o.organisation)}"/></div>
    <div class="field"><label>Email</label><input id="eo-email" type="email" class="input" value="${vimsEsc(o.email)}"/></div>
    <div class="field"><label>Mobile</label><input id="eo-mob" class="input" value="${vimsEsc(o.mobile || '')}"/></div>
    <button type="button" class="btn btn-teal" data-org-action="submit-edit-org" data-org-id="${vimsEsc(o.id)}">Save Organiser Details</button>
  `);
}

async function submitEditOrg(id) {
  const payload = {
    name: document.getElementById('eo-name').value.trim(),
    organisation: document.getElementById('eo-org').value.trim(),
    email: document.getElementById('eo-email').value.trim(),
    mobile: document.getElementById('eo-mob').value.trim(),
  };
  try {
    await vimsApi('/admin/organisers/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(payload) });
    closeOrgModal();
    vimsToast('Organiser updated!');
    loadAllOrgData();
  } catch (e) { vimsToast(e.message); }
}

async function toggleOrg(id, status) {
  try {
    await vimsApi('/admin/organisers/' + encodeURIComponent(id) + '/status', { method: 'PATCH', body: JSON.stringify({ status }) });
    vimsToast('Organiser status updated to ' + status);
    loadAllOrgData();
  } catch (e) { vimsToast(e.message); }
}

async function deleteOrg(id, name) {
  if (!confirm(`Permanently delete organiser "${name}"? (Active events must be archived first.)`)) return;
  try {
    await vimsApi('/admin/organisers/' + encodeURIComponent(id) + '?confirm=true', { method: 'DELETE', body: JSON.stringify({ confirm: true, reason: 'Removed by Super Admin' }) });
    vimsToast('Organiser deleted.');
    loadAllOrgData();
  } catch (e) { vimsToast(e.message); }
}

async function setUserStatus(id, status) {
  let reason = '';
  if (status !== 'ACTIVE') {
    reason = prompt(`Reason to mark user ${status}:`, 'Policy enforcement') || '';
  }
  try {
    await vimsApi('/admin/users/' + encodeURIComponent(id) + '/status', { method: 'PATCH', body: JSON.stringify({ status, reason }) });
    vimsToast('User updated to ' + status);
    loadAllOrgData();
  } catch (e) { vimsToast(e.message); }
}

function openEditAttModal(id) {
  const a = __atts.find(x => x.id === id);
  if (!a) return;
  openOrgModal('Edit Attendee · ' + (a.fullName || ''), `
    <div class="grid-2">
      <div class="field"><label>First Name</label><input id="ea-fn" class="input" value="${vimsEsc(a.firstName)}"/></div>
      <div class="field"><label>Last Name</label><input id="ea-ln" class="input" value="${vimsEsc(a.lastName)}"/></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Email</label><input id="ea-em" class="input" value="${vimsEsc(a.email)}"/></div>
      <div class="field"><label>Phone</label><input id="ea-ph" class="input" value="${vimsEsc(a.phone || '')}"/></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Company</label><input id="ea-co" class="input" value="${vimsEsc(a.company || '')}"/></div>
      <div class="field"><label>Designation</label><input id="ea-dg" class="input" value="${vimsEsc(a.designation || '')}"/></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Industry</label><input id="ea-ind" class="input" value="${vimsEsc(a.industry || '')}"/></div>
      <div class="field"><label>City</label><input id="ea-city" class="input" value="${vimsEsc(a.city || '')}"/></div>
    </div>
    <div class="field"><label>Role</label>
      <select id="ea-role" class="input">
        ${['ATTENDEE','SPEAKER','VIP','SPONSOR','EXHIBITOR'].map(r => `<option value="${r}" ${a.role===r?'selected':''}>${r}</option>`).join('')}
      </select>
    </div>
    <button type="button" class="btn btn-teal" data-org-action="submit-edit-att" data-att-id="${vimsEsc(a.id)}">Save Attendee</button>
  `);
}

async function submitEditAtt(id) {
  const payload = {
    firstName: document.getElementById('ea-fn').value.trim(),
    lastName: document.getElementById('ea-ln').value.trim(),
    email: document.getElementById('ea-em').value.trim(),
    phone: document.getElementById('ea-ph').value.trim(),
    company: document.getElementById('ea-co').value.trim(),
    designation: document.getElementById('ea-dg').value.trim(),
    industry: document.getElementById('ea-ind').value.trim(),
    city: document.getElementById('ea-city').value.trim(),
    role: document.getElementById('ea-role').value,
  };
  try {
    await vimsApi('/admin/attendees/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(payload) });
    closeOrgModal();
    vimsToast('Attendee updated!');
    loadAttendeesForFilter();
  } catch (e) { vimsToast(e.message); }
}

async function deleteAttGlobal(id) {
  if (!confirm('Delete this attendee permanently?')) return;
  try {
    await vimsApi('/admin/attendees/' + encodeURIComponent(id), { method: 'DELETE' });
    vimsToast('Attendee deleted.');
    loadAttendeesForFilter();
  } catch (e) { vimsToast(e.message); }
}

function renderOrgTab() {
  const box = document.getElementById('org-content');
  const q = (document.getElementById('org-search').value || '').trim().toLowerCase();

  if (__curOrgTab === 'orgs') {
    const list = __orgs.filter(o => !q || [o.name, o.organisation, o.email, o.mobile].some(v => String(v || '').toLowerCase().includes(q)));
    box.innerHTML = `<div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Organiser</th><th>Organisation</th><th>Contact</th><th>Events</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${list.map(o => `<tr>
        <td><b>${vimsEsc(o.name)}</b></td>
        <td>${vimsEsc(o.organisation)}</td>
        <td><div>${vimsEsc(o.email)}</div><div class="muted">${vimsEsc(o.mobile || '')}</div></td>
        <td><b>${Number(o.eventCount || 0)}</b></td>
        <td><span class="pill ${o.status==='ACTIVE'?'pill-live':'pill-red'}">${vimsEsc(o.status)}</span></td>
        <td><div class="row" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-org-action="edit-org" data-org-id="${vimsEsc(o.id)}">Edit</button>
          <button type="button" class="btn ${o.status==='ACTIVE'?'btn-danger':'btn-teal'} btn-sm" data-org-action="toggle-org" data-org-id="${vimsEsc(o.id)}" data-next-status="${o.status==='ACTIVE'?'SUSPENDED':'ACTIVE'}">${o.status==='ACTIVE'?'Suspend':'Activate'}</button>
          <button type="button" class="btn btn-danger btn-sm" data-org-action="delete-org" data-org-id="${vimsEsc(o.id)}" data-org-name="${vimsEsc(o.name)}">Delete</button>
        </div></td>
      </tr>`).join('')}</tbody>
    </table></div>` + (!list.length ? '<p class="muted">No organisers found.</p>' : '');
    return;
  }

  if (__curOrgTab === 'users') {
    const list = __users.filter(u => !q || [u.fullName, u.email, u.mobile].some(v => String(v || '').toLowerCase().includes(q)));
    box.innerHTML = `<div class="table-wrap"><table class="admin-table">
      <thead><tr><th>User</th><th>Roles</th><th>Activity</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${list.map(u => {
        const c = u.capabilities || {};
        const roles = [c.admin?'ADMIN':null, c.organiser?'ORGANISER':null, c.attendee?'ATTENDEE':null].filter(Boolean).join(', ');
        return `<tr>
          <td><b>${vimsEsc(u.fullName)}</b><div class="muted">${vimsEsc(u.email)}</div></td>
          <td><span class="pill pill-gold">${vimsEsc(roles || 'USER')}</span></td>
          <td class="muted">${Number(u.eventsOwned || 0)} owned · ${Number(u.eventsAttended || 0)} attended</td>
          <td><span class="pill ${u.status==='ACTIVE'?'pill-live':u.status==='SUSPENDED'?'pill-warn':'pill-red'}">${vimsEsc(u.status)}</span></td>
          <td><div class="row" style="flex-wrap:wrap;">
            ${u.status !== 'ACTIVE'
              ? `<button type="button" class="btn btn-teal btn-sm" data-org-action="set-user-status" data-user-id="${vimsEsc(u.id)}" data-next-status="ACTIVE">Unblock</button>`
              : `<button type="button" class="btn btn-outline btn-sm" data-org-action="set-user-status" data-user-id="${vimsEsc(u.id)}" data-next-status="SUSPENDED">Suspend</button>
                 <button type="button" class="btn btn-danger btn-sm" data-org-action="set-user-status" data-user-id="${vimsEsc(u.id)}" data-next-status="BLOCKED">Block</button>`}
          </div></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
    return;
  }

  // Attendees tab
  const selEv = document.getElementById('att-event-filter').value;
  const list = __atts.filter(a => !q || [a.fullName, a.email, a.company, a.city, a.eventName].some(v => String(v || '').toLowerCase().includes(q)));
  const evExportBtn = selEv
    ? `<button type="button" class="btn btn-gold btn-sm" data-org-action="export-event" data-event-id="${vimsEsc(selEv)}">Export Selected Event (Organiser + Attendees .xlsx)</button>`
    : '';
  box.innerHTML = `${evExportBtn ? `<div class="row" style="margin-bottom:8px;">${evExportBtn}</div>` : ''}
    <div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Attendee</th><th>Company &amp; Role</th><th>Event</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${list.map(a => `<tr>
        <td><b>${vimsEsc(a.fullName)}</b><div class="muted">${vimsEsc(a.email)} · ${vimsEsc(a.phone || '')}</div></td>
        <td>${vimsEsc(a.designation)} @ <b>${vimsEsc(a.company)}</b><div class="muted">${vimsEsc(a.industry)} · ${vimsEsc(a.city)}</div></td>
        <td>${vimsEsc(a.eventName)}</td>
        <td><span class="pill ${a.isPaused?'pill-warn':'pill-live'}">${vimsEsc(a.role)}</span></td>
        <td><div class="row">
          <button type="button" class="btn btn-outline btn-sm" data-org-action="edit-att" data-att-id="${vimsEsc(a.id)}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-org-action="delete-att" data-att-id="${vimsEsc(a.id)}">Delete</button>
        </div></td>
      </tr>`).join('')}</tbody>
    </table></div>` + (!list.length ? '<p class="muted">No attendees found.</p>' : '');
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-org-action]');
  if (!btn) return;
  const act = btn.dataset.orgAction;
  if (act === 'submit-edit-org') submitEditOrg(btn.dataset.orgId || '');
  else if (act === 'edit-org') openEditOrgModal(btn.dataset.orgId || '');
  else if (act === 'toggle-org') toggleOrg(btn.dataset.orgId || '', btn.dataset.nextStatus || '');
  else if (act === 'delete-org') deleteOrg(btn.dataset.orgId || '', btn.dataset.orgName || '');
  else if (act === 'set-user-status') setUserStatus(btn.dataset.userId || '', btn.dataset.nextStatus || '');
  else if (act === 'export-event') vimsDownloadFile('/admin/export/event/' + encodeURIComponent(btn.dataset.eventId || ''), 'vims-event-report.xlsx');
  else if (act === 'edit-att') openEditAttModal(btn.dataset.attId || '');
  else if (act === 'submit-edit-att') submitEditAtt(btn.dataset.attId || '');
  else if (act === 'delete-att') deleteAttGlobal(btn.dataset.attId || '');
});

async function loadAttendeesForFilter() {
  const evId = document.getElementById('att-event-filter').value;
  const res = await vimsApi('/admin/attendees?pageSize=200' + (evId ? '&eventId=' + encodeURIComponent(evId) : ''));
  __atts = res.data || [];
  document.getElementById('otab-atts').textContent = `Attendees Directory (${__atts.length})`;
  renderOrgTab();
}

async function loadAllOrgData() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  try {
    const [oRes, uRes, aRes, eRes] = await Promise.all([
      vimsApi('/admin/organisers?pageSize=200'),
      vimsApi('/admin/users?pageSize=200'),
      vimsApi('/admin/attendees?pageSize=200'),
      vimsApi('/admin/events?pageSize=200'),
    ]);
    __orgs = oRes.data || [];
    __users = uRes.data || [];
    __atts = aRes.data || [];
    __orgEvs = eRes.data || [];

    document.getElementById('otab-orgs').textContent = `Organisers (${__orgs.length})`;
    document.getElementById('otab-users').textContent = `All Platform Users (${__users.length})`;
    document.getElementById('otab-atts').textContent = `Attendees Directory (${__atts.length})`;

    const ef = document.getElementById('att-event-filter');
    ef.innerHTML = '<option value="">All Events</option>' + __orgEvs.map(e => `<option value="${vimsEsc(e.id)}">${vimsEsc(e.name)} (${Number(e.attendeeCount || 0)})</option>`).join('');

    renderOrgTab();
  } catch (e) { vimsToast(e.message); }
}

window.__vimsAdminReload = loadAllOrgData;
loadAllOrgData();
"##;
    page_shell("Organisers & Users", PortalShell::SuperAdmin("organisers"), body, script)
}

async fn admin_audit_page() -> Markup {
    let body = html! {
        div class="card stack" {
            div class="space-between" style="flex-wrap:wrap;" {
                div {
                    h2 style="margin:0;font-size:19px;" { "Platform Governance, Support & Audit" }
                    div class="muted" { "Enterprise controls: audit trail, organiser support tickets, DPDP deletion requests, platform settings & admin accounts." }
                }
            }
            div class="chip-row" {
                button type="button" id="gtab-audit" class="chip-btn active" onclick="setGovTab('audit')" { "Audit Logs" }
                button type="button" id="gtab-tickets" class="chip-btn" onclick="setGovTab('tickets')" { "Support Tickets" }
                button type="button" id="gtab-dpdp" class="chip-btn" onclick="setGovTab('dpdp')" { "DPDP Deletions" }
                button type="button" id="gtab-settings" class="chip-btn" onclick="setGovTab('settings')" { "Platform Settings & Admins" }
            }
        }
        div id="gov-content" class="card stack" {
            p class="muted" { "Loading governance data…" }
        }
    };

    let script = r##"
let __audits = [];
let __tickets = [];
let __deletions = [];
let __settings = {};
let __admins = [];
let __govTab = 'audit';

function setGovTab(t) {
  __govTab = t;
  ['audit', 'tickets', 'dpdp', 'settings'].forEach(k => document.getElementById('gtab-' + k).classList.toggle('active', k === t));
  renderGovTab();
}

async function resolveTicket(id, status) {
  const note = prompt('Optional admin response note:', 'Reviewed and resolved by Super Admin') || '';
  try {
    await vimsApi('/admin/support-tickets/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status, adminNote: note }) });
    vimsToast('Ticket updated to ' + status);
    loadGov();
  } catch (e) { vimsToast(e.message); }
}

async function handleDeletion(id, action) {
  try {
    await vimsApi('/admin/deletion-requests/' + encodeURIComponent(id) + '/' + encodeURIComponent(action), { method: 'PATCH' });
    vimsToast('Deletion request ' + action + 'd!');
    loadGov();
  } catch (e) { vimsToast(e.message); }
}

async function savePlatformSettings() {
  const payload = {
    platformName: document.getElementById('st-name').value.trim(),
    supportEmail: document.getElementById('st-email').value.trim(),
    retentionMonths: Number(document.getElementById('st-ret').value) || 12,
    allowOrganiserSelfSignup: document.getElementById('st-signup').checked,
    cardToCardQrEnabled: document.getElementById('st-c2c').checked,
    crossEventNetworkingEnabled: document.getElementById('st-cross').checked,
    multiLanguageEnabled: document.getElementById('st-lang').checked,
  };
  try {
    await vimsApi('/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) });
    vimsToast('Platform settings saved!');
    loadGov();
  } catch (e) { vimsToast(e.message); }
}

async function createSubAdmin() {
  const payload = {
    fullName: document.getElementById('ca-name').value.trim(),
    email: document.getElementById('ca-email').value.trim(),
    password: document.getElementById('ca-pass').value,
  };
  if (!payload.fullName || !payload.email || payload.password.length < 8) {
    vimsToast('Enter name, email, and 8+ char password.');
    return;
  }
  try {
    await vimsApi('/admin/admins', { method: 'POST', body: JSON.stringify(payload) });
    vimsToast('New Admin account created!');
    loadGov();
  } catch (e) { vimsToast(e.message); }
}

function renderGovTab() {
  const box = document.getElementById('gov-content');
  if (__govTab === 'audit') {
    box.innerHTML = `<div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Action</th><th>Actor</th><th>Entity</th><th>Entity ID</th><th>Time</th></tr></thead>
      <tbody>${__audits.map(a => `<tr>
        <td><b style="color:var(--gold);">${vimsEsc(a.action)}</b></td>
        <td><span class="pill pill-gold">${vimsEsc(a.actorRole || 'SYSTEM')}</span></td>
        <td>${vimsEsc(a.entityType)}</td>
        <td class="muted">${vimsEsc(a.entityId || '—')}</td>
        <td class="muted">${vimsEsc(String(a.createdAt || '').slice(0, 19).replace('T', ' '))}</td>
      </tr>`).join('')}</tbody>
    </table></div>` + (!__audits.length ? '<p class="muted">No audit logs yet.</p>' : '');
    return;
  }

  if (__govTab === 'tickets') {
    box.innerHTML = __tickets.length ? __tickets.map(t => `
      <div class="list-row" style="flex-wrap:wrap;">
        <div style="flex:1;min-width:220px;">
          <div class="row"><span class="pill ${t.status==='RESOLVED'||t.status==='CLOSED'?'pill-live':'pill-warn'}">${vimsEsc(t.status)}</span><b>${vimsEsc(t.subject)}</b></div>
          <div class="muted">${vimsEsc(t.organiser && t.organiser.organisation)} · Priority: ${vimsEsc(t.priority)}</div>
          <div class="muted" style="margin-top:3px;">${vimsEsc(t.description)}</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-outline btn-sm" data-gov-action="resolve-ticket" data-ticket-id="${vimsEsc(t.id)}" data-ticket-status="IN_PROGRESS">In Progress</button>
          <button type="button" class="btn btn-teal btn-sm" data-gov-action="resolve-ticket" data-ticket-id="${vimsEsc(t.id)}" data-ticket-status="RESOLVED">Resolve</button>
        </div>
      </div>
    `).join('') : '<p class="muted">No support tickets filed.</p>';
    return;
  }

  if (__govTab === 'dpdp') {
    box.innerHTML = __deletions.length ? __deletions.map(d => `
      <div class="list-row" style="flex-wrap:wrap;">
        <div style="flex:1;min-width:220px;">
          <b>${vimsEsc(d.requesterEmail)}</b> <span class="pill pill-red">${vimsEsc(d.status)}</span>
          <div class="muted">${vimsEsc(d.reason || 'DPDP erasure request')}</div>
        </div>
        <div class="row">
          <button type="button" class="btn btn-teal btn-sm" data-gov-action="handle-deletion" data-del-id="${vimsEsc(d.id)}" data-del-action="approve">Approve Erasure</button>
          <button type="button" class="btn btn-danger btn-sm" data-gov-action="handle-deletion" data-del-id="${vimsEsc(d.id)}" data-del-action="reject">Reject</button>
        </div>
      </div>
    `).join('') : '<p class="muted">No pending DPDP data deletion requests.</p>';
    return;
  }

  const s = __settings || {};
  box.innerHTML = `
    <div class="admin-grid-2">
      <div class="stack">
        <h3>Platform Settings</h3>
        <div class="field"><label>Platform Name</label><input id="st-name" class="input" value="${vimsEsc(s.platformName || 'VConnect')}"/></div>
        <div class="field"><label>Support Email</label><input id="st-email" class="input" value="${vimsEsc(s.supportEmail || 'admin@vims.events')}"/></div>
        <div class="field"><label>Data Retention (Months)</label><input id="st-ret" type="number" class="input" value="${Number(s.retentionMonths || 12)}"/></div>
        <label class="settings-row"><span>Allow Organiser Self-Signup</span><input id="st-signup" type="checkbox" ${s.allowOrganiserSelfSignup?'checked':''}/></label>
        <label class="settings-row"><span>Card-to-Card QR Sharing</span><input id="st-c2c" type="checkbox" ${s.cardToCardQrEnabled?'checked':''}/></label>
        <label class="settings-row"><span>Cross-Event Networking</span><input id="st-cross" type="checkbox" ${s.crossEventNetworkingEnabled?'checked':''}/></label>
        <label class="settings-row"><span>Multi-Language Mode</span><input id="st-lang" type="checkbox" ${s.multiLanguageEnabled?'checked':''}/></label>
        <button type="button" class="btn btn-gold" data-gov-action="save-settings">Save Platform Settings</button>
      </div>
      <div class="stack">
        <h3>Admin Accounts (${Number(__admins.length)})</h3>
        ${__admins.map(ad => `<div class="list-row"><div><b>${vimsEsc(ad.fullName)}</b><div class="muted">${vimsEsc(ad.email)} · ${vimsEsc(ad.adminLoginId || '')}</div></div><span class="pill ${ad.status==='ACTIVE'?'pill-live':'pill-red'}">${vimsEsc(ad.status)}</span></div>`).join('')}
        <div class="card stack" style="padding:12px;">
          <b style="font-size:13px;">+ Add Super Admin Account</b>
          <input id="ca-name" class="input" placeholder="Full Name"/>
          <input id="ca-email" class="input" placeholder="Admin Email"/>
          <input id="ca-pass" type="password" class="input" placeholder="Password (min 8 chars)"/>
          <button type="button" class="btn btn-teal btn-sm" data-gov-action="create-sub-admin">Create Admin</button>
        </div>
      </div>
    </div>
  `;
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-gov-action]');
  if (!btn) return;
  const act = btn.dataset.govAction;
  if (act === 'resolve-ticket') resolveTicket(btn.dataset.ticketId || '', btn.dataset.ticketStatus || '');
  else if (act === 'handle-deletion') handleDeletion(btn.dataset.delId || '', btn.dataset.delAction || '');
  else if (act === 'save-settings') savePlatformSettings();
  else if (act === 'create-sub-admin') createSubAdmin();
});

async function loadGov() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  try {
    const [au, tk, dl, st, ad] = await Promise.all([
      vimsApi('/admin/audit-logs').catch(() => ({ data: [] })),
      vimsApi('/admin/support-tickets').catch(() => ({ data: [] })),
      vimsApi('/admin/deletion-requests').catch(() => ({ data: [] })),
      vimsApi('/admin/settings').catch(() => ({})),
      vimsApi('/admin/admins').catch(() => ({ data: [] })),
    ]);
    __audits = au.data || [];
    __tickets = tk.data || [];
    __deletions = dl.data || [];
    __settings = st || {};
    __admins = ad.data || [];

    document.getElementById('gtab-audit').textContent = `Audit Logs (${__audits.length})`;
    document.getElementById('gtab-tickets').textContent = `Support Tickets (${__tickets.length})`;
    document.getElementById('gtab-dpdp').textContent = `DPDP Deletions (${__deletions.length})`;
    renderGovTab();
  } catch (e) { vimsToast(e.message); }
}

window.__vimsAdminReload = loadGov;
loadGov();
"##;
    page_shell("Governance & Audit", PortalShell::SuperAdmin("audit"), body, script)
}
