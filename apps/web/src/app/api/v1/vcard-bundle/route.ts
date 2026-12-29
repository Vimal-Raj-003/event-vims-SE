import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Serves a multi-contact .vcf bundle directly over HTTP so BOTH iPhone Safari AND Android Chrome
 * import all contacts cleanly in one tap (avoiding broken `blob:` `.vcf` handling on mobile browsers).
 * - iPhone/iPad (`mode=inline`): `Content-Disposition: inline` opens native iOS "Add All N Contacts" sheet.
 * - Android/Desktop (`mode=attachment`): `Content-Disposition: attachment` saves genuine `.vcf` and triggers Contacts import.
 */
export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let vcf = "";
    let filename = "vims-contacts.vcf";
    let mode = "inline";

    if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      vcf = String(form.get("vcf") ?? "");
      const rawName = String(form.get("filename") ?? "").trim();
      if (rawName) filename = rawName.replace(/[^a-zA-Z0-9._-]/g, "-");
      const rawMode = String(form.get("mode") ?? "").trim();
      if (rawMode === "attachment" || rawMode === "inline") mode = rawMode;
    } else {
      const body = (await req.json().catch(() => ({}))) as {
        vcf?: string;
        filename?: string;
        mode?: string;
      };
      vcf = String(body.vcf ?? "");
      if (body.filename) filename = body.filename.replace(/[^a-zA-Z0-9._-]/g, "-");
      if (body.mode === "attachment" || body.mode === "inline") mode = body.mode;
    }

    if (!vcf.includes("BEGIN:VCARD")) {
      return NextResponse.json({ message: "Valid vCard payload required" }, { status: 400 });
    }

    if (!filename.toLowerCase().endsWith(".vcf")) {
      filename = `${filename}.vcf`;
    }

    return new NextResponse(vcf, {
      status: 200,
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": `${mode}; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ message: "Could not build contacts bundle" }, { status: 500 });
  }
}
