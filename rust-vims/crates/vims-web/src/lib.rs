mod admin_pages;
mod attendee_pages;
mod layout;
mod organiser_pages;

use axum::{
    http::{header, StatusCode},
    response::IntoResponse,
    routing::get,
    Router,
};
use maud::{html, Markup};

use crate::layout::{page_shell, PortalShell};

const LOGO_PNG: &[u8] = include_bytes!("../assets/logo.png");

async fn serve_logo() -> impl IntoResponse {
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "public, max-age=86400"),
        ],
        LOGO_PNG,
    )
}

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/", get(landing_page))
        .route("/assets/logo.png", get(serve_logo))
        .merge(attendee_pages::router())
        .merge(organiser_pages::router())
        .merge(admin_pages::router())
}

async fn landing_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            span class="pill pill-live" { "LIVE EVENT NETWORKING" }
            h2 style="margin-top:10px;font-size:21px;" { "VConnect" }
            p class="muted" style="color:#CBD5E1;margin:0 0 14px;" {
                "Smart event check-in, business networking, visiting card scanning & live organiser alerts."
            }
            div class="stack" {
                a href="/e/techsummit-2026-demo" class="btn btn-gold" { "Attendee Event QR Check-In →" }
                a href="/scan" class="btn btn-teal" { "Visiting Card Scanner & Excel →" }
            }
        }

        div class="card stack" {
            h3 { "Portals" }
            a href="/home" class="btn btn-outline" { "Attendee Portal" }
            a href="/auth/organiser/login" class="btn btn-outline" { "Organiser Portal" }
            a href="/auth/super-admin/login" class="btn btn-outline" { "Super Admin Portal" }
        }
    };
    page_shell("Welcome", PortalShell::Public, body, "")
}

#[cfg(test)]
mod xss_regression_tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::http::Request;
    use tower::ServiceExt;

    async fn render_html(path: &str) -> String {
        let app: Router<()> = router();
        let res = app
            .oneshot(
                Request::builder()
                    .uri(path)
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "Expected 200 for {path}");
        let bytes = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
        String::from_utf8(bytes.to_vec()).unwrap()
    }

    #[tokio::test]
    async fn h01_attendee_connections_and_chat_neutralize_stored_xss() {
        let html = render_html("/connections").await;
        // 1. vimsEsc helper must escape all 5 HTML/attribute metacharacters (&, <, >, ", ')
        assert!(html.contains("function vimsEsc(s)"), "vimsEsc helper missing");
        assert!(html.contains(".replace(/\"/g, '&quot;').replace(/'/g, '&#39;')"));

        // 2. renderConns must escape every user-controlled field
        for forbidden in [
            "<b>${c.fullName}</b>",
            ">${c.status}<",
            "${c.designation}",
            "${c.company}",
            "${c.eventName}",
            "' · ' + c.phone",
            "onclick=\"respond(",
            "onclick=\"openChat(",
            "${m.body}",
        ] {
            assert!(
                !html.contains(forbidden),
                "Unescaped XSS sink still present in /connections: {forbidden}"
            );
        }

        // 3. Safe data attributes + event delegation + textContent for chat bubbles
        assert!(html.contains("data-action=\"chat\""));
        assert!(html.contains("data-peer-id=\"${vimsEsc(c.peerId)}\""));
        assert!(html.contains("data-peer-name=\"${vimsEsc(c.fullName)}\""));
        assert!(html.contains("data-action=\"respond\""));
        assert!(html.contains("addEventListener('click'"));
        assert!(html.contains("bubble.textContent = m.body == null ? '' : String(m.body);"));
    }

    #[tokio::test]
    async fn h01_attendee_home_directory_and_scan_neutralize_stored_xss() {
        let home = render_html("/home").await;
        for forbidden in [
            "' + a.title + '",
            "' + a.body + '",
            "' + e.name + '",
            "' + e.venue + '",
            "' + c.fullName + '",
            "insertAdjacentHTML",
        ] {
            assert!(
                !home.contains(forbidden),
                "Unescaped XSS sink still present in /home: {forbidden}"
            );
        }
        assert!(home.contains("vimsEsc(a.title)"));
        assert!(home.contains("vimsEsc(c.fullName)"));

        let dir = render_html("/directory").await;
        for forbidden in [
            "onclick=\"selectEvent(",
            "onclick=\"connectMember(",
            "<b>${m.fullName}</b>",
            "${m.company}",
            "${m.designation}",
            "${e.name}",
        ] {
            assert!(
                !dir.contains(forbidden),
                "Unescaped XSS sink still present in /directory: {forbidden}"
            );
        }
        assert!(dir.contains("data-event-id=\"${vimsEsc(e.eventId)}\""));
        assert!(dir.contains("data-member-id=\"${vimsEsc(m.id)}\""));

        let scan = render_html("/scan").await;
        assert!(!scan.contains("onchange=\"editCard("));
        assert!(!scan.contains("onclick=\"removeActive("));
        assert!(!scan.contains("onclick=\"saveOnePhone("));
        assert!(scan.contains("c.preview.startsWith('data:image/')"));
        assert!(scan.contains("data-card-action=\"save\""));
    }

    #[tokio::test]
    async fn h01_organiser_pages_neutralize_stored_xss_and_attribute_injection() {
        let dash = render_html("/dashboard").await;
        for forbidden in ["<b>${e.name}</b>", ">${e.status}<", "${e.venue}"] {
            assert!(
                !dash.contains(forbidden),
                "Unescaped XSS sink still present in /organiser/dashboard: {forbidden}"
            );
        }
        assert!(dash.contains("<b>${vimsEsc(e.name)}</b>"));

        let events = render_html("/organiser/events").await;
        for forbidden in [
            "onclick=\"openEventMembers(",
            "<b>${e.name}</b>",
            "<b>${m.fullName}</b>",
            "${m.company}",
            "${m.phone}",
            "${m.email}",
        ] {
            assert!(
                !events.contains(forbidden),
                "Unescaped XSS sink still present in /organiser/events: {forbidden}"
            );
        }
        assert!(events.contains("data-event-id=\"${vimsEsc(e.id)}\""));
        assert!(events.contains("data-event-slug=\"${vimsEsc(e.slug)}\""));
        assert!(events.contains("data-event-name=\"${vimsEsc(e.name)}\""));
        assert!(events.contains("addEventListener('click'"));

        let alerts = render_html("/organiser/alerts").await;
        for forbidden in ["${e.name}</option>", "<b>${a.title}</b>", "${a.body}"] {
            assert!(
                !alerts.contains(forbidden),
                "Unescaped XSS sink still present in /organiser/alerts: {forbidden}"
            );
        }
        assert!(alerts.contains("${vimsEsc(a.title)}"));
        assert!(alerts.contains("${vimsEsc(a.body)}"));
    }

    #[tokio::test]
    async fn h01_event_checkin_slug_blocks_script_breakout_and_quote_injection() {
        // Attempt </script><script>alert(1)</script> and backslash/quote breakout via URL path
        let html = render_html("/e/x%3C%2Fscript%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E").await;
        assert!(
            !html.contains("</script><script>alert(1)</script>"),
            "Unescaped script-tag breakout via /e/{{slug}}!"
        );
        assert!(
            html.contains(r#"const EVENT_SLUG = "x\u003c/script\u003e\u003cscript\u003ealert(1)\u003c/script\u003e";"#),
            "EVENT_SLUG must be safely JSON/JS unicode-escaped"
        );
    }

    #[tokio::test]
    async fn h01_admin_pages_and_notifications_neutralize_stored_and_attribute_xss() {
        let overview = render_html("/admin/overview").await;
        for forbidden in [
            "onclick=\"sendAdminBroadcast(",
            "onclick=\"openEventQrModal(",
            "onclick=\"openBroadcastModal(",
            "onclick=\"ovDecideEvent(",
            "onclick=\"vimsQuickNotifAction(",
            "src=\"${q.qrDataUrl}\"",
        ] {
            assert!(
                !overview.contains(forbidden),
                "Unsafe inline/unvalidated XSS sink still present in /admin/overview: {forbidden}"
            );
        }
        assert!(overview.contains("data-ov-action=\"broadcast\""));
        assert!(overview.contains("data-notif-kind=\"event_approve\""));
        assert!(overview.contains("startsWith('data:image/')"));

        let events = render_html("/admin/events").await;
        for forbidden in [
            "onclick=\"submitEditEvent(",
            "onclick=\"toggleAttPause(",
            "onclick=\"removeAtt(",
            "onclick=\"submitAddAttendee(",
            "onclick=\"decideOrgApp(",
            "onclick=\"decideEvent(",
            "onclick=\"openEditEventModal(",
            "onclick=\"openEventAttendeesModal(",
            "onclick=\"showEvQr(",
            "onclick=\"deleteEventItem(",
            ">${a.role}<",
            ">${a.status}<",
        ] {
            assert!(
                !events.contains(forbidden),
                "Unsafe inline/unescaped XSS sink still present in /admin/events: {forbidden}"
            );
        }
        assert!(events.contains("data-ev-action=\"delete-event\""));
        assert!(events.contains("data-ev-action=\"view-attendees\""));

        let orgs = render_html("/admin/organisers").await;
        for forbidden in [
            "onclick=\"submitEditOrg(",
            "onclick=\"submitEditAtt(",
            "onclick=\"openEditOrgModal(",
            "onclick=\"toggleOrg(",
            "onclick=\"deleteOrg(",
            "onclick=\"setUserStatus(",
            "onclick=\"openEditAttModal(",
            "onclick=\"deleteAttGlobal(",
            ">${o.status}<",
            ">${u.status}<",
        ] {
            assert!(
                !orgs.contains(forbidden),
                "Unsafe inline/unescaped XSS sink still present in /admin/organisers: {forbidden}"
            );
        }
        assert!(orgs.contains("data-org-action=\"delete-org\""));
        assert!(orgs.contains("data-org-action=\"set-user-status\""));

        let audit = render_html("/admin/audit").await;
        for forbidden in [
            "onclick=\"resolveTicket(",
            "onclick=\"handleDeletion(",
            ">${t.status}<",
            ">${d.status}<",
            ">${ad.status}<",
        ] {
            assert!(
                !audit.contains(forbidden),
                "Unsafe inline/unescaped XSS sink still present in /admin/audit: {forbidden}"
            );
        }
        assert!(audit.contains("data-gov-action=\"resolve-ticket\""));
        assert!(audit.contains("data-gov-action=\"handle-deletion\""));
    }
}
