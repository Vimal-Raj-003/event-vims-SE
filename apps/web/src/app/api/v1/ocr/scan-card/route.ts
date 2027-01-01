import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const API_ORIGIN =
  process.env.API_INTERNAL_URL ||
  process.env.RUST_API_URL ||
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/api\/v1\/?$/, "") ||
  "http://127.0.0.1:3002";

/**
 * Dedicated long-timeout proxy for Visiting Card OCR (supports multi-card photos with 4-12 cards
 * cleanly without hitting Next.js rewrite's default 30-second socket timeout).
 */
export async function POST(req: NextRequest) {
  try {
    const incomingForm = await req.formData();
    const image = incomingForm.get("image");
    if (!image || !(image instanceof Blob)) {
      return NextResponse.json({ message: "Visiting card image is required" }, { status: 400 });
    }

    const forwardForm = new FormData();
    const filename = (image as File).name || "card.jpg";
    forwardForm.append("image", image, filename);

    const headers: Record<string, string> = {};
    const auth = req.headers.get("authorization");
    if (auth) headers["authorization"] = auth;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 115_000);
    try {
      const upstream = await fetch(`${API_ORIGIN}/api/v1/ocr/scan-card`, {
        method: "POST",
        headers,
        body: forwardForm,
        signal: controller.signal,
      });

      const text = await upstream.text();
      return new NextResponse(text, {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") || "application/json",
        },
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const isAbort = (err as Error)?.name === "AbortError";
    return NextResponse.json(
      {
        message: isAbort
          ? "Card scan took too long. Try scanning fewer cards in one photo."
          : "OCR service unavailable. Please try again.",
      },
      { status: isAbort ? 504 : 502 },
    );
  }
}
