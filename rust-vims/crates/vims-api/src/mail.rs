use std::time::Duration;

use lettre::{
    message::{header::ContentType, Mailbox},
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};

use crate::{config::Config, state::AppState};

pub struct OtpDeliveryOutcome {
    pub email_delivered: bool,
    pub sms_delivered: bool,
}

/// Build an async SMTP transport supporting implicit SSL/TLS (`MAIL_USE_SSL=true` or port 465)
/// as well as STARTTLS (e.g. port 587). Never logs credentials or PII.
pub(crate) fn build_smtp_transport(cfg: &Config) -> Option<AsyncSmtpTransport<Tokio1Executor>> {
    let (Some(host), Some(user), Some(pass)) = (
        cfg.mail_host.as_deref(),
        cfg.mail_user.as_deref(),
        cfg.mail_password.as_deref(),
    ) else {
        return None;
    };

    let creds = Credentials::new(user.to_string(), pass.to_string());
    let timeout = Some(Duration::from_secs(15));
    let mailer_res = if cfg.mail_use_ssl || cfg.mail_port == 465 {
        // Implicit TLS (SMTPS) for SSL on port 465
        AsyncSmtpTransport::<Tokio1Executor>::relay(host)
            .map(|b| b.port(cfg.mail_port).credentials(creds).timeout(timeout).build())
    } else {
        // Explicit STARTTLS for port 587
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(host)
            .map(|b| b.port(cfg.mail_port).credentials(creds).timeout(timeout).build())
    };

    match mailer_res {
        Ok(m) => Some(m),
        Err(_) => {
            tracing::error!(
                port = cfg.mail_port,
                ssl = cfg.mail_use_ssl,
                "Failed to initialize SMTP transport"
            );
            None
        }
    }
}

/// Send an HTML verification/login OTP email natively over SMTP (SSL port 465 or STARTTLS port 587).
/// Never logs recipient email addresses, OTP codes, or SMTP credentials.
pub async fn send_otp_email(
    state: &AppState,
    to_email: &str,
    otp: &str,
    heading: &str,
) -> bool {
    let cfg = &state.config;
    let Some(user) = cfg.mail_user.as_deref() else {
        tracing::warn!("SMTP not configured; skipping real OTP email delivery");
        return false;
    };
    if !cfg.is_email_configured() {
        tracing::warn!("SMTP not configured; skipping real OTP email delivery");
        return false;
    }

    let from_mb: Mailbox = match cfg.mail_from.parse() {
        Ok(m) => m,
        Err(_) => match user.parse() {
            Ok(m) => m,
            Err(_) => {
                tracing::error!("Invalid SMTP sender address configuration");
                return false;
            }
        },
    };
    let to_mb: Mailbox = match to_email.trim().parse() {
        Ok(m) => m,
        Err(_) => {
            tracing::warn!("Invalid recipient email format; skipping OTP email");
            return false;
        }
    };

    let html = format!(
        r#"<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#F7F4EE;border-radius:16px;color:#0E1F3D;">
          <h2 style="margin:0 0 8px 0;font-size:20px;color:#0E1F3D;">VIMS Events</h2>
          <p style="margin:0 0 18px 0;font-size:14px;color:#475569;">{heading}</p>
          <div style="background:#0E1F3D;color:#E6DEC8;font-size:32px;font-weight:800;letter-spacing:10px;text-align:center;padding:18px 16px;border-radius:12px;">{otp}</div>
          <p style="margin:18px 0 0 0;font-size:12px;color:#64748B;">This verification code expires in 10 minutes. If you did not request this code, you can safely ignore this email.</p>
        </div>"#
    );

    let msg = match Message::builder()
        .from(from_mb)
        .to(to_mb)
        .subject("Your VIMS Events verification code")
        .header(ContentType::TEXT_HTML)
        .body(html)
    {
        Ok(m) => m,
        Err(_) => {
            tracing::error!("Failed to construct OTP email payload");
            return false;
        }
    };

    let Some(mailer) = build_smtp_transport(cfg) else {
        return false;
    };

    match mailer.send(msg).await {
        Ok(_) => {
            tracing::info!(port = cfg.mail_port, ssl = cfg.mail_use_ssl, "OTP email dispatched via SMTP");
            true
        }
        Err(e) => {
            tracing::error!(
                port = cfg.mail_port,
                ssl = cfg.mail_use_ssl,
                transient = e.is_transient(),
                permanent = e.is_permanent(),
                timeout = e.is_timeout(),
                "SMTP OTP delivery failed"
            );
            false
        }
    }
}

/// Send SMS OTP via Twilio, Fast2SMS, or MSG91 if configured in env.
pub async fn send_otp_sms(state: &AppState, phone: &str, otp: &str) -> bool {
    let cfg = &state.config;
    let digits: String = phone.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() < 8 {
        return false;
    }
    let e164 = if phone.trim().starts_with('+') {
        format!("+{digits}")
    } else if digits.len() == 10 {
        format!("+91{digits}")
    } else {
        format!("+{digits}")
    };
    let tail10 = if digits.len() >= 10 {
        &digits[digits.len() - 10..]
    } else {
        &digits
    };

    // 1. Twilio
    if let (Some(sid), Some(tok), Some(from)) = (
        cfg.twilio_account_sid.as_deref(),
        cfg.twilio_auth_token.as_deref(),
        cfg.twilio_from_number.as_deref(),
    ) {
        let url = format!("https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json");
        let body = format!("Your VIMS Events verification code is {otp}. Valid for 10 minutes.");
        match state
            .http
            .post(&url)
            .basic_auth(sid, Some(tok))
            .form(&[("To", e164.as_str()), ("From", from), ("Body", body.as_str())])
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                tracing::info!("SMS OTP dispatched via Twilio");
                return true;
            }
            Ok(resp) => tracing::warn!(status = %resp.status(), "Twilio SMS returned error"),
            Err(_) => tracing::warn!("Twilio SMS request failed"),
        }
    }

    // 2. Fast2SMS (India)
    if let Some(key) = cfg.fast2sms_api_key.as_deref() {
        let payload = serde_json::json!({
            "route": "otp",
            "variables_values": otp,
            "numbers": tail10,
        });
        match state
            .http
            .post("https://www.fast2sms.com/dev/bulkV2")
            .header("authorization", key)
            .json(&payload)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                let ok_body = resp
                    .json::<serde_json::Value>()
                    .await
                    .ok()
                    .and_then(|v| v.get("return").and_then(|b| b.as_bool()))
                    .unwrap_or(false);
                if ok_body {
                    tracing::info!("SMS OTP dispatched via Fast2SMS");
                    return true;
                }
                tracing::warn!("Fast2SMS returned return=false");
            }
            Ok(resp) => tracing::warn!(status = %resp.status(), "Fast2SMS returned error"),
            Err(_) => tracing::warn!("Fast2SMS request failed"),
        }
    }

    // 3. MSG91 (send OTP in JSON body rather than URL query string to avoid URL logging leaks)
    if let (Some(key), Some(tpl)) = (
        cfg.msg91_auth_key.as_deref(),
        cfg.msg91_template_id.as_deref(),
    ) {
        let mobile_no = e164.trim_start_matches('+');
        let payload = serde_json::json!({
            "template_id": tpl,
            "mobile": mobile_no,
            "otp": otp,
        });
        match state
            .http
            .post("https://control.msg91.com/api/v5/otp")
            .header("authkey", key)
            .json(&payload)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                tracing::info!("SMS OTP dispatched via MSG91");
                return true;
            }
            Ok(resp) => tracing::warn!(status = %resp.status(), "MSG91 returned error"),
            Err(_) => tracing::warn!("MSG91 request failed"),
        }
    }

    false
}

pub async fn dispatch_otp(
    state: &AppState,
    email: Option<&str>,
    phone: Option<&str>,
    otp: &str,
    heading: &str,
) -> OtpDeliveryOutcome {
    let email_fut = async {
        match email {
            Some(e) if !e.trim().is_empty() && e.contains('@') => {
                send_otp_email(state, e.trim(), otp, heading).await
            }
            _ => false,
        }
    };
    let sms_fut = async {
        match phone {
            Some(p) if !p.trim().is_empty() => send_otp_sms(state, p.trim(), otp).await,
            _ => false,
        }
    };
    let (email_delivered, sms_delivered) = tokio::join!(email_fut, sms_fut);
    OtpDeliveryOutcome {
        email_delivered,
        sms_delivered,
    }
}
