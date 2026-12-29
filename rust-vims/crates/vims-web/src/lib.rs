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
            h2 style="margin-top:10px;font-size:21px;" { "VIMS Events" }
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
