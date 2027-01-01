# Multi-stage production Dockerfile for VIMS Events Rust Axum API
FROM rust:slim-bookworm AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev ca-certificates && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml Cargo.lock ./
COPY crates ./crates

ENV CARGO_BUILD_JOBS=2
RUN cargo build --release -p vims-api

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 10001 vims

WORKDIR /app
COPY --from=builder /app/target/release/vims-api /usr/local/bin/vims-api
COPY migrations ./migrations

USER vims
ENV APP_ENV=production
ENV RUST_HOST=0.0.0.0
ENV RUST_PORT=3002
ENV RUST_LOG=vims_api=info,tower_http=info

EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3002/api/v1/health || exit 1

CMD ["/usr/local/bin/vims-api"]
