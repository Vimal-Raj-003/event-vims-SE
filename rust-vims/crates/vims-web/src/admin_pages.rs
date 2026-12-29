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
        }
        div class="card stack" {
            div class="field" { label { "Admin Email" } input id="sa-email" class="input" type="email" value="admin@vims.events"; }
            div class="field" { label { "Password" } input id="sa-pass" class="input" type="password" value="Admin@2026"; }
            button type="button" class="btn btn-gold" onclick="saLogin()" { "Sign In →" }
            div id="sa-err" class="alert-err hidden" {}
        }
    };

    let script = r#"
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
"#;
    page_shell("Super Admin Login", PortalShell::Public, body, script)
}

async fn admin_overview_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            span class="pill pill-live" { "PLATFORM CONTROL · RUST" }
            h2 style="margin-top:8px;" { "Super Admin Overview" }
        }
        div class="grid-2" {
            div class="stat-box" { div id="sa-ev" class="num" { "0" } div class="lbl" { "Total Events" } }
            div class="stat-box" { div id="sa-pend" class="num" { "0" } div class="lbl" { "Pending Approval" } }
            div class="stat-box" { div id="sa-org" class="num" { "0" } div class="lbl" { "Organisers" } }
            div class="stat-box" { div id="sa-att" class="num" { "0" } div class="lbl" { "Attendees" } }
        }
        div class="card stack" {
            a href="/admin/events" class="btn btn-gold" { "Review Event Approvals →" }
            a href="/admin/organisers" class="btn btn-outline" { "Manage Organisers" }
            a href="/admin/audit" class="btn btn-outline" { "View Audit Logs" }
        }
    };

    let script = r#"
(async function initSa() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  try {
    const res = await vimsApi('/admin/overview');
    const s = res.stats;
    document.getElementById('sa-ev').textContent = s.totalEvents;
    document.getElementById('sa-pend').textContent = s.pendingApprovals;
    document.getElementById('sa-org').textContent = s.totalOrganisers;
    document.getElementById('sa-att').textContent = s.totalAttendees;
  } catch { location.href = '/auth/super-admin/login'; }
})();
"#;
    page_shell("Admin Overview", PortalShell::SuperAdmin("overview"), body, script)
}

async fn admin_events_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Event Approval Queue" }
            div id="sa-ev-list" class="stack" { "Loading…" }
        }
    };

    let script = r#"
async function loadSaEvents() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  const res = await vimsApi('/admin/events');
  document.getElementById('sa-ev-list').innerHTML = (res.data || []).map(e => `
    <div class="list-row" style="flex-direction:column;align-items:stretch;">
      <div class="space-between">
        <b>${e.name}</b>
        <span class="pill ${e.status==='PUBLISHED'?'pill-live':e.status==='PENDING_APPROVAL'?'pill-warn':'pill-red'}">${e.status}</span>
      </div>
      <div class="muted">${e.organisation} · ${e.venue} · ${e.attendeeCount} attendees</div>
      <div class="grid-2" style="margin-top:8px;">
        <button class="btn btn-teal" style="padding:8px;font-size:12px;" onclick="decideEvent('${e.id}','approve')">Approve</button>
        <button class="btn btn-danger" style="padding:8px;font-size:12px;" onclick="decideEvent('${e.id}','reject')">Reject</button>
      </div>
    </div>
  `).join('');
}

async function decideEvent(id, action) {
  await vimsApi('/admin/events/' + id + '/' + action, {
    method: 'POST',
    body: JSON.stringify({ reason: 'Reviewed in Super Admin portal' }),
  });
  vimsToast('Event ' + action + 'd!');
  loadSaEvents();
}
loadSaEvents();
"#;
    page_shell("Event Approvals", PortalShell::SuperAdmin("events"), body, script)
}

async fn admin_organisers_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Organisers" }
            div id="sa-org-list" class="stack" { "Loading…" }
        }
    };

    let script = r#"
async function loadOrgs() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  const res = await vimsApi('/admin/organisers');
  document.getElementById('sa-org-list').innerHTML = (res.data || []).map(o => `
    <div class="list-row">
      <div>
        <b>${o.name}</b> <span class="pill ${o.status==='ACTIVE'?'pill-live':'pill-red'}">${o.status}</span>
        <div class="muted">${o.organisation} · ${o.eventCount} events</div>
      </div>
      <button class="btn ${o.status==='ACTIVE'?'btn-danger':'btn-teal'}" style="width:auto;padding:7px 10px;font-size:11px;" onclick="toggleOrg('${o.id}','${o.status==='ACTIVE'?'SUSPENDED':'ACTIVE'}')">
        ${o.status==='ACTIVE'?'Suspend':'Activate'}
      </button>
    </div>
  `).join('');
}
async function toggleOrg(id, status) {
  await vimsApi('/admin/organisers/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ status }) });
  vimsToast('Organiser updated!');
  loadOrgs();
}
loadOrgs();
"#;
    page_shell("Organisers", PortalShell::SuperAdmin("organisers"), body, script)
}

async fn admin_audit_page() -> Markup {
    let body = html! {
        div class="card stack" {
            h2 style="margin:0;" { "Audit Logs" }
            div id="sa-audit-list" class="stack" { "Loading…" }
        }
    };
    let script = r#"
(async function loadAudit() {
  if (!vimsToken()) { location.href = '/auth/super-admin/login'; return; }
  const res = await vimsApi('/admin/audit-logs');
  document.getElementById('sa-audit-list').innerHTML = (res.data || []).map(a => `
    <div class="list-row">
      <div>
        <b>${a.action}</b> <span class="pill pill-gold">${a.actorRole}</span>
        <div class="muted">${a.entityType} · ${a.entityId}</div>
      </div>
    </div>
  `).join('') || '<p class="muted">No audit logs yet.</p>';
})();
"#;
    page_shell("Audit Logs", PortalShell::SuperAdmin("audit"), body, script)
}
