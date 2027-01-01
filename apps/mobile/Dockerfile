# Multi-stage production Dockerfile for VConnect Responsive Web App + Push/Excel Proxy
FROM ghcr.io/cirruslabs/flutter:stable AS builder

WORKDIR /app/mobile
COPY apps/mobile/pubspec.yaml apps/mobile/pubspec.lock ./
RUN flutter pub get

COPY apps/mobile/ ./
RUN flutter build web --release --no-wasm-dry-run

FROM node:22-alpine AS runtime
WORKDIR /app

RUN apk add --no-cache curl \
    && npm init -y > /dev/null 2>&1 \
    && npm install --omit=dev web-push exceljs \
    && mkdir -p /app/.push-data \
    && chown -R node:node /app

COPY --from=builder --chown=node:node /app/mobile/build/web ./build/web
COPY --chown=node:node apps/mobile/serve-web.js ./serve-web.js

USER node
ENV NODE_ENV=production
ENV FLUTTER_PORT=3003
ENV VIMS_API_HOST=api
ENV VIMS_API_PORT=3002

EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3003/ > /dev/null || exit 1

CMD ["node", "serve-web.js"]
