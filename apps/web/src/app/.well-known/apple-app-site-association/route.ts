import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const appId = String(
    process.env.IOS_APP_ID || "TEAMID.com.vimsevents.vimsEventsMobile",
  ).trim();

  return NextResponse.json(
    {
      applinks: {
        apps: [],
        details: [
          {
            appID: appId,
            paths: ["/e/*"],
          },
        ],
      },
    },
    {
      headers: { "Cache-Control": "public, max-age=300" },
    },
  );
}
