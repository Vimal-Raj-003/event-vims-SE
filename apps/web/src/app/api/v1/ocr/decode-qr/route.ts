import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OCR_ORIGIN = (process.env.OCR_SERVICE_URL || "http://127.0.0.1:8001").replace(/\/+$/, "");

/**
 * Fast OpenCV QR photo decoder proxy — reliable fallback for iPhone Safari over local HTTP Wi-Fi
 * (handles high-res camera photos, screen glare, and distant QRs that JS decoders miss).
 */
export async function POST(req: NextRequest) {
  try {
    const incoming = await req.formData();
    const image = incoming.get("image");
    if (!image || !(image instanceof Blob)) {
      return NextResponse.json({ found: false, data: "" }, { status: 400 });
    }

    const forward = new FormData();
    forward.append("image", image, (image as File).name || "qr.jpg");

    const upstream = await fetch(`${OCR_ORIGIN}/decode-qr`, {
      method: "POST",
      body: forward,
    });
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return NextResponse.json({ found: false, data: "" }, { status: 502 });
  }
}
