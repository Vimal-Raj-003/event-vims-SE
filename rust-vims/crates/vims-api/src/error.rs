use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    BadRequest(String),
    #[error("{0}")]
    Unauthorized(String),
    #[error("{0}")]
    Forbidden(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Conflict(String),
    #[error("{0}")]
    TooManyRequests(String),
    #[error("Database error: {0}")]
    Db(#[from] sqlx::Error),
    #[error("Internal error: {0}")]
    Internal(String),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, label, msg) = match self {
            AppError::BadRequest(m) => (StatusCode::BAD_REQUEST, "Bad Request", m),
            AppError::Unauthorized(m) => (StatusCode::UNAUTHORIZED, "Unauthorized", m),
            AppError::Forbidden(m) => (StatusCode::FORBIDDEN, "Forbidden", m),
            AppError::NotFound(m) => (StatusCode::NOT_FOUND, "Not Found", m),
            AppError::Conflict(m) => (StatusCode::CONFLICT, "Conflict", m),
            AppError::TooManyRequests(m) => {
                (StatusCode::TOO_MANY_REQUESTS, "Too Many Requests", m)
            }
            AppError::Db(err) => {
                tracing::error!(error = %err, "Database query failed");
                match err {
                    sqlx::Error::RowNotFound => {
                        (StatusCode::NOT_FOUND, "Not Found", "Requested record was not found".into())
                    }
                    _ => (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Internal Server Error",
                        "A database error occurred".into(),
                    ),
                }
            }
            AppError::Internal(m) => {
                tracing::error!(error = %m, "Internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Internal Server Error",
                    "An internal server error occurred".into(),
                )
            }
        };

        let body = Json(json!({
            "statusCode": status.as_u16(),
            "error": label,
            "message": msg,
        }));
        (status, body).into_response()
    }
}

pub type AppResult<T> = Result<T, AppError>;
