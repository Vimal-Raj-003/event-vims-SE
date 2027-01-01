# syntax=docker/dockerfile:1.6
# Multi-stage production Dockerfile for VIMS Events Rust Axum API
FROM rust:slim-bookworm AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev ca-certificates && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml Cargo.lock ./
COPY crates ./crates

# Limit parallel rustc jobs so small VPS plans don't run out of memory.
ENV CARGO_BUILD_JOBS=2
ENV CARGO_INCREMENTAL=0

# Cache the crates.io registry and target dir across deploys so rebuilds only recompile changed crates.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/app/target \
    cargo build --release -p vims-api \
    && cp /app/target/release/vims-api /usr/local/bin/vims-api

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libssl3 && rm -rf /var/lib/apt/lists/* \
    && useradd -m -u 10001 vims

WORKDIR /app
COPY --from=builder /usr/local/bin/vims-api /usr/local/bin/vims-api
COPY migrations ./migrations

USER vims
ENV APP_ENV=production
ENV RUST_HOST=0.0.0.0
ENV RUST_PORT=3002
ENV RUST_LOG=vims_api=info,tower_http=info

EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3002/api/v1/health || exit 1

CMD ["/usr/local/bin/vims-api"]
