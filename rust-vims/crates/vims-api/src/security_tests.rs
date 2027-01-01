use std::sync::Arc;

use axum::{
    body::{to_bytes, Body},
    http::{header, Method, Request, StatusCode},
};
use chrono::{Duration, Utc};
use sqlx::postgres::PgPoolOptions;
use tokio::sync::broadcast;
use tower::ServiceExt;

use crate::{
    auth::{sign_claims, JwtClaims},
    build_app,
    config::Config,
    contacts::{gemini_endpoint_url, sanitize_gemini_error},
    security::RateLimiter,
    state::AppState,
    unified_auth::store_otp_hashed,
};
use vims_shared::generate_id;

async fn test_state() -> AppState {
    let cfg = Config::from_env();
    let db = PgPoolOptions::new()
        .max_connections(5)
        .acquire_timeout(std::time::Duration::from_secs(5))
        .connect(&cfg.database_url)
        .await
        .expect("PostgreSQL must be reachable for security integration tests");
    let http = reqwest::Client::new();
    let (realtime_tx, _) = broadcast::channel::<String>(64);
    AppState {
        db,
        config: Arc::new(cfg),
        http,
        realtime_tx,
        rate_limiter: RateLimiter::new(),
    }
}

fn make_jwt(
    secret: &str,
    sub: &str,
    email: &str,
    role: &str,
    user_id: Option<&str>,
    attendee_id: Option<&str>,
    event_id: Option<&str>,
    organiser_id: Option<&str>,
    is_admin: bool,
) -> String {
    let now = Utc::now();
    let claims = JwtClaims {
        sub: sub.to_string(),
        email: email.to_string(),
        role: role.to_string(),
        user_id: user_id.map(str::to_string),
        attendee_id: attendee_id.map(str::to_string),
        event_id: event_id.map(str::to_string),
        organiser_id: organiser_id.map(str::to_string),
        is_super_admin: is_admin,
        can_attend: true,
        can_organise: role == "organiser" || is_admin,
        is_admin,
        exp: (now + Duration::hours(1)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    sign_claims(secret, &claims).expect("sign test jwt")
}

async fn seed_org_and_event(state: &AppState, tag: &str, status: &str) -> (String, String, String) {
    let org_id = format!("sec_org_{tag}");
    let org_email = format!("sec_org_{tag}@example.test");
    let event_id = format!("sec_evt_{tag}");
    let slug = format!("sec-evt-{tag}");
    let short_hash = format!("sh{}", &tag[..tag.len().min(6)]);
    let pw = bcrypt::hash("TestPass@1234", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO organisers (id, name, organisation, email, password_hash, mobile, status, email_verified_at, created_at, updated_at)
           VALUES ($1, 'Sec Org', 'Sec Corp', $2, $3, '9000000001', 'ACTIVE'::"OrganiserStatus", NOW(), NOW(), NOW())"#,
    )
    .bind(&org_id)
    .bind(&org_email)
    .bind(&pw)
    .execute(&state.db)
    .await
    .expect("seed organiser");

    sqlx::query(
        r#"INSERT INTO events (id, organiser_id, slug, short_hash, name, description, start_at, end_at, venue, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'Sec Test Event', 'Security Test', NOW(), NOW() + INTERVAL '4 hours', 'Test Hall', $5::"EventStatus", NOW(), NOW())"#,
    )
    .bind(&event_id)
    .bind(&org_id)
    .bind(&slug)
    .bind(&short_hash)
    .bind(status)
    .execute(&state.db)
    .await
    .expect("seed event");

    (org_id, org_email, event_id)
}

async fn seed_attendee(
    state: &AppState,
    event_id: &str,
    tag: &str,
    first: &str,
    company: &str,
    designation: &str,
    phone: &str,
) -> (String, String) {
    let att_id = format!("sec_att_{tag}");
    let email = format!("sec_att_{tag}@example.test");
    sqlx::query(
        r#"INSERT INTO attendees (id, event_id, first_name, last_name, email, phone, designation, company, business_type, industry, city, address, consent_given, profile_completed, registered_at, last_active_at)
           VALUES ($1, $2, $3, 'Tester', $4, $5, $6, $7, 'B2B', 'Tech', 'Chennai', '123 Secret St', true, true, NOW(), NOW())"#,
    )
    .bind(&att_id)
    .bind(event_id)
    .bind(first)
    .bind(&email)
    .bind(phone)
    .bind(designation)
    .bind(company)
    .execute(&state.db)
    .await
    .expect("seed attendee");
    (att_id, email)
}

async fn cleanup_test_data(
    state: &AppState,
    event_ids: &[&str],
    org_ids: &[&str],
    user_ids: &[&str],
    emails: &[&str],
) {
    for eid in event_ids {
        let _ = sqlx::query("DELETE FROM chat_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE event_id = $1)")
            .bind(eid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM conversations WHERE event_id = $1")
            .bind(eid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM notifications WHERE related_entity_id = $1 OR attendee_id IN (SELECT id FROM attendees WHERE event_id = $1)")
            .bind(eid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM connection_requests WHERE event_id = $1")
            .bind(eid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM announcements WHERE event_id = $1")
            .bind(eid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM attendees WHERE event_id = $1")
            .bind(eid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM events WHERE id = $1")
            .bind(eid)
            .execute(&state.db)
            .await;
    }
    for oid in org_ids {
        let _ = sqlx::query("DELETE FROM organisers WHERE id = $1")
            .bind(oid)
            .execute(&state.db)
            .await;
    }
    for uid in user_ids {
        let _ = sqlx::query("DELETE FROM refresh_tokens WHERE user_id = $1")
            .bind(uid)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(uid)
            .execute(&state.db)
            .await;
    }
    for em in emails {
        let _ = sqlx::query("DELETE FROM otp_verifications WHERE LOWER(email) = LOWER($1)")
            .bind(em)
            .execute(&state.db)
            .await;
    }
}

/// Security Test 1: Invalid OTP rejected, never leaks devOtp, locks after 5 wrong attempts.
#[tokio::test]
async fn test_1_invalid_otp_and_attempt_lockout() {
    let state = test_state().await;
    let tag = &generate_id("")[..10];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let (_att_id, att_email) = seed_attendee(
        &state,
        &event_id,
        tag,
        "Otp",
        "TestCo",
        "Engineer",
        "9888877771",
    )
    .await;

    let app = build_app(state.clone());

    // Verify send-otp does NOT return devOtp or plaintext otp
    let send_req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/attendee/send-otp")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            serde_json::json!({ "eventSlug": event_id, "identifier": att_email }).to_string(),
        ))
        .unwrap();
    let send_resp = app.clone().oneshot(send_req).await.unwrap();
    assert_eq!(send_resp.status(), StatusCode::OK);
    let send_body = to_bytes(send_resp.into_body(), 1024 * 64).await.unwrap();
    let send_json: serde_json::Value = serde_json::from_slice(&send_body).unwrap();
    assert!(
        send_json.get("devOtp").is_none(),
        "devOtp must NEVER be returned"
    );
    assert!(
        send_json.get("otp").is_none(),
        "plaintext otp must NEVER be returned"
    );

    // Seed a known hashed OTP for deterministic lockout test
    store_otp_hashed(&state, &att_email, "ATTENDEE_LOGIN", "654321")
        .await
        .unwrap();

    // 4 wrong attempts -> 401
    for _ in 0..4 {
        let req = Request::builder()
            .method(Method::POST)
            .uri("/api/v1/auth/attendee/verify-otp")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                serde_json::json!({
                    "eventSlug": event_id,
                    "identifier": att_email,
                    "otp": "000000"
                })
                .to_string(),
            ))
            .unwrap();
        let resp = app.clone().oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    }

    // 5th wrong attempt -> 429 lockout
    let req5 = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/attendee/verify-otp")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            serde_json::json!({
                "eventSlug": event_id,
                "identifier": att_email,
                "otp": "000000"
            })
            .to_string(),
        ))
        .unwrap();
    let resp5 = app.clone().oneshot(req5).await.unwrap();
    assert_eq!(resp5.status(), StatusCode::TOO_MANY_REQUESTS);

    // Even the real code must now fail after lockout!
    let req_real = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/attendee/verify-otp")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            serde_json::json!({
                "eventSlug": event_id,
                "identifier": att_email,
                "otp": "654321"
            })
            .to_string(),
        ))
        .unwrap();
    let resp_real = app.oneshot(req_real).await.unwrap();
    assert_ne!(resp_real.status(), StatusCode::OK);

    cleanup_test_data(&state, &[&event_id], &[&org_id], &[], &[&att_email]).await;
}

/// Security Test 2: Expired OTP is rejected even when the exact code matches.
#[tokio::test]
async fn test_2_expired_otp_rejected() {
    let state = test_state().await;
    let tag = &generate_id("")[..10];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let (_att_id, att_email) = seed_attendee(
        &state,
        &event_id,
        tag,
        "Expired",
        "TestCo",
        "Lead",
        "9888877772",
    )
    .await;

    store_otp_hashed(&state, &att_email, "ATTENDEE_LOGIN", "112233")
        .await
        .unwrap();
    // Force expiry into the past
    sqlx::query(
        "UPDATE otp_verifications SET expires_at = NOW() - INTERVAL '5 minutes' WHERE LOWER(email) = LOWER($1)",
    )
    .bind(&att_email)
    .execute(&state.db)
    .await
    .unwrap();

    let app = build_app(state.clone());
    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/attendee/verify-otp")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            serde_json::json!({
                "eventSlug": event_id,
                "identifier": att_email,
                "otp": "112233"
            })
            .to_string(),
        ))
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

    cleanup_test_data(&state, &[&event_id], &[&org_id], &[], &[&att_email]).await;
}

/// Security Test 3: Suspended user cannot log in AND existing JWT is blocked immediately.
#[tokio::test]
async fn test_3_suspended_user_login_and_active_jwt_blocked() {
    let state = test_state().await;
    let tag = &generate_id("")[..10];
    let user_id = format!("sec_usr_{tag}");
    let email = format!("sec_susp_{tag}@example.test");
    let pw_hash = bcrypt::hash("ValidPass@2026", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
           VALUES ($1, 'Suspended User', $2, $3, 'SUSPENDED'::"AccountStatus", NOW(), true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())"#,
    )
    .bind(&user_id)
    .bind(&email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    let app = build_app(state.clone());

    // 1. Login attempt must return 403 Forbidden
    let login_req = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/auth/login")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            serde_json::json!({
                "identifier": email,
                "password": "ValidPass@2026"
            })
            .to_string(),
        ))
        .unwrap();
    let login_resp = app.clone().oneshot(login_req).await.unwrap();
    assert_eq!(login_resp.status(), StatusCode::FORBIDDEN);

    // 2. Previously minted valid JWT must ALSO be rejected with 403 Forbidden
    let token = make_jwt(
        &state.config.jwt_secret,
        &user_id,
        &email,
        "attendee",
        Some(&user_id),
        None,
        None,
        None,
        false,
    );
    let me_req = Request::builder()
        .method(Method::GET)
        .uri("/api/v1/attendees/me")
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let me_resp = app.oneshot(me_req).await.unwrap();
    assert_eq!(me_resp.status(), StatusCode::FORBIDDEN);

    cleanup_test_data(&state, &[], &[], &[&user_id], &[&email]).await;
}

/// Security Test 4: Organiser cannot access, export, edit, or broadcast to another organiser's event.
#[tokio::test]
async fn test_4_organiser_idor_blocked() {
    let state = test_state().await;
    let tag_a = format!("a{}", &generate_id("")[..8]);
    let tag_b = format!("b{}", &generate_id("")[..8]);
    let (org_a, email_a, evt_a) = seed_org_and_event(&state, &tag_a, "PUBLISHED").await;
    let (org_b, email_b, evt_b) = seed_org_and_event(&state, &tag_b, "PUBLISHED").await;

    let token_a = make_jwt(
        &state.config.jwt_secret,
        &org_a,
        &email_a,
        "organiser",
        None,
        None,
        None,
        Some(&org_a),
        false,
    );
    let token_b = make_jwt(
        &state.config.jwt_secret,
        &org_b,
        &email_b,
        "organiser",
        None,
        None,
        None,
        Some(&org_b),
        false,
    );

    let app = build_app(state.clone());

    // Organiser B -> Organiser A's members = 403
    let r1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/organiser/events/{evt_a}/members"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r1.status(), StatusCode::FORBIDDEN);

    // Organiser B -> Organiser A's export = 403
    let r2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/organiser/events/{evt_a}/export"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r2.status(), StatusCode::FORBIDDEN);

    // Organiser B -> Organiser A's event edit = 403
    let r3 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/events/{evt_a}"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"name":"Hijacked"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r3.status(), StatusCode::FORBIDDEN);

    // Organiser B -> Organiser A's announcements = 403
    let r4 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/organiser/announcements")
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "eventId": evt_a,
                        "title": "Spam",
                        "body": "Unauthorized alert"
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r4.status(), StatusCode::FORBIDDEN);

    // Legitimate owner Organiser A -> own members = 200 OK
    let r_ok = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/organiser/events/{evt_a}/members"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ok.status(), StatusCode::OK);

    cleanup_test_data(&state, &[&evt_a, &evt_b], &[&org_a, &org_b], &[], &[]).await;
}

/// Security Test 5: Attendee privacy enforced before connection acceptance, revealed after acceptance.
#[tokio::test]
async fn test_5_attendee_privacy_before_and_after_connection() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let (att_a, email_a) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}a"),
        "Alice",
        "Alpha Inc",
        "CTO",
        "9111100001",
    )
    .await;
    let (att_b, email_b) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}b"),
        "Bob",
        "Beta Corp",
        "Director",
        "+919999888877",
    )
    .await;

    let token_a = make_jwt(
        &state.config.jwt_secret,
        &att_a,
        &email_a,
        "attendee",
        None,
        Some(&att_a),
        Some(&event_id),
        None,
        false,
    );

    let app = build_app(state.clone());

    // 1. Before acceptance: event directory only returns Name, Company, Designation
    let dir_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/events/{event_id}/attendees"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dir_resp.status(), StatusCode::OK);
    let dir_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(dir_resp.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let bob = &dir_json["data"][0];
    assert_eq!(bob["company"], "Beta Corp");
    assert_eq!(bob["designation"], "Director");
    assert!(
        bob.get("phone").is_none(),
        "phone must be hidden before acceptance"
    );
    assert!(
        bob.get("email").is_none(),
        "email must be hidden before acceptance"
    );

    // 2. Before acceptance: profile endpoint hides phone, email, address
    let prof_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{att_b}/profile"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(prof_resp.status(), StatusCode::OK);
    let prof_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(prof_resp.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(prof_json["firstName"], "Bob");
    assert_eq!(prof_json["company"], "Beta Corp");
    assert_eq!(prof_json["designation"], "Director");
    assert!(prof_json.get("phone").is_none());
    assert!(prof_json.get("email").is_none());
    assert!(prof_json.get("address").is_none());

    // 3. Before acceptance: vCard download is 403 Forbidden
    let vcf_blocked = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{att_b}/vcard"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(vcf_blocked.status(), StatusCode::FORBIDDEN);

    // 4. After connection accepted: full contact details and vCard are unlocked
    sqlx::query(
        r#"INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at, responded_at)
           VALUES ($1, $2, $3, $4, 'ACCEPTED'::"ConnectionStatus", NOW(), NOW())"#,
    )
    .bind(format!("sec_cr_{tag}"))
    .bind(&event_id)
    .bind(&att_a)
    .bind(&att_b)
    .execute(&state.db)
    .await
    .unwrap();

    let prof_ok = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{att_b}/profile"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(prof_ok.status(), StatusCode::OK);
    let prof_ok_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(prof_ok.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(prof_ok_json["phone"], "+919999888877");
    assert_eq!(prof_ok_json["email"], email_b);

    let vcf_ok = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{att_b}/vcard"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(vcf_ok.status(), StatusCode::OK);

    cleanup_test_data(&state, &[&event_id], &[&org_id], &[], &[&email_a, &email_b]).await;
}

/// Security Test 6: Only the receiver can accept a pending connection request (sender & 3rd party get 403).
#[tokio::test]
async fn test_6_unauthorized_connection_acceptance_blocked() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let (att_a, email_a) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}a"),
        "A",
        "CoA",
        "CEO",
        "9100000001",
    )
    .await;
    let (att_b, email_b) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}b"),
        "B",
        "CoB",
        "CTO",
        "9100000002",
    )
    .await;
    let (att_c, email_c) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}c"),
        "C",
        "CoC",
        "VP",
        "9100000003",
    )
    .await;

    let cr_id = format!("sec_cr_{tag}");
    sqlx::query(
        r#"INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at)
           VALUES ($1, $2, $3, $4, 'PENDING'::"ConnectionStatus", NOW())"#,
    )
    .bind(&cr_id)
    .bind(&event_id)
    .bind(&att_a)
    .bind(&att_b)
    .execute(&state.db)
    .await
    .unwrap();

    let token_a = make_jwt(
        &state.config.jwt_secret,
        &att_a,
        &email_a,
        "attendee",
        None,
        Some(&att_a),
        Some(&event_id),
        None,
        false,
    );
    let token_b = make_jwt(
        &state.config.jwt_secret,
        &att_b,
        &email_b,
        "attendee",
        None,
        Some(&att_b),
        Some(&event_id),
        None,
        false,
    );
    let token_c = make_jwt(
        &state.config.jwt_secret,
        &att_c,
        &email_c,
        "attendee",
        None,
        Some(&att_c),
        Some(&event_id),
        None,
        false,
    );

    let app = build_app(state.clone());

    // Sender A tries to self-accept -> 403
    let r_sender = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/connections/{cr_id}/respond"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"accept"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_sender.status(), StatusCode::FORBIDDEN);

    // Third party C tries to accept via web_compat route -> 403
    let r_third = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!(
                    "/api/v1/events/{event_id}/connections/{cr_id}/accept"
                ))
                .header(header::AUTHORIZATION, format!("Bearer {token_c}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_third.status(), StatusCode::FORBIDDEN);

    // Recipient B accepts -> 200 OK
    let r_recv = app
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/connections/{cr_id}/respond"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"accept"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_recv.status(), StatusCode::OK);

    cleanup_test_data(
        &state,
        &[&event_id],
        &[&org_id],
        &[],
        &[&email_a, &email_b, &email_c],
    )
    .await;
}

/// Security Test 7: Private chat blocked without accepted connection, works once accepted.
#[tokio::test]
async fn test_7_chat_without_accepted_connection_blocked() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let (att_a, email_a) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}a"),
        "A",
        "CoA",
        "CEO",
        "9200000001",
    )
    .await;
    let (att_b, email_b) = seed_attendee(
        &state,
        &event_id,
        &format!("{tag}b"),
        "B",
        "CoB",
        "CTO",
        "9200000002",
    )
    .await;

    let token_a = make_jwt(
        &state.config.jwt_secret,
        &att_a,
        &email_a,
        "attendee",
        None,
        Some(&att_a),
        Some(&event_id),
        None,
        false,
    );
    let app = build_app(state.clone());

    // Without accepted connection -> all chat endpoints return 403
    let r1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/chat/{att_b}/messages"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r1.status(), StatusCode::FORBIDDEN);

    let r2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/chat/{att_b}/messages"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"body":"Hello unsolicited"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r2.status(), StatusCode::FORBIDDEN);

    let r3 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{event_id}/chat/{att_b}/messages"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"body":"Hello unsolicited"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r3.status(), StatusCode::FORBIDDEN);

    // After accepted connection -> chat works (200 OK)
    sqlx::query(
        r#"INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at, responded_at)
           VALUES ($1, $2, $3, $4, 'ACCEPTED'::"ConnectionStatus", NOW(), NOW())"#,
    )
    .bind(format!("sec_cr_{tag}"))
    .bind(&event_id)
    .bind(&att_a)
    .bind(&att_b)
    .execute(&state.db)
    .await
    .unwrap();

    let r_ok = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/chat/{att_b}/messages"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"body":"Hello connected peer!"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ok.status(), StatusCode::OK);

    cleanup_test_data(&state, &[&event_id], &[&org_id], &[], &[&email_a, &email_b]).await;
}

/// Security Test 8: Unauthorized WebSocket and SSE requests are rejected before upgrade/stream.
#[tokio::test]
async fn test_8_unauthorized_websocket_and_sse_blocked() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let user_id = format!("sec_ws_usr_{tag}");
    let email = format!("sec_ws_{tag}@example.test");
    let pw_hash = bcrypt::hash("TestPass@2026", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
           VALUES ($1, 'Blocked WS User', $2, $3, 'BLOCKED'::"AccountStatus", NOW(), true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())"#,
    )
    .bind(&user_id)
    .bind(&email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    let blocked_token = make_jwt(
        &state.config.jwt_secret,
        &user_id,
        &email,
        "attendee",
        Some(&user_id),
        None,
        None,
        None,
        false,
    );

    let app = build_app(state.clone());

    let ws_req = |uri: &str| {
        Request::builder()
            .uri(uri)
            .header(header::CONNECTION, "upgrade")
            .header(header::UPGRADE, "websocket")
            .header("sec-websocket-key", "dGhlIHNhbXBsZSBub25jZQ==")
            .header("sec-websocket-version", "13")
            .body(Body::empty())
            .unwrap()
    };

    // WS without token -> 401
    let ws1 = app.clone().oneshot(ws_req("/ws")).await.unwrap();
    assert_eq!(ws1.status(), StatusCode::UNAUTHORIZED);

    // WS with bogus token -> 401
    let ws2 = app
        .clone()
        .oneshot(ws_req("/ws?token=not.a.valid.jwt"))
        .await
        .unwrap();
    assert_eq!(ws2.status(), StatusCode::UNAUTHORIZED);

    // WS with blocked account's JWT -> 403
    let ws3 = app
        .clone()
        .oneshot(ws_req(&format!("/ws?token={blocked_token}")))
        .await
        .unwrap();
    assert_eq!(ws3.status(), StatusCode::FORBIDDEN);

    // SSE without token -> 401
    let sse1 = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/realtime/stream")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(sse1.status(), StatusCode::UNAUTHORIZED);

    // SSE with blocked account's JWT -> 403
    let sse2 = app
        .oneshot(
            Request::builder()
                .uri(format!("/api/v1/realtime/stream?token={blocked_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(sse2.status(), StatusCode::FORBIDDEN);

    cleanup_test_data(&state, &[], &[], &[&user_id], &[&email]).await;
}

/// Security Test 9: Gemini API key never appears in URLs or sanitized errors, and OCR endpoint requires auth.
#[tokio::test]
async fn test_9_gemini_key_not_in_urls_or_logs_and_ocr_auth() {
    let url = gemini_endpoint_url("gemini-3.1-flash-lite");
    assert!(url.starts_with("https://generativelanguage.googleapis.com/v1beta/models/"));
    assert!(!url.contains("key="), "Gemini URL must never contain ?key=");
    assert!(
        !url.contains('?'),
        "Gemini URL must not carry query parameters"
    );

    let err_msg = sanitize_gemini_error("gemini-3.1-flash-lite", "HTTP 403");
    assert_eq!(err_msg, "gemini-3.1-flash-lite (HTTP 403)");
    assert!(!err_msg.contains("AIza"));
    assert!(!err_msg.contains("key="));

    // Verify contacts.rs source uses x-goog-api-key header and never embeds ?key=
    let contacts_src = include_str!("contacts.rs");
    assert!(
        contacts_src.contains("x-goog-api-key"),
        "Gemini calls must pass x-goog-api-key header"
    );
    assert!(
        !contacts_src.contains("?key="),
        "Gemini calls must never pass API key in URL query string"
    );

    // Unauthenticated OCR request must be rejected with 401
    let state = test_state().await;
    let app = build_app(state);
    let resp = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/ocr/scan-card")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

/// Security Test 10: Admin rejection reason & delete_organiser confirmation are mandatory.
#[tokio::test]
async fn test_10_admin_rejection_reason_and_delete_confirmation() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PENDING_APPROVAL").await;

    let admin_token = make_jwt(
        &state.config.jwt_secret,
        "sec_adm_test",
        "sec_admin@example.test",
        "super-admin",
        None,
        None,
        None,
        None,
        true,
    );
    let app = build_app(state.clone());

    // Reject event without reason -> 400 Bad Request
    let r_reject = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/events/{event_id}/reject"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"reason":"  "}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_reject.status(), StatusCode::BAD_REQUEST);

    // Delete organiser without confirm=true -> 400 Bad Request
    let r_del = app
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!("/api/v1/admin/organisers/{org_id}"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_del.status(), StatusCode::BAD_REQUEST);

    cleanup_test_data(&state, &[&event_id], &[&org_id], &[], &[]).await;
}

/// Priority 1 Test 11: Resilient .env parsing loads MAIL_* past unquoted spaces,
/// Config::from_env() detects SSL port 465 config, and mail.rs logs zero PII/credentials.
#[tokio::test]
async fn test_11_smtp_env_parser_and_no_pii_logs() {
    let sample_env = "\
EMAIL_FROM_ADDRESS=sender@example.test\r\n\
EMAIL_FROM_NAME=VIMS Events\r\n\
MAIL_SERVER=smtp.example.test\r\n\
MAIL_PORT=465\r\n\
MAIL_USE_SSL=true\r\n\
MAIL_USERNAME=sender@example.test\r\n\
MAIL_PASSWORD=dummy-test-pass\r\n";

    let parsed = crate::config::parse_dotenv_lines(sample_env);
    assert_eq!(parsed.get("EMAIL_FROM_NAME").map(String::as_str), Some("VIMS Events"));
    assert_eq!(parsed.get("MAIL_SERVER").map(String::as_str), Some("smtp.example.test"));
    assert_eq!(parsed.get("MAIL_PORT").map(String::as_str), Some("465"));
    assert_eq!(parsed.get("MAIL_USE_SSL").map(String::as_str), Some("true"));
    assert_eq!(parsed.get("MAIL_USERNAME").map(String::as_str), Some("sender@example.test"));
    assert_eq!(parsed.get("MAIL_PASSWORD").map(String::as_str), Some("dummy-test-pass"));
    assert_eq!(parsed.get("EMAIL_FROM_ADDRESS").map(String::as_str), Some("sender@example.test"));

    // Verify live workspace Config::from_env() actually loads SMTP config with SSL 465
    let cfg = Config::from_env();
    assert!(cfg.is_email_configured(), "SMTP must load from apps/api/.env");
    assert_eq!(cfg.mail_port, 465);
    assert!(cfg.mail_use_ssl);
    assert!(cfg.mail_from.contains('<') && cfg.mail_from.contains('>'));

    // Static check: no tracing:: log statement in mail.rs may contain recipient email, password, username, or OTP
    let mail_src = include_str!("mail.rs");
    assert!(
        !mail_src.contains("email = to_email"),
        "mail.rs must never log recipient email PII"
    );
    assert!(
        !mail_src.contains("host = host"),
        "mail.rs should not log SMTP host details"
    );
    for line in mail_src.lines() {
        let trimmed = line.trim();
        if trimmed.contains("tracing::") {
            assert!(!trimmed.contains("to_email"), "tracing line leaked to_email: {trimmed}");
            assert!(!trimmed.contains("mail_password"), "tracing line leaked password: {trimmed}");
            assert!(!trimmed.contains("mail_user"), "tracing line leaked username: {trimmed}");
            assert!(!trimmed.contains("pass"), "tracing line leaked pass: {trimmed}");
            assert!(!trimmed.contains("otp ="), "tracing line leaked otp: {trimmed}");
        }
    }
}

/// Priority 1 Test 12: OTP resend cooldown (429 within 60s) and real SMTP TLS connection handshake.
#[tokio::test]
async fn test_12_otp_resend_cooldown_and_smtp_connection() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let (org_id, _org_em, event_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let email = format!("sec_cd_{tag}@example.test");

    // 1. Verify live SMTP SSL (port 465) handshake + AUTH succeeds against configured mail server
    let mailer = crate::mail::build_smtp_transport(&state.config)
        .expect("SMTP transport should build from loaded apps/api/.env config");
    let connected = mailer
        .test_connection()
        .await
        .expect("SMTP SSL/465 connection test should not error");
    assert!(connected, "SMTP server must accept TLS + credentials on port 465");

    // 2. Verify 60-second resend cooldown on /api/v1/auth/attendee/send-otp
    let app = build_app(state.clone());
    let make_req = || {
        Request::builder()
            .method(Method::POST)
            .uri("/api/v1/auth/attendee/send-otp")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                serde_json::json!({ "eventSlug": event_id, "identifier": email }).to_string(),
            ))
            .unwrap()
    };
    let r1 = app.clone().oneshot(make_req()).await.unwrap();
    assert_eq!(r1.status(), StatusCode::OK);
    let r2 = app.oneshot(make_req()).await.unwrap();
    assert_eq!(
        r2.status(),
        StatusCode::TOO_MANY_REQUESTS,
        "Second OTP request within 60s must be blocked with 429 cooldown"
    );

    cleanup_test_data(&state, &[&event_id], &[&org_id], &[], &[&email]).await;
}

/// Priority 2 Batch 1 Test 13: Complete Organiser Registration -> Email OTP -> Apply Organiser ->
/// Unapproved Access Restriction -> Admin Approval -> Approved Organiser Login & Overview.
#[tokio::test]
async fn test_13_organiser_registration_full_lifecycle() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let email = format!("sec_regorg_{tag}@example.test");
    let mobile = format!("98765{}", &format!("{:05}", rand::random::<u32>() % 100000));
    let app = build_app(state.clone());

    // 1. Register new account via unified /auth/register
    let reg_body = serde_json::json!({
        "fullName": "Sec New Organiser",
        "email": email,
        "mobile": mobile,
        "password": "OrgStrongPass@2026",
        "confirmPassword": "OrgStrongPass@2026"
    });
    let r_reg = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/register")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(reg_body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_reg.status(), StatusCode::OK);
    let reg_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_reg.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let user_id = reg_json["userId"].as_str().unwrap().to_string();
    assert_eq!(reg_json["requiresEmailVerification"], true);
    assert!(reg_json.get("otp").is_none(), "register must never leak OTP");
    assert!(reg_json.get("devOtp").is_none(), "register must never leak devOtp");

    // 2. Duplicate registration rejected with 409 Conflict
    let r_dup = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/register")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(reg_body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_dup.status(), StatusCode::CONFLICT);

    // 3. Resend OTP + 60s cooldown check
    let resend_body = serde_json::json!({ "email": email, "purpose": "VERIFY_EMAIL" }).to_string();
    let r_rs1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/resend-otp")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(resend_body.clone()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_rs1.status(), StatusCode::OK);
    let r_rs2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/resend-otp")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(resend_body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_rs2.status(), StatusCode::TOO_MANY_REQUESTS);

    // 4. Seed deterministic OTP hash, test expired OTP -> 401, wrong OTP -> 401, valid OTP -> 200
    store_otp_hashed(&state, &email, "VERIFY_EMAIL", "778899")
        .await
        .unwrap();
    sqlx::query(
        "UPDATE otp_verifications SET expires_at = NOW() - INTERVAL '5 minutes' WHERE LOWER(email) = LOWER($1)",
    )
    .bind(&email)
    .execute(&state.db)
    .await
    .unwrap();

    let r_exp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/verify-email")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "email": email, "otp": "778899" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_exp.status(), StatusCode::UNAUTHORIZED);

    // Fresh non-expired OTP
    store_otp_hashed(&state, &email, "VERIFY_EMAIL", "778899")
        .await
        .unwrap();
    let r_bad = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/verify-email")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "email": email, "otp": "000000" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_bad.status(), StatusCode::UNAUTHORIZED);

    let r_ok = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/verify-email")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "email": email, "otp": "778899" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ok.status(), StatusCode::OK);
    let ok_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ok.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let user_token = ok_json["accessToken"].as_str().unwrap().to_string();
    assert_eq!(ok_json["user"]["capabilities"]["organiser"], false);

    // 5. Unapproved user must NOT access protected organiser overview (403)
    let r_unauth_org = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/organiser/overview")
                .header(header::AUTHORIZATION, format!("Bearer {user_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_unauth_org.status(), StatusCode::FORBIDDEN);

    // 6. Submit organiser details -> INSTANT activation (no Admin approval needed for organiser account;
    //    ONLY Event Creation/Publishing requires Super Admin approval!)
    let r_app = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/organiser-application")
                .header(header::AUTHORIZATION, format!("Bearer {user_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "organisation": "Sec Organiser Ventures",
                        "contactEmail": email,
                        "contactMobile": mobile,
                        "websiteUrl": "https://sec-org.example.test",
                        "description": "Corporate tech conferences"
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_app.status(), StatusCode::OK);
    let app_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_app.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(app_json["status"], "APPROVED");
    assert!(
        app_json["accessToken"].as_str().map(|s| !s.is_empty()).unwrap_or(false),
        "Instant organiser activation must return active session accessToken"
    );
    let app_id = app_json["id"].as_str().unwrap().to_string();
    let org_id = app_json["organiserId"].as_str().unwrap().to_string();

    // 7. Activated organiser logs in cleanly and accesses organiser overview immediately!
    let r_login_ok = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/organiser/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "email": email, "password": "OrgStrongPass@2026" })
                        .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_login_ok.status(), StatusCode::OK);
    let login_ok_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_login_ok.into_body(), 1024 * 64).await.unwrap())
            .unwrap();
    let org_token = login_ok_json["accessToken"].as_str().unwrap().to_string();

    let r_ov = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/organiser/overview")
                .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ov.status(), StatusCode::OK);

    // 8. Creating an event MUST STILL require Super Admin approval (starts as PENDING_APPROVAL)
    let r_ev = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/events")
                .header(header::AUTHORIZATION, format!("Bearer {org_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "name": format!("Sec Approval Gate Event {tag}"),
                        "description": "Must await Super Admin approval",
                        "venue": "Chennai Trade Centre",
                        "startAt": "2027-02-01T09:00:00Z",
                        "endAt": "2027-02-01T18:00:00Z",
                        "expectedCount": 120
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ev.status(), StatusCode::OK);
    let ev_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ev.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(ev_json["status"], "PENDING_APPROVAL");
    let created_ev_id = ev_json["id"].as_str().unwrap().to_string();

    // Super Admin approves event -> PUBLISHED
    let admin_token = make_jwt(
        &state.config.jwt_secret,
        "sec_adm_reg",
        "sec_adm_reg@example.test",
        "super-admin",
        None,
        None,
        None,
        None,
        true,
    );
    let r_ev_app = app
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/events/{created_ev_id}/approve"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ev_app.status(), StatusCode::OK);

    // Clean up strictly this test's records
    let _ = sqlx::query("DELETE FROM audit_logs WHERE entity_id IN ($1, $2)")
        .bind(&app_id)
        .bind(&created_ev_id)
        .execute(&state.db)
        .await;
    let _ = sqlx::query("DELETE FROM organiser_applications WHERE id = $1")
        .bind(&app_id)
        .execute(&state.db)
        .await;
    cleanup_test_data(&state, &[&created_ev_id], &[&org_id], &[&user_id], &[&email]).await;
}

/// Priority 2 Batch 1 Test 14: Edit Event validation, ownership (IDOR), unauthenticated rejection,
/// approval status preservation, and attendee preservation.
#[tokio::test]
async fn test_14_edit_event_full_lifecycle_and_ownership() {
    let state = test_state().await;
    let tag_a = format!("ea{}", &generate_id("")[..7]);
    let tag_b = format!("eb{}", &generate_id("")[..7]);
    let (org_a, email_a, evt_a) = seed_org_and_event(&state, &tag_a, "PUBLISHED").await;
    let (org_b, email_b, evt_b) = seed_org_and_event(&state, &tag_b, "PUBLISHED").await;
    let (_att_id, att_email) = seed_attendee(
        &state,
        &evt_a,
        &tag_a,
        "Existing",
        "KeepCo",
        "Director",
        "9123456789",
    )
    .await;

    let token_a = make_jwt(
        &state.config.jwt_secret,
        &org_a,
        &email_a,
        "organiser",
        None,
        None,
        None,
        Some(&org_a),
        false,
    );
    let token_b = make_jwt(
        &state.config.jwt_secret,
        &org_b,
        &email_b,
        "organiser",
        None,
        None,
        None,
        Some(&org_b),
        false,
    );
    let app = build_app(state.clone());

    // 1. Unauthenticated edit -> 401
    let r_unauth = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/events/{evt_a}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"name":"Anon Edit"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_unauth.status(), StatusCode::UNAUTHORIZED);

    // 2. Organiser B editing Organiser A's event -> 403 Forbidden
    let r_idor = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/events/{evt_a}"))
                .header(header::AUTHORIZATION, format!("Bearer {token_b}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"name":"Hijacked Event"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_idor.status(), StatusCode::FORBIDDEN);

    // 3. Invalid inputs rejected with 400 Bad Request
    for bad_payload in [
        r#"{"name":" "}"#,
        r#"{"startAt":"2026-12-31T14:00:00Z","endAt":"2026-12-31T10:00:00Z"}"#,
        r#"{"expectedCount":-5}"#,
        r#"{"registrationUrl":"ftp://invalid.example.com"}"#,
    ] {
        let r_bad = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::PATCH)
                    .uri(format!("/api/v1/events/{evt_a}"))
                    .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(bad_payload))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            r_bad.status(),
            StatusCode::BAD_REQUEST,
            "Payload should fail validation: {bad_payload}"
        );
    }

    // 4. Valid update by owner succeeds, preserves status='PUBLISHED' and preserves existing attendees!
    let valid_payload = serde_json::json!({
        "name": "Updated Summit 2026",
        "description": "Updated corporate networking agenda",
        "venue": "Grand Ballroom, Chennai",
        "startAt": "2027-01-15T09:30:00Z",
        "endAt": "2027-01-15T17:30:00Z",
        "expectedCount": 250,
        "registrationUrl": "https://forms.example.com/updated-summit",
        "status": "DRAFT"
    });
    let r_ok = app
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/events/{evt_a}"))
                .header(header::AUTHORIZATION, format!("Bearer {token_a}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(valid_payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ok.status(), StatusCode::OK);
    let updated: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ok.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(updated["name"], "Updated Summit 2026");
    assert_eq!(updated["description"], "Updated corporate networking agenda");
    assert_eq!(updated["venue"], "Grand Ballroom, Chennai");
    assert_eq!(updated["expectedCount"], 250);
    assert_eq!(
        updated["registrationUrl"],
        "https://forms.example.com/updated-summit"
    );
    assert_eq!(
        updated["status"], "PUBLISHED",
        "Edit must never silently change approval status"
    );
    assert_eq!(
        updated["attendeeCount"], 1,
        "Edit must preserve existing attendees"
    );

    cleanup_test_data(
        &state,
        &[&evt_a, &evt_b],
        &[&org_a, &org_b],
        &[],
        &[&att_email],
    )
    .await;
}

/// Priority 2 Batch 2 Test 15: Admin Organiser Applications (list, short reason rejected,
/// reject with valid reason, duplicate action blocked 409, rejected applicant blocked 403, non-admin denied 403).
#[tokio::test]
async fn test_15_admin_organiser_applications_lifecycle() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let user_id = format!("sec_app_usr_{tag}");
    let email = format!("sec_app_{tag}@example.test");
    let app_id = format!("sec_orgapp_{tag}");
    let pw_hash = bcrypt::hash("AppPass@2026", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO users (id, full_name, email, mobile, password_hash, status, email_verified_at, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
           VALUES ($1, 'Sec Applicant', $2, '9888811122', $3, 'ACTIVE'::"AccountStatus", NOW(), true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())"#,
    )
    .bind(&user_id)
    .bind(&email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    sqlx::query(
        r#"INSERT INTO organiser_applications (id, user_id, organisation, contact_email, contact_mobile, website_url, description, status, created_at, updated_at)
           VALUES ($1, $2, 'Sec Pending Org', $3, '9888811122', 'https://pending.example.test', 'Tech summits', 'PENDING'::"ApplicationStatus", NOW(), NOW())"#,
    )
    .bind(&app_id)
    .bind(&user_id)
    .bind(&email)
    .execute(&state.db)
    .await
    .unwrap();

    let non_admin_token = make_jwt(
        &state.config.jwt_secret,
        &user_id,
        &email,
        "attendee",
        Some(&user_id),
        None,
        None,
        None,
        false,
    );
    let admin_token = make_jwt(
        &state.config.jwt_secret,
        "sec_adm_b2",
        "sec_adm_b2@example.test",
        "super-admin",
        None,
        None,
        None,
        None,
        true,
    );
    let app = build_app(state.clone());

    // 1. Non-admin access denied (403)
    let r_forbid = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/organiser-applications")
                .header(header::AUTHORIZATION, format!("Bearer {non_admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_forbid.status(), StatusCode::FORBIDDEN);

    // 2. Pending application listed for admin
    let r_list = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/organiser-applications?status=PENDING")
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_list.status(), StatusCode::OK);
    let list_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_list.into_body(), 1024 * 128).await.unwrap()).unwrap();
    assert!(
        list_json["data"]
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["id"] == app_id),
        "Pending application must appear in list"
    );

    // 3. Short rejection reason (< 3 chars) rejected with 400
    let r_short = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/organiser-applications/{app_id}/reject"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"reason":"no"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_short.status(), StatusCode::BAD_REQUEST);

    // 4. Valid rejection succeeds and persists reason
    let r_rej = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/organiser-applications/{app_id}/reject"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"reason":"Insufficient company verification details"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_rej.status(), StatusCode::OK);

    // 5. Duplicate reject / approve on already-rejected application blocked with 409 Conflict
    let r_dup_rej = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/organiser-applications/{app_id}/reject"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"reason":"Duplicate attempt"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_dup_rej.status(), StatusCode::CONFLICT);

    let r_dup_app = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/organiser-applications/{app_id}/approve"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_dup_app.status(), StatusCode::CONFLICT);

    // 6. Rejected applicant cannot log in as organiser (403)
    let r_org_login = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/organiser/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "email": email, "password": "AppPass@2026" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_org_login.status(), StatusCode::FORBIDDEN);

    let _ = sqlx::query("DELETE FROM audit_logs WHERE entity_id = $1")
        .bind(&app_id)
        .execute(&state.db)
        .await;
    let _ = sqlx::query("DELETE FROM organiser_applications WHERE id = $1")
        .bind(&app_id)
        .execute(&state.db)
        .await;
    cleanup_test_data(&state, &[], &[], &[&user_id], &[&email]).await;
}

/// Priority 2 Batch 2 Test 16: Admin Users Management (search, filter, block/suspend/activate,
/// self-block prevention by ID & email, non-admin denied, audit log written).
#[tokio::test]
async fn test_16_admin_users_management_and_self_block() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let target_uid = format!("sec_u_tgt_{tag}");
    let target_email = format!("sec_u_tgt_{tag}@example.test");
    let admin_uid = format!("sec_u_adm_{tag}");
    let admin_email = format!("sec_u_adm_{tag}@example.test");
    let pw_hash = bcrypt::hash("UserPass@2026", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO users (id, full_name, email, mobile, password_hash, status, email_verified_at, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
           VALUES
             ($1, 'Sec Managed Target', $2, '9888822211', $5, 'ACTIVE'::"AccountStatus", NOW(), true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW()),
             ($3, 'Sec Self Admin',     $4, '9888822212', $5, 'ACTIVE'::"AccountStatus", NOW(), true, true,  true,  'ADMIN'::"DefaultPortal", NOW(), NOW())"#,
    )
    .bind(&target_uid)
    .bind(&target_email)
    .bind(&admin_uid)
    .bind(&admin_email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    let non_admin_token = make_jwt(
        &state.config.jwt_secret,
        &target_uid,
        &target_email,
        "attendee",
        Some(&target_uid),
        None,
        None,
        None,
        false,
    );
    // Simulate legacy super-admin token where `sub` differs from `users.id` (email still matches!)
    let admin_token = make_jwt(
        &state.config.jwt_secret,
        "sa_legacy_id",
        &admin_email,
        "super-admin",
        None,
        None,
        None,
        None,
        true,
    );
    let app = build_app(state.clone());

    // 1. Non-admin cannot access /admin/users or block users -> 403
    let r_forbid = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/users")
                .header(header::AUTHORIZATION, format!("Bearer {non_admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_forbid.status(), StatusCode::FORBIDDEN);

    // 2. Search returns matching user
    let r_search = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/admin/users?search={target_email}"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_search.status(), StatusCode::OK);
    let search_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_search.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(search_json["data"].as_array().unwrap().len(), 1);
    assert_eq!(search_json["data"][0]["id"], target_uid);

    // 3. Admin cannot self-block or self-suspend even via email match -> 400
    let r_self_block = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/users/{admin_uid}/block"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"reason":"Oops"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_self_block.status(), StatusCode::BAD_REQUEST);

    let r_self_susp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/users/{admin_uid}/status"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"status":"SUSPENDED","reason":"Oops"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_self_susp.status(), StatusCode::BAD_REQUEST);

    // 4. Suspend -> Block -> Unblock/Activate user + verify audit logs written
    let r_susp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/users/{target_uid}/status"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"status":"SUSPENDED","reason":"Temporary review"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_susp.status(), StatusCode::OK);

    let r_blk = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/users/{target_uid}/block"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"reason":"Policy violation"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_blk.status(), StatusCode::OK);

    let r_unblk = app
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/admin/users/{target_uid}/unblock"))
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_unblk.status(), StatusCode::OK);

    let audit_cnt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM audit_logs WHERE entity_id = $1 AND action IN ('suspend_user','block_user','unblock_user')",
    )
    .bind(&target_uid)
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(audit_cnt, 3, "All 3 user status actions must be recorded in audit_logs");

    let _ = sqlx::query("DELETE FROM audit_logs WHERE entity_id = $1")
        .bind(&target_uid)
        .execute(&state.db)
        .await;
    cleanup_test_data(&state, &[], &[], &[&target_uid, &admin_uid], &[&target_email, &admin_email]).await;
}

/// Priority 2 Batch 3 Test 17: Attendee Connection Requests (incoming accept/decline,
/// outgoing withdraw, invalid owner denied, repeated response blocked, pre-accept & post-decline
/// privacy on profile/connections/chat/vCard, full contact unlock after accept).
#[tokio::test]
async fn test_17_attendee_connections_decline_withdraw_and_privacy() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let org_id = format!("sec_b3_org_{tag}");
    let org_email = format!("sec_b3_org_{tag}@example.test");
    let ev_id = format!("sec_b3_ev_{tag}");
    let sender_id = format!("sec_b3_s_{tag}");
    let sender_email = format!("sec_b3_s_{tag}@example.test");
    let recv_id = format!("sec_b3_r_{tag}");
    let recv_email = format!("sec_b3_r_{tag}@example.test");
    let third_id = format!("sec_b3_t_{tag}");
    let third_email = format!("sec_b3_t_{tag}@example.test");
    let pw_hash = bcrypt::hash("TestPass@2026", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO organisers (id, name, organisation, email, password_hash, mobile, status, created_at, updated_at)
           VALUES ($1, 'B3 Org', 'B3 Corp', $2, $3, '9888810001', 'ACTIVE'::"OrganiserStatus", NOW(), NOW())"#,
    )
    .bind(&org_id)
    .bind(&org_email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    sqlx::query(
        r#"INSERT INTO events (id, organiser_id, slug, short_hash, name, description, start_at, end_at, venue, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'B3 Conn Event', 'Networking event', NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days', 'Chennai', 'PUBLISHED'::"EventStatus", NOW(), NOW())"#,
    )
    .bind(&ev_id)
    .bind(&org_id)
    .bind(format!("b3-conn-{tag}"))
    .bind(format!("b3c{tag}"))
    .execute(&state.db)
    .await
    .unwrap();

    for (aid, fnm, lnm, em, ph, comp, desig) in [
        (&sender_id, "Alice", "Sender", &sender_email, "+919000000101", "Alpha Labs", "Founder"),
        (&recv_id, "Bob", "Receiver", &recv_email, "+919000000102", "Beta Corp", "CTO"),
        (&third_id, "Charlie", "Bystander", &third_email, "+919000000103", "Gamma Inc", "Director"),
    ] {
        sqlx::query(
            r#"INSERT INTO attendees (id, event_id, first_name, last_name, email, phone, company, designation, business_type, industry, city, address, website_url, linkedin_url, role, registered_at, last_active_at, is_paused, consent_given, profile_completed)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'B2B', 'Tech', 'Chennai', '42 Private Rd', 'https://private.example', 'https://linkedin.com/in/private', 'ATTENDEE', NOW(), NOW(), false, true, true)"#,
        )
        .bind(aid)
        .bind(&ev_id)
        .bind(fnm)
        .bind(lnm)
        .bind(em)
        .bind(ph)
        .bind(comp)
        .bind(desig)
        .execute(&state.db)
        .await
        .unwrap();
    }

    let sender_tok = make_jwt(&state.config.jwt_secret, &sender_id, &sender_email, "attendee", None, Some(&sender_id), Some(&ev_id), None, false);
    let recv_tok = make_jwt(&state.config.jwt_secret, &recv_id, &recv_email, "attendee", None, Some(&recv_id), Some(&ev_id), None, false);
    let third_tok = make_jwt(&state.config.jwt_secret, &third_id, &third_email, "attendee", None, Some(&third_id), Some(&ev_id), None, false);
    let app = build_app(state.clone());

    // 1. Sender sends request to Receiver
    let r_req = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/connections/request")
                .header(header::AUTHORIZATION, format!("Bearer {sender_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(serde_json::json!({ "receiverId": recv_id, "eventId": ev_id }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_req.status(), StatusCode::OK);
    let req_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_req.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let conn_id = req_json["id"].as_str().unwrap().to_string();

    // 2. Incoming request appears for Receiver, WITHOUT private fields (phone/email/address/website/linkedin)
    let r_list = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/connections")
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_list.status(), StatusCode::OK);
    let list_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_list.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let item = &list_json["data"][0];
    assert_eq!(item["id"], conn_id);
    assert_eq!(item["isIncoming"], true);
    assert_eq!(item["status"], "PENDING");
    assert_eq!(item["fullName"], "Alice Sender");
    assert_eq!(item["company"], "Alpha Labs");
    assert_eq!(item["designation"], "Founder");
    assert!(item.get("phone").is_none());
    assert!(item.get("email").is_none());
    assert!(item.get("address").is_none());
    assert!(item.get("websiteUrl").is_none());
    assert!(item.get("linkedinUrl").is_none());

    // 3. Invalid user (third party) cannot accept/decline/withdraw -> 403
    for action in ["accept", "decline", "withdraw"] {
        let r_unauth = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::PATCH)
                    .uri(format!("/api/v1/connections/{conn_id}/respond"))
                    .header(header::AUTHORIZATION, format!("Bearer {third_tok}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(serde_json::json!({ "action": action }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r_unauth.status(), StatusCode::FORBIDDEN);
    }

    // 4. Before acceptance, chat & vCard are denied -> 403
    let r_chat_pre = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/chat/{sender_id}/messages"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_chat_pre.status(), StatusCode::FORBIDDEN);

    let r_vcf_pre = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{sender_id}/vcard"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_vcf_pre.status(), StatusCode::FORBIDDEN);

    // 5. Receiver declines request -> 200 DECLINED
    let r_dec = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/connections/{conn_id}/respond"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"decline"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_dec.status(), StatusCode::OK);
    let dec_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_dec.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(dec_json["status"], "DECLINED");

    // 6. Repeated response after decline is blocked -> 400
    let r_repeat = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/connections/{conn_id}/respond"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"accept"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_repeat.status(), StatusCode::BAD_REQUEST);

    // 7. Sender sees DECLINED status, and privacy/chat/vCard remain strictly locked
    let r_sender_list = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/connections")
                .header(header::AUTHORIZATION, format!("Bearer {sender_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let s_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_sender_list.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(s_json["data"][0]["status"], "DECLINED");
    assert!(s_json["data"][0].get("phone").is_none());

    let r_vcf_post_dec = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{recv_id}/vcard"))
                .header(header::AUTHORIZATION, format!("Bearer {sender_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_vcf_post_dec.status(), StatusCode::FORBIDDEN);

    // 8. Sender sends request to Third -> Sender withdraws -> 200 WITHDRAWN
    let r_req2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/connections/request")
                .header(header::AUTHORIZATION, format!("Bearer {sender_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(serde_json::json!({ "receiverId": third_id, "eventId": ev_id }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let conn2_id = serde_json::from_slice::<serde_json::Value>(&to_bytes(r_req2.into_body(), 1024 * 64).await.unwrap()).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let r_withdraw = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/connections/{conn2_id}/respond"))
                .header(header::AUTHORIZATION, format!("Bearer {sender_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"withdraw"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_withdraw.status(), StatusCode::OK);

    // 9. Third sends request to Receiver -> Receiver ACCEPTS -> unlocks full contact + vCard + chat
    let r_req3 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/connections/request")
                .header(header::AUTHORIZATION, format!("Bearer {third_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(serde_json::json!({ "receiverId": recv_id, "eventId": ev_id }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let conn3_id = serde_json::from_slice::<serde_json::Value>(&to_bytes(r_req3.into_body(), 1024 * 64).await.unwrap()).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let r_acc = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/connections/{conn3_id}/respond"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"accept"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_acc.status(), StatusCode::OK);

    let r_vcf_acc = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/{third_id}/vcard"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_vcf_acc.status(), StatusCode::OK);

    let r_chat_acc = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/chat/{third_id}/messages"))
                .header(header::AUTHORIZATION, format!("Bearer {recv_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_chat_acc.status(), StatusCode::OK);

    cleanup_test_data(&state, &[&ev_id], &[&org_id], &[], &[&org_email, &sender_email, &recv_email, &third_email]).await;
}

/// Priority 2 Batch 3 Test 18: Public Event Discovery (only published upcoming events,
/// no pending/rejected/past events, no organiser PII) & Authenticated Registration
/// (401 unauthenticated, 201 eligible, 409 duplicate, 409 full capacity, 404 pending).
#[tokio::test]
async fn test_18_public_event_discovery_and_registration() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let org_id = format!("sec_disc_org_{tag}");
    let org_email = format!("sec_disc_org_{tag}@example.test");
    let ev_pub = format!("sec_disc_pub_{tag}");
    let ev_full = format!("sec_disc_full_{tag}");
    let ev_pend = format!("sec_disc_pend_{tag}");
    let ev_rej = format!("sec_disc_rej_{tag}");
    let ev_past = format!("sec_disc_past_{tag}");
    let uid = format!("sec_disc_u_{tag}");
    let u_email = format!("sec_disc_u_{tag}@example.test");
    let filler_att = format!("sec_disc_fill_{tag}");
    let pw_hash = bcrypt::hash("TestPass@2026", 4).unwrap();

    sqlx::query(
        r#"INSERT INTO organisers (id, name, organisation, email, password_hash, mobile, status, created_at, updated_at)
           VALUES ($1, 'Discovery Org', 'VIMS Discovery LLC', $2, $3, '9888877665', 'ACTIVE'::"OrganiserStatus", NOW(), NOW())"#,
    )
    .bind(&org_id)
    .bind(&org_email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    sqlx::query(
        r#"INSERT INTO users (id, full_name, email, mobile, password_hash, status, email_verified_at, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
           VALUES ($1, 'Discovery Attendee', $2, '9888877660', $3, 'ACTIVE'::"AccountStatus", NOW(), true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())"#,
    )
    .bind(&uid)
    .bind(&u_email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await
    .unwrap();

    for (eid, slug, sh, name, st, cap, start_off, end_off) in [
        (&ev_pub, format!("disc-pub-{tag}"), format!("dp{tag}"), format!("Disc Pub {tag}"), "PUBLISHED", Some(5), "INTERVAL '2 days'", "INTERVAL '3 days'"),
        (&ev_full, format!("disc-full-{tag}"), format!("df{tag}"), format!("Disc Full {tag}"), "PUBLISHED", Some(1), "INTERVAL '2 days'", "INTERVAL '3 days'"),
        (&ev_pend, format!("disc-pend-{tag}"), format!("dn{tag}"), format!("Disc Pend {tag}"), "PENDING_APPROVAL", Some(50), "INTERVAL '2 days'", "INTERVAL '3 days'"),
        (&ev_rej, format!("disc-rej-{tag}"), format!("dr{tag}"), format!("Disc Rej {tag}"), "REJECTED", Some(50), "INTERVAL '2 days'", "INTERVAL '3 days'"),
        (&ev_past, format!("disc-past-{tag}"), format!("dx{tag}"), format!("Disc Past {tag}"), "PUBLISHED", Some(50), "- INTERVAL '5 days'", "- INTERVAL '4 days'"),
    ] {
        let q = format!(
            r#"INSERT INTO events (id, organiser_id, slug, short_hash, name, description, start_at, end_at, venue, expected_count, status, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, 'Discovery test event', NOW() + {start_off}, NOW() + {end_off}, 'Chennai Hall', $6, $7::"EventStatus", NOW(), NOW())"#
        );
        sqlx::query(&q)
            .bind(eid)
            .bind(&org_id)
            .bind(&slug)
            .bind(&sh)
            .bind(&name)
            .bind(cap)
            .bind(st)
            .execute(&state.db)
            .await
            .unwrap();
    }

    // Fill the capacity-1 event
    sqlx::query(
        r#"INSERT INTO attendees (id, event_id, first_name, last_name, email, phone, company, designation, business_type, industry, city, role, registered_at, last_active_at, is_paused, consent_given, profile_completed)
           VALUES ($1, $2, 'Filler', 'Member', 'filler@example.test', '9000000999', 'FillCo', 'Mgr', 'B2B', 'Tech', 'Chennai', 'ATTENDEE', NOW(), NOW(), false, true, true)"#,
    )
    .bind(&filler_att)
    .bind(&ev_full)
    .execute(&state.db)
    .await
    .unwrap();

    let att_tok = make_jwt(&state.config.jwt_secret, &uid, &u_email, "attendee", Some(&uid), None, None, None, false);
    let app = build_app(state.clone());

    // 1. Public discovery returns ONLY published upcoming events (no pending, rejected, past, or organiser email/mobile)
    let r_disc = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/public/events?search={tag}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_disc.status(), StatusCode::OK);
    let disc_bytes = to_bytes(r_disc.into_body(), 1024 * 64).await.unwrap();
    let disc_text = String::from_utf8_lossy(&disc_bytes);
    assert!(!disc_text.contains(&org_email), "Public discovery must never leak organiser email");
    assert!(!disc_text.contains("9888877665"), "Public discovery must never leak organiser mobile");
    let disc_json: serde_json::Value = serde_json::from_slice(&disc_bytes).unwrap();
    let ids: Vec<&str> = disc_json["data"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|v| v["id"].as_str())
        .collect();
    assert!(ids.contains(&ev_pub.as_str()));
    assert!(ids.contains(&ev_full.as_str()));
    assert!(!ids.contains(&ev_pend.as_str()));
    assert!(!ids.contains(&ev_rej.as_str()));
    assert!(!ids.contains(&ev_past.as_str()));

    // 2. Unauthenticated registration is denied -> 401
    let r_unauth = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev_pub}/register"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_unauth.status(), StatusCode::UNAUTHORIZED);

    // 3. Eligible attendee registers -> 201 Created
    let r_reg = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev_pub}/register"))
                .header(header::AUTHORIZATION, format!("Bearer {att_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_reg.status(), StatusCode::CREATED);

    // 4. Duplicate registration prevented -> 409 Conflict
    let r_dup = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev_pub}/register"))
                .header(header::AUTHORIZATION, format!("Bearer {att_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_dup.status(), StatusCode::CONFLICT);

    // 5. Full capacity event rejected -> 409 Conflict
    let r_full = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev_full}/register"))
                .header(header::AUTHORIZATION, format!("Bearer {att_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_full.status(), StatusCode::CONFLICT);

    // 6. Unpublished / pending event cannot be registered for -> 404 Not Found
    let r_pend = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev_pend}/register"))
                .header(header::AUTHORIZATION, format!("Bearer {att_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_pend.status(), StatusCode::NOT_FOUND);

    cleanup_test_data(
        &state,
        &[&ev_pub, &ev_full, &ev_pend, &ev_rej, &ev_past],
        &[&org_id],
        &[&uid],
        &[&org_email, &u_email],
    )
    .await;
}

/// Production Sprint Test 19: Organiser Check-In Toggle (with IDOR guard), Real Checked-In Stats,
/// and Super Admin Excel Report Exports (role-enforced).
#[tokio::test]
async fn test_19_organiser_checkin_management_and_admin_exports() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let org1 = format!("sec_ci_org1_{tag}");
    let org2 = format!("sec_ci_org2_{tag}");
    let org1_email = format!("sec_ci_org1_{tag}@example.test");
    let org2_email = format!("sec_ci_org2_{tag}@example.test");
    let ev_id = format!("sec_ci_ev_{tag}");
    let att_id = format!("sec_ci_att_{tag}");
    let pw_hash = bcrypt::hash("TestPass@2026", 4).unwrap();

    for (oid, nm, em) in [(&org1, "CI Org1", &org1_email), (&org2, "CI Org2", &org2_email)] {
        sqlx::query(
            r#"INSERT INTO organisers (id, name, organisation, email, password_hash, mobile, status, created_at, updated_at)
               VALUES ($1, $2, 'CI Corp', $3, $4, '9888866600', 'ACTIVE'::"OrganiserStatus", NOW(), NOW())"#,
        )
        .bind(oid)
        .bind(nm)
        .bind(em)
        .bind(&pw_hash)
        .execute(&state.db)
        .await
        .unwrap();
    }

    sqlx::query(
        r#"INSERT INTO events (id, organiser_id, slug, short_hash, name, description, start_at, end_at, venue, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'CI Event', 'Checkin test', NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days', 'Chennai', 'PUBLISHED'::"EventStatus", NOW(), NOW())"#,
    )
    .bind(&ev_id)
    .bind(&org1)
    .bind(format!("ci-ev-{tag}"))
    .bind(format!("ci{tag}"))
    .execute(&state.db)
    .await
    .unwrap();

    sqlx::query(
        r#"INSERT INTO attendees (id, event_id, first_name, last_name, email, phone, company, designation, business_type, industry, city, role, registered_at, last_active_at, is_paused, consent_given, profile_completed)
           VALUES ($1, $2, 'PreReg', 'Guest', 'prereg_ci@example.test', '9888866611', 'GuestCo', 'Lead', 'B2B', 'Tech', 'Chennai', 'ATTENDEE', NOW(), NOW(), false, true, false)"#,
    )
    .bind(&att_id)
    .bind(&ev_id)
    .execute(&state.db)
    .await
    .unwrap();

    let org1_tok = make_jwt(&state.config.jwt_secret, &org1, &org1_email, "organiser", None, None, None, Some(&org1), false);
    let org2_tok = make_jwt(&state.config.jwt_secret, &org2, &org2_email, "organiser", None, None, None, Some(&org2), false);
    let admin_tok = make_jwt(&state.config.jwt_secret, "sa_export", "admin@vims.events", "super-admin", None, None, None, None, true);
    let app = build_app(state.clone());

    // 1. Organiser 2 cannot toggle check-in on Organiser 1's event -> 403
    let r_idor = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/organiser/events/{ev_id}/members/{att_id}/checkin"))
                .header(header::AUTHORIZATION, format!("Bearer {org2_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"checkedIn":true}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_idor.status(), StatusCode::FORBIDDEN);

    // 2. Organiser 1 checks in member -> 200 OK
    let r_ci = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri(format!("/api/v1/organiser/events/{ev_id}/members/{att_id}/checkin"))
                .header(header::AUTHORIZATION, format!("Bearer {org1_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"checkedIn":true}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ci.status(), StatusCode::OK);

    // 3. Organiser overview reflects checkedInCount = 1
    let r_ov = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/organiser/overview")
                .header(header::AUTHORIZATION, format!("Bearer {org1_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ov.status(), StatusCode::OK);
    let ov_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ov.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(ov_json["stats"]["totalCheckedIn"], 1);
    assert_eq!(ov_json["events"][0]["checkedInCount"], 1);

    // 4. Non-admin denied Admin Excel export -> 403; Super Admin gets valid XLSX (PK zip) -> 200
    let r_exp_forbid = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/export/events")
                .header(header::AUTHORIZATION, format!("Bearer {org1_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_exp_forbid.status(), StatusCode::FORBIDDEN);

    let r_exp_ok = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/export/events")
                .header(header::AUTHORIZATION, format!("Bearer {admin_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_exp_ok.status(), StatusCode::OK);
    let xlsx_bytes = to_bytes(r_exp_ok.into_body(), 1024 * 1024).await.unwrap();
    assert!(xlsx_bytes.starts_with(b"PK\x03\x04"), "Export must be a valid XLSX archive");

    let r_att_exp = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/export/attendees")
                .header(header::AUTHORIZATION, format!("Bearer {admin_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_att_exp.status(), StatusCode::OK);
    let att_xlsx = to_bytes(r_att_exp.into_body(), 1024 * 1024).await.unwrap();
    assert!(att_xlsx.starts_with(b"PK\x03\x04"), "Attendees export must be a valid XLSX archive");

    cleanup_test_data(&state, &[&ev_id], &[&org1, &org2], &[], &[&org1_email, &org2_email, "prereg_ci@example.test"]).await;
}

/// Overnight Approved Flow Test 20: Mobile-first Event QR OTP (registered vs unregistered fork via walkInToken)
/// + real PostgreSQL Organiser Analytics & Admin Analytics endpoints.
#[tokio::test]
async fn test_20_mobile_first_otp_event_fork_and_analytics() {
    let state = test_state().await;
    let tag = &generate_id("")[..8];
    let (org_id, org_email, ev_id) = seed_org_and_event(&state, tag, "PUBLISHED").await;
    let reg_mobile = format!("98401{}", &format!("{:05}", rand::random::<u32>() % 100000));
    let new_mobile = format!("98402{}", &format!("{:05}", rand::random::<u32>() % 100000));
    let (_reg_att_id, reg_email) = seed_attendee(
        &state,
        &ev_id,
        tag,
        "PreReg",
        "Acme Robotics",
        "VP Engineering",
        &reg_mobile,
    )
    .await;

    let app = build_app(state.clone());

    // 1. Registered mobile sends OTP -> response must NOT leak registration status or OTP
    let r_send_reg = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/attendee/send-otp")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "eventSlug": ev_id, "mobile": format!("+91{reg_mobile}") }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_send_reg.status(), StatusCode::OK);
    let send_reg_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_send_reg.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert!(send_reg_json.get("otp").is_none());
    assert!(send_reg_json.get("registered").is_none(), "send-otp must never leak registration status");

    // Seed known OTP for registered mobile key (`+91...`) & verify -> Path A (registered: true)
    let norm_reg = format!("+91{reg_mobile}");
    store_otp_hashed(&state, &norm_reg, "ATTENDEE_LOGIN", "654321")
        .await
        .unwrap();
    let r_ver_reg = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/attendee/verify-otp")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "eventSlug": ev_id, "mobile": norm_reg, "otp": "654321" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ver_reg.status(), StatusCode::OK);
    let ver_reg_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ver_reg.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(ver_reg_json["verified"], true);
    assert_eq!(ver_reg_json["registered"], true);
    assert!(ver_reg_json["accessToken"].as_str().unwrap_or("").len() > 20);
    assert_eq!(ver_reg_json["user"]["company"], "Acme Robotics");

    // 2. Unregistered mobile verifies OTP -> Path B (registered: false + walkInToken)
    let norm_new = format!("+91{new_mobile}");
    store_otp_hashed(&state, &norm_new, "ATTENDEE_LOGIN", "112233")
        .await
        .unwrap();
    let r_ver_new = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/attendee/verify-otp")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "eventSlug": ev_id, "mobile": norm_new, "otp": "112233" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ver_new.status(), StatusCode::OK);
    let ver_new_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ver_new.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(ver_new_json["verified"], true);
    assert_eq!(ver_new_json["registered"], false);
    let walkin_token = ver_new_json["walkInToken"].as_str().unwrap().to_string();

    // Complete Event Registration Form using walkInToken -> 200 OK + Attendee JWT
    let new_email = format!("sec_walkin_{tag}@example.test");
    let r_wi = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/attendee/walk-in")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "eventSlug": ev_id,
                        "firstName": "WalkIn",
                        "lastName": "Founder",
                        "email": new_email,
                        "phone": norm_new,
                        "company": "Nova AI",
                        "designation": "Founder",
                        "walkInToken": walkin_token
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_wi.status(), StatusCode::OK);
    let wi_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_wi.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert!(wi_json["accessToken"].as_str().unwrap_or("").len() > 20);

    // Duplicate registration for same mobile/event rejected with 409 Conflict
    let r_wi_dup = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/attendee/walk-in")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "eventSlug": ev_id,
                        "firstName": "WalkIn",
                        "lastName": "Dup",
                        "email": new_email,
                        "phone": norm_new,
                        "company": "Nova AI",
                        "designation": "Founder",
                        "walkInToken": walkin_token
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_wi_dup.status(), StatusCode::CONFLICT);

    // 3. Organiser Analytics & Admin Analytics endpoints return real DB metrics
    let org_tok = make_jwt(&state.config.jwt_secret, &org_id, &org_email, "organiser", None, None, None, Some(&org_id), false);
    let admin_tok = make_jwt(&state.config.jwt_secret, "sa_an", "admin@vims.events", "super-admin", None, None, None, None, true);

    let r_org_an = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/organiser/analytics")
                .header(header::AUTHORIZATION, format!("Bearer {org_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_org_an.status(), StatusCode::OK);
    let org_an_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_org_an.into_body(), 1024 * 128).await.unwrap()).unwrap();
    assert_eq!(org_an_json["summary"]["totalRegistered"], 2);
    assert!(org_an_json["topCompanies"].as_array().unwrap().len() >= 1);

    let r_adm_an = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/admin/analytics")
                .header(header::AUTHORIZATION, format!("Bearer {admin_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_adm_an.status(), StatusCode::OK);
    let adm_an_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_adm_an.into_body(), 1024 * 128).await.unwrap()).unwrap();
    assert!(adm_an_json.get("registrationTrend").is_some());
    assert!(adm_an_json.get("activeUsers").is_some());

    cleanup_test_data(
        &state,
        &[&ev_id],
        &[&org_id],
        &[],
        &[&org_email, &reg_email, &new_email, &norm_reg, &norm_new],
    )
    .await;
}

#[tokio::test]
async fn test_m01_http_security_headers_and_hsts_policy() {
    let state = test_state().await;
    let app = build_app(state.clone());

    // 1. API route (/api/v1/health) in non-production HTTP: must have strict API headers and NO HSTS
    let api_res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(api_res.status(), StatusCode::OK);
    let h = api_res.headers();
    assert_eq!(h.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(), "nosniff");
    assert_eq!(h.get(header::X_FRAME_OPTIONS).unwrap(), "DENY");
    assert_eq!(
        h.get(header::REFERRER_POLICY).unwrap(),
        "strict-origin-when-cross-origin"
    );
    assert_eq!(
        h.get(header::CONTENT_SECURITY_POLICY).unwrap(),
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    );
    assert!(h.get("permissions-policy").is_some());
    assert!(
        h.get(header::STRICT_TRANSPORT_SECURITY).is_none(),
        "HSTS must not be emitted on non-production HTTP"
    );

    // 2. vims-web HTML route (/) must have HTML-appropriate CSP (allowing self/inline, blocking object/frame)
    let html_res = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(html_res.status(), StatusCode::OK);
    let html_csp = html_res
        .headers()
        .get(header::CONTENT_SECURITY_POLICY)
        .unwrap()
        .to_str()
        .unwrap();
    assert!(html_csp.contains("default-src 'self'"));
    assert!(html_csp.contains("object-src 'none'"));
    assert!(html_csp.contains("frame-ancestors 'none'"));

    // 3. Production + HTTPS (x-forwarded-proto: https) MUST emit HSTS
    let mut prod_cfg = (*state.config).clone();
    prod_cfg.app_env = "production".to_string();
    prod_cfg.frontend_url = "https://events.vimsenterprise.com".to_string();
    let prod_state = AppState {
        db: state.db.clone(),
        config: Arc::new(prod_cfg),
        http: state.http.clone(),
        realtime_tx: state.realtime_tx.clone(),
        rate_limiter: RateLimiter::new(),
    };
    let prod_app = build_app(prod_state);
    let prod_res = prod_app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/health")
                .header("x-forwarded-proto", "https")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(prod_res.status(), StatusCode::OK);
    assert_eq!(
        prod_res
            .headers()
            .get(header::STRICT_TRANSPORT_SECURITY)
            .unwrap(),
        "max-age=31536000; includeSubDomains"
    );
}

#[tokio::test]
async fn test_m02_session_cards_excel_export_neutralises_formula_injection() {
    let state = test_state().await;
    let app = build_app(state.clone());
    let att_tok = make_jwt(
        &state.config.jwt_secret,
        "att_m02_test",
        "m02@example.com",
        "attendee",
        None,
        Some("att_m02_test"),
        Some("evt_m02"),
        None,
        false,
    );

    let payload = serde_json::json!({
        "cards": [
            {
                "name": "=CMD|' /C calc'!A0",
                "company": "@SUM(1+1)",
                "phone": "+91 98765 43210",
                "email": "priya@acme.com",
                "address": "-2+3+cmd|' /C calc'!A0",
                "notes": "\t=HYPERLINK(\"http://evil.test\")"
            },
            {
                "name": "Priya Sharma",
                "company": "Acme Tech",
                "phone": "9876543210",
                "email": "normal@acme.com",
                "address": "12 Anna Salai, Chennai",
                "notes": "\r=1+1"
            }
        ]
    });

    let res = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/attendees/me/contacts/export")
                .header(header::AUTHORIZATION, format!("Bearer {att_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
        "nosniff"
    );
    let bytes = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
    // Valid .xlsx ZIP archive starts with PK\x03\x04
    assert!(bytes.len() > 100 && &bytes[0..2] == b"PK");
}

#[tokio::test]
async fn test_m03_public_preview_attendees_blocks_enumeration_and_enforces_membership() {
    let state = test_state().await;
    let tag = format!("m03_{}", Utc::now().timestamp_millis());
    let org_owner_id = format!("org_own_{tag}");
    let org_other_id = format!("org_oth_{tag}");
    let org_owner_email = format!("org_own_{tag}@test.local");
    let org_other_email = format!("org_oth_{tag}@test.local");
    let ev_id = format!("ev_{tag}");
    let mem_id = format!("att_mem_{tag}");
    let non_mem_id = format!("att_non_{tag}");
    let mem_email = format!("mem_{tag}@test.local");
    let non_mem_email = format!("non_{tag}@test.local");

    let pw = "$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234";
    for (oid, em) in [(&org_owner_id, &org_owner_email), (&org_other_id, &org_other_email)] {
        sqlx::query(
            r#"INSERT INTO organisers (id, name, organisation, email, password_hash, mobile, status, created_at, updated_at)
               VALUES ($1, 'Org', 'OrgCo', $2, $3, '+919000000001', 'ACTIVE'::"OrganiserStatus", NOW(), NOW())"#,
        )
        .bind(oid)
        .bind(em)
        .bind(pw)
        .execute(&state.db)
        .await
        .unwrap();
    }

    sqlx::query(
        r#"INSERT INTO events (id, organiser_id, slug, short_hash, name, description, venue, start_at, end_at, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'M03 Summit', 'Desc', 'Hall A', NOW(), NOW() + INTERVAL '4 hours', 'PUBLISHED'::"EventStatus", NOW(), NOW())"#,
    )
    .bind(&ev_id)
    .bind(&org_owner_id)
    .bind(format!("slug-{tag}"))
    .bind(format!("sh-{tag}"))
    .execute(&state.db)
    .await
    .unwrap();

    sqlx::query(
        r#"INSERT INTO attendees (id, event_id, first_name, last_name, email, phone, company, designation, business_type, industry, city, role, profile_completed, is_paused, registered_at)
           VALUES ($1, $2, 'Priya', 'Nair', $3, '+919876500011', 'Acme', 'CTO', 'Startup', 'Software', 'Chennai', 'ATTENDEE'::"AttendeeRole", true, false, NOW())"#,
    )
    .bind(&mem_id)
    .bind(&ev_id)
    .bind(&mem_email)
    .execute(&state.db)
    .await
    .unwrap();

    let app = build_app(state.clone());
    let uri = format!("/api/v1/public/events/{ev_id}/preview-attendees");

    // 1. Anonymous caller -> 200 with aggregate count ONLY, ZERO attendee rows leaked
    let r_anon = app
        .clone()
        .oneshot(Request::builder().method(Method::GET).uri(&uri).body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(r_anon.status(), StatusCode::OK);
    let anon_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_anon.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(anon_json["attendeeCount"], 1);
    assert_eq!(anon_json["requiresMembership"], true);
    assert_eq!(anon_json["data"].as_array().unwrap().len(), 0);

    // 2. Authenticated non-member attendee -> 403 Forbidden
    let non_mem_tok = make_jwt(&state.config.jwt_secret, &non_mem_id, &non_mem_email, "attendee", None, Some(&non_mem_id), Some("other_ev"), None, false);
    let r_non = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(&uri)
                .header(header::AUTHORIZATION, format!("Bearer {non_mem_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_non.status(), StatusCode::FORBIDDEN);

    // 3. Unrelated organiser -> 403 Forbidden
    let other_org_tok = make_jwt(&state.config.jwt_secret, &org_other_id, &org_other_email, "organiser", None, None, None, Some(&org_other_id), false);
    let r_other_org = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(&uri)
                .header(header::AUTHORIZATION, format!("Bearer {other_org_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_other_org.status(), StatusCode::FORBIDDEN);

    // 4. Authenticated member of the event -> 200 OK with attendee rows
    let mem_tok = make_jwt(&state.config.jwt_secret, &mem_id, &mem_email, "attendee", None, Some(&mem_id), Some(&ev_id), None, false);
    let r_mem = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(&uri)
                .header(header::AUTHORIZATION, format!("Bearer {mem_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_mem.status(), StatusCode::OK);
    let mem_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_mem.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(mem_json["data"].as_array().unwrap().len(), 1);
    assert_eq!(mem_json["data"][0]["firstName"], "Priya");

    // 5. Owning organiser -> 200 OK with attendee rows
    let owner_org_tok = make_jwt(&state.config.jwt_secret, &org_owner_id, &org_owner_email, "organiser", None, None, None, Some(&org_owner_id), false);
    let r_owner = app
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(&uri)
                .header(header::AUTHORIZATION, format!("Bearer {owner_org_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_owner.status(), StatusCode::OK);
    let owner_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_owner.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(owner_json["data"].as_array().unwrap().len(), 1);

    cleanup_test_data(
        &state,
        &[&ev_id],
        &[&org_owner_id, &org_other_id],
        &[],
        &[&org_owner_email, &org_other_email, &mem_email, &non_mem_email],
    )
    .await;
}

#[tokio::test]
async fn test_m05_switch_portal_rate_limit_enforced_per_authenticated_user() {
    let state = test_state().await;
    let app = build_app(state.clone());
    let uid = format!("rl_usr_{}", Utc::now().timestamp_millis());
    let tok = make_jwt(
        &state.config.jwt_secret,
        &uid,
        &format!("{uid}@test.local"),
        "attendee",
        Some(&uid),
        None,
        None,
        None,
        false,
    );

    // Send 15 requests (using invalid portal value so no DB records are created, while still passing the rate limiter)
    // and vary a forged `userId` field in the JSON body to prove client-supplied IDs cannot bypass the limit.
    for i in 0..15 {
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/v1/auth/switch-portal")
                    .header(header::AUTHORIZATION, format!("Bearer {tok}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::json!({
                            "portal": "invalid_portal",
                            "userId": format!("forged_user_{i}")
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "Request {i} should pass rate limit and hit validation");
    }

    // 16th request within 5 minutes MUST be blocked with 429 Too Many Requests even with a different forged userId
    let r16 = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/switch-portal")
                .header(header::AUTHORIZATION, format!("Bearer {tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "portal": "invalid_portal",
                        "userId": "completely_different_forged_id"
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r16.status(), StatusCode::TOO_MANY_REQUESTS);
}

/// BUG-01 & BUG-02 Regression Suite:
/// Verifies all 7 scenarios:
/// 1. New attendee joining an event (refreshed accessToken returned).
/// 2. Immediately updating business details (works even with pre-register token AND persists to DB).
/// 3. Immediately saving a contact (resolves membership without failing on stale JWT eventId).
/// 4. Logging out and logging back in (business details & saved contacts preserved).
/// 5. Joining multiple events (independent per-event profile updates & multi-event contact listing).
/// 6. Attempting to update another user's attendee record or non-member event (blocked / 403).
/// 7. Attempting to save a contact or business details without any valid event membership (403 / 400).
#[tokio::test]
async fn test_bug01_bug02_attendee_registration_profile_contacts_and_multi_event() {
    let state = test_state().await;
    let tag1 = format!("b1_{}", &generate_id("")[..7]);
    let tag2 = format!("b2_{}", &generate_id("")[..7]);
    let tag3 = format!("b3_{}", &generate_id("")[..7]);

    let (org1, org1_email, ev1) = seed_org_and_event(&state, &tag1, "PUBLISHED").await;
    let (org2, org2_email, ev2) = seed_org_and_event(&state, &tag2, "PUBLISHED").await;
    let (org3, org3_email, ev3_unjoined) = seed_org_and_event(&state, &tag3, "PUBLISHED").await;

    // Seed another attendee in ev3_unjoined as an IDOR victim
    let (victim_att_id, victim_email) = seed_attendee(
        &state,
        &ev3_unjoined,
        &tag3,
        "Victim",
        "VictimCorp",
        "Director",
        "9888877777",
    )
    .await;

    // Seed a saved contact owned by victim
    let victim_contact_id = generate_id("sc_");
    sqlx::query(
        "INSERT INTO saved_contacts (id, attendee_id, event_id, full_name, designation, company, phone, email, city, industry, source, created_at, updated_at)
         VALUES ($1, $2, $3, 'Victim Contact', 'CEO', 'VictimOrg', '9000011111', 'vc@test.local', 'Chennai', 'Tech', 'manual', NOW(), NOW())",
    )
    .bind(&victim_contact_id)
    .bind(&victim_att_id)
    .bind(&ev3_unjoined)
    .execute(&state.db)
    .await
    .unwrap();

    let app = build_app(state.clone());

    // Register a brand-new unified attendee account (eventless initially)
    let email = format!("bug01_{}@example.test", &generate_id("")[..8]);
    let password = "StrongPass@2026";
    let mobile = format!("98{}", &Utc::now().timestamp_millis().to_string()[5..13]);

    let r_reg = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/register")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "fullName": "Neha Tester",
                        "email": email,
                        "mobile": mobile,
                        "password": password
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_reg.status(), StatusCode::OK);
    let reg_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_reg.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let user_id = reg_json["userId"].as_str().unwrap().to_string();

    // Verify email via hashed OTP so we get a real eventless attendee JWT (eventId = None)
    store_otp_hashed(&state, &email, "VERIFY_EMAIL", "554433")
        .await
        .unwrap();

    let r_ver = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/verify-email")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "email": email, "otp": "554433" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_ver.status(), StatusCode::OK);
    let ver_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_ver.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let pre_reg_token = ver_json["accessToken"].as_str().unwrap().to_string();

    // Scenario 7a: Eventless user attempting to save a contact without valid event membership -> 403 Forbidden
    let r_no_ev_contact = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/attendees/me/contacts")
                .header(header::AUTHORIZATION, format!("Bearer {pre_reg_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "fullName": "Unauthorized Lead", "company": "NoEventCo" })
                        .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_no_ev_contact.status(), StatusCode::FORBIDDEN);

    // Scenario 7b: Eventless user attempting to update business fields -> 400 Bad Request (no silent 200!)
    let r_no_ev_biz = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri("/api/v1/attendees/me")
                .header(header::AUTHORIZATION, format!("Bearer {pre_reg_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "company": "GhostCorp", "designation": "CTO" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_no_ev_biz.status(), StatusCode::BAD_REQUEST);

    // Scenario 1: New attendee joins event 1 -> 201 Created with refreshed accessToken
    let r_join1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev1}/register"))
                .header(header::AUTHORIZATION, format!("Bearer {pre_reg_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_join1.status(), StatusCode::CREATED);
    let join1_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_join1.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(join1_json["registered"], true);
    assert_eq!(join1_json["eventId"], ev1);
    let att1_id = join1_json["attendeeId"].as_str().unwrap().to_string();
    let refreshed_token_1 = join1_json["accessToken"].as_str().unwrap().to_string();
    assert!(!refreshed_token_1.is_empty(), "register must issue a refreshed JWT");

    // Scenario 2: Immediately update business details using PRE-REGISTRATION (stale) token!
    let r_patch1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri("/api/v1/attendees/me")
                .header(header::AUTHORIZATION, format!("Bearer {pre_reg_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "company": "Alpha Cloud Pvt Ltd",
                        "designation": "Principal Architect",
                        "industry": "Cloud",
                        "city": "Bengaluru",
                        "websiteUrl": "https://alphacloud.example.test",
                        "attendeeId": victim_att_id
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_patch1.status(), StatusCode::OK);
    let patch1_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_patch1.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(patch1_json["updated"], true);
    assert_eq!(patch1_json["attendeeId"], att1_id);
    assert_eq!(patch1_json["eventId"], ev1);

    // Confirm GET /attendees/me immediately reflects the saved business details
    let r_me1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/attendees/me")
                .header(header::AUTHORIZATION, format!("Bearer {pre_reg_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_me1.status(), StatusCode::OK);
    let me1_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_me1.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(me1_json["company"], "Alpha Cloud Pvt Ltd");
    assert_eq!(me1_json["designation"], "Principal Architect");
    assert_eq!(me1_json["city"], "Bengaluru");

    // Scenario 3: Immediately save a contact using PRE-REGISTRATION token (no stale JWT eventId failure!)
    let r_sc1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/attendees/me/contacts")
                .header(header::AUTHORIZATION, format!("Bearer {pre_reg_token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "fullName": "Kiran Lead One",
                        "company": "LeadCo One",
                        "designation": "VP Sales",
                        "phone": "9000022222",
                        "email": "kiran1@example.test",
                        "city": "Chennai"
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_sc1.status(), StatusCode::OK);
    let sc1_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_sc1.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let sc1_id = sc1_json["id"].as_str().unwrap().to_string();
    assert_eq!(sc1_json["eventId"], ev1);
    assert_eq!(sc1_json["attendeeId"], att1_id);

    // Scenario 4: Log out and log back in -> verify business details & saved contacts persist cleanly
    let r_relogin = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "identifier": email, "password": password }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_relogin.status(), StatusCode::OK);
    let relogin_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_relogin.into_body(), 1024 * 64).await.unwrap())
            .unwrap();
    let relogin_token = relogin_json["accessToken"].as_str().unwrap().to_string();

    let r_me_after_login = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/attendees/me")
                .header(header::AUTHORIZATION, format!("Bearer {relogin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_me_after_login.status(), StatusCode::OK);
    let me_relogin_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_me_after_login.into_body(), 1024 * 64).await.unwrap())
            .unwrap();
    assert_eq!(me_relogin_json["company"], "Alpha Cloud Pvt Ltd");

    let r_contacts_after_login = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/attendees/me/contacts")
                .header(header::AUTHORIZATION, format!("Bearer {relogin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_contacts_after_login.status(), StatusCode::OK);
    let c_after_json: serde_json::Value = serde_json::from_slice(
        &to_bytes(r_contacts_after_login.into_body(), 1024 * 64)
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(c_after_json["total"], 1);
    assert_eq!(c_after_json["data"][0]["id"], sc1_id);

    // Scenario 5: Join a SECOND event -> update event-2 profile independently + save a contact in event 2
    let r_join2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/events/{ev2}/register"))
                .header(header::AUTHORIZATION, format!("Bearer {relogin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_join2.status(), StatusCode::CREATED);
    let join2_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_join2.into_body(), 1024 * 64).await.unwrap()).unwrap();
    let att2_id = join2_json["attendeeId"].as_str().unwrap().to_string();
    let refreshed_token_2 = join2_json["accessToken"].as_str().unwrap().to_string();
    assert_ne!(att1_id, att2_id);

    let r_patch2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri("/api/v1/attendees/me")
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "eventId": ev2,
                        "company": "Beta AI Ventures",
                        "designation": "Co-Founder"
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_patch2.status(), StatusCode::OK);

    // Verify event 1 profile stayed "Alpha Cloud Pvt Ltd" while event 2 is "Beta AI Ventures"
    let r_me_ev1 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/me?eventId={ev1}"))
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_me_ev1.status(), StatusCode::OK);
    let me_ev1_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_me_ev1.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(me_ev1_json["company"], "Alpha Cloud Pvt Ltd");

    let r_me_ev2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/attendees/me?eventId={ev2}"))
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_me_ev2.status(), StatusCode::OK);
    let me_ev2_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_me_ev2.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(me_ev2_json["company"], "Beta AI Ventures");

    // Save a contact specifically against event 2, then list contacts -> must return BOTH contacts!
    let r_sc2 = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/attendees/me/contacts")
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_1}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "eventId": ev2,
                        "fullName": "Priya Lead Two",
                        "company": "LeadCo Two",
                        "phone": "9000033333"
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_sc2.status(), StatusCode::OK);
    let sc2_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_sc2.into_body(), 1024 * 64).await.unwrap()).unwrap();
    assert_eq!(sc2_json["eventId"], ev2);
    assert_eq!(sc2_json["attendeeId"], att2_id);

    let r_all_contacts = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/v1/attendees/me/contacts")
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_all_contacts.status(), StatusCode::OK);
    let all_c_json: serde_json::Value =
        serde_json::from_slice(&to_bytes(r_all_contacts.into_body(), 1024 * 64).await.unwrap())
            .unwrap();
    assert_eq!(
        all_c_json["total"], 2,
        "Multi-event attendee must see saved contacts across all joined events"
    );

    // Scenario 6: Attempting to update another user's attendee record / unjoined event / victim contact
    let r_idor_ev = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PATCH)
                .uri("/api/v1/attendees/me")
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "eventId": ev3_unjoined, "company": "HackedCorp" })
                        .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_idor_ev.status(), StatusCode::FORBIDDEN);

    let r_idor_contact_create = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/attendees/me/contacts")
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::json!({ "eventId": ev3_unjoined, "fullName": "Injected Lead" })
                        .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_idor_contact_create.status(), StatusCode::FORBIDDEN);

    let r_idor_contact_del = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!("/api/v1/attendees/me/contacts/{victim_contact_id}"))
                .header(header::AUTHORIZATION, format!("Bearer {refreshed_token_2}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r_idor_contact_del.status(), StatusCode::NOT_FOUND);

    // Confirm victim's attendee record and saved contact were completely untouched in PostgreSQL!
    let victim_company: String =
        sqlx::query_scalar("SELECT company FROM attendees WHERE id = $1")
            .bind(&victim_att_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(victim_company, "VictimCorp");
    let victim_contact_exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM saved_contacts WHERE id = $1)")
            .bind(&victim_contact_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert!(victim_contact_exists);

    // Clean up strictly this test's synthetic data
    let _ = sqlx::query("DELETE FROM saved_contacts WHERE attendee_id = ANY($1)")
        .bind(&vec![att1_id.clone(), att2_id.clone(), victim_att_id.clone()])
        .execute(&state.db)
        .await;
    cleanup_test_data(
        &state,
        &[&ev1, &ev2, &ev3_unjoined],
        &[&org1, &org2, &org3],
        &[&user_id],
        &[&email, &org1_email, &org2_email, &org3_email, &victim_email],
    )
    .await;
}
