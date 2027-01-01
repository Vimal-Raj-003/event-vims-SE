import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const upstreamBase = (
    process.env.INTERNAL_API_URL ||
    process.env.API_INTERNAL_URL ||
    process.env.RUST_API_URL ||
    "http://127.0.0.1:3002"
  ).replace(/\/$/, "");

  const upstreamUrl = `${upstreamBase}/api/v1/realtime/stream?token=${encodeURIComponent(token)}`;

  const upstream = await fetch(upstreamUrl, {
    headers: {
      Accept: "text/event-stream",
      ...(req.headers.get("authorization")
        ? { Authorization: req.headers.get("authorization")! }
        : {}),
    },
    cache: "no-store",
    signal: req.signal,
  });

  if (!upstream.ok || !upstream.body) {
    return new Response(await upstream.text().catch(() => "Stream unavailable"), {
      status: upstream.status || 502,
    });
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
