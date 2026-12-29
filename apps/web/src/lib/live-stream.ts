"use client";

import { getStoredTokens } from "./api-client";

export interface LiveEventPayload {
  eventId?: string;
  name?: string;
  venue?: string;
  slug?: string;
  status?: string;
  reason?: string;
  organiser?: { name?: string; organisation?: string };
}

export interface LiveEventHandlers {
  onEventRequested?: (payload: LiveEventPayload) => void;
  onEventApproved?: (payload: LiveEventPayload) => void;
  onEventRejected?: (payload: LiveEventPayload) => void;
  onConnected?: () => void;
}

/**
 * Opens a same-origin Server-Sent Events (SSE) stream via `/api/v1/realtime/stream`
 * so both mobile phones on Wi-Fi / HTTPS tunnels receive sub-100ms live push updates
 * over port 3001 with zero CORS or firewall port issues.
 */
export function subscribeLiveEvents(handlers: LiveEventHandlers): () => void {
  if (typeof window === "undefined") return () => {};

  const tokens = getStoredTokens();
  if (!tokens?.accessToken) return () => {};

  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    const latest = getStoredTokens();
    if (!latest?.accessToken) return;

    const url = `/api/v1/realtime/stream?token=${encodeURIComponent(latest.accessToken)}`;
    es = new EventSource(url);

    es.addEventListener("connected", () => {
      handlers.onConnected?.();
    });

    es.addEventListener("event:requested", (ev) => {
      try {
        handlers.onEventRequested?.(JSON.parse((ev as MessageEvent).data));
      } catch {
        handlers.onEventRequested?.({});
      }
    });

    es.addEventListener("event:approved", (ev) => {
      try {
        handlers.onEventApproved?.(JSON.parse((ev as MessageEvent).data));
      } catch {
        handlers.onEventApproved?.({});
      }
    });

    es.addEventListener("event:rejected", (ev) => {
      try {
        handlers.onEventRejected?.(JSON.parse((ev as MessageEvent).data));
      } catch {
        handlers.onEventRejected?.({});
      }
    });

    es.onerror = () => {
      es?.close();
      es = null;
      if (!closed) {
        retryTimer = setTimeout(connect, 2500);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    es?.close();
    es = null;
  };
}
