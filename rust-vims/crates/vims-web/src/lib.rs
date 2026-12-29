mod admin_pages;
mod attendee_pages;
mod layout;
mod organiser_pages;

use axum::{routing::get, Router};
use maud::{html, Markup};

use crate::layout::{page_shell, PortalShell};

pub fn router<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/", get(landing_page))
        .merge(attendee_pages::router())
        .merge(organiser_pages::router())
        .merge(admin_pages::router())
}

async fn landing_page() -> Markup {
    let body = html! {
        div class="hero-card" {
            span class="pill pill-live" { "100% FULL-STACK RUST · AXUM + SQLX + MAUD" }
            h2 style="margin-top:10px;font-size:21px;" { "VIMS Events" }
            p class="muted" style="color:#CBD5E1;margin:0 0 14px;" {
                "Pure Rust Backend + Pure Rust UI connected directly to your live PostgreSQL database."
            }
            div class="stack" {
                a href="/e/techsummit-2026-demo" class="btn btn-gold" { "Attendee Event QR Check-In →" }
                a href="/scan" class="btn btn-teal" { "Visiting Card Scanner & Excel →" }
            }
        }

        div class="card stack" {
            h3 { "All 3 Portals" }
            a href="/home" class="btn btn-outline" { "Attendee Portal (/home)" }
            a href="/auth/organiser/login" class="btn btn-outline" { "Organiser Portal (/dashboard)" }
            a href="/auth/super-admin/login" class="btn btn-outline" { "Super Admin Portal (/admin/overview)" }
        }

        div class="card" {
            h3 { "Quick Test Credentials" }
            p class="muted" style="line-height:1.6;margin:0;" {
                b { "Returning Attendee: " } "attendee@test.com or 9876500001 (OTP auto-fills)" br;
                b { "Walk-In Attendee: " } "Any new email / phone" br;
                b { "Organiser: " } "testorganiser@example.com / Organiser@2026" br;
                b { "Super Admin: " } "admin@vims.events / Admin@2026"
            }
        }
    };
    page_shell("Welcome", PortalShell::Public, body, "")
}
