"use client";

import { useEffect, useState } from "react";

const FALLBACK_ORIGIN =
  process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") || "http://localhost:3001";

/**
 * Returns the public/phone-reachable origin for QR codes and shareable links.
 * Safe for event handlers & effects. For React render trees, prefer `usePublicAppOrigin()`
 * so SSR and initial client hydration always match without triggering a DOM remount.
 */
export function getPublicAppOrigin(): string {
  if (typeof window !== "undefined") {
    const h = window.location.hostname;
    // When already opened via a public HTTPS tunnel or production domain, always encode that exact origin
    if (window.location.protocol === "https:" && h !== "localhost" && h !== "127.0.0.1") {
      return window.location.origin;
    }
  }
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured && !configured.includes("localhost") && !configured.includes("127.0.0.1")) {
    return configured;
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return configured || "http://localhost:3001";
}

/**
 * Hydration-safe hook that returns a deterministic origin on SSR + first client render,
 * then updates to the live `window.location.origin` (e.g. Cloudflare tunnel) after mount.
 */
export function usePublicAppOrigin(): string {
  const [origin, setOrigin] = useState<string>(FALLBACK_ORIGIN);

  useEffect(() => {
    setOrigin(getPublicAppOrigin());
  }, []);

  return origin;
}
