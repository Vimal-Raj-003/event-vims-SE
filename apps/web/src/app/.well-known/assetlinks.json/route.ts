import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const fingerprints = String(process.env.ANDROID_APP_SHA256 || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return NextResponse.json(
    [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.vimsevents.vims_events_mobile",
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ],
    {
      headers: { "Cache-Control": "public, max-age=300" },
    },
  );
}
