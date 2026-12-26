"use client";

import { useState } from "react";
import { VimsLogo } from "@/components/VimsLogo";

interface PrintableQrPosterProps {
  eventName: string;
  venue: string;
  dateLabel: string;
  eventSlug?: string;
}

// Deterministic crisp QR matrix pattern (21x21) with valid finder patterns
function buildQrMatrix(seed: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  function drawFinder(r0: number, c0: number) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r]![c0 + c] = border || inner;
      }
    }
  }

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      if (r === 6 || c === 6) {
        grid[r]![c] = (r + c) % 2 === 0;
        continue;
      }
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r]![c] = (hash >>> 0) % 100 < 52;
    }
  }
  return grid;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function PrintableQrPoster({
  eventName,
  venue,
  dateLabel,
  eventSlug = "techsummit-2026-demo",
}: PrintableQrPosterProps) {
  const [format, setFormat] = useState<"a4" | "standee">("a4");
  const [downloadedMsg, setDownloadedMsg] = useState("");
  const qrUrl = `https://se.vimsenterprise.com/e/${eventSlug}`;
  const matrix = buildQrMatrix(`${eventName}-${venue}-${eventSlug}`);

  function notify(msg: string) {
    setDownloadedMsg(msg);
    window.setTimeout(() => setDownloadedMsg(""), 2800);
  }

  function handleDownloadPng() {
    const width = format === "standee" ? 1080 : 1240;
    const height = format === "standee" ? 1920 : 1754;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background Midnight Navy gradient
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, "#0A1628");
    grad.addColorStop(0.55, "#102446");
    grad.addColorStop(1, "#0A1628");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle Champagne Gold outer frame
    ctx.strokeStyle = "rgba(212, 180, 131, 0.45)";
    ctx.lineWidth = 6;
    ctx.strokeRect(42, 42, width - 84, height - 84);

    // Top Brand Header
    ctx.textAlign = "center";
    ctx.fillStyle = "#5EEAD4";
    ctx.font = "800 34px system-ui, -apple-system, sans-serif";
    ctx.fillText("VIMS EVENTS", width / 2, 145);

    ctx.fillStyle = "#D4B483";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    ctx.fillText("ATTEND · CONNECT · GROW", width / 2, 185);

    // Event Title
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 58px system-ui, -apple-system, sans-serif";
    const titleLines = wrapLines(ctx, eventName || "VIMS Official Event", width - 180);
    let y = 295;
    for (const line of titleLines.slice(0, 3)) {
      ctx.fillText(line, width / 2, y);
      y += 72;
    }

    // Date & Venue Pill
    ctx.fillStyle = "#E6DEC8";
    ctx.font = "600 28px system-ui, -apple-system, sans-serif";
    ctx.fillText(`${dateLabel}  ·  ${venue}`, width / 2, y + 25);

    // Cream QR Card Container
    const cardW = Math.min(width - 240, 760);
    const cardH = cardW + 170;
    const cardX = (width - cardW) / 2;
    const cardY = y + 90;

    ctx.fillStyle = "#F7F4EE";
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 44);
    ctx.fill();

    // QR Code Grid
    const qrPad = 70;
    const qrBox = cardW - qrPad * 2;
    const cell = qrBox / matrix.length;
    const qrX = cardX + qrPad;
    const qrY = cardY + 55;

    ctx.fillStyle = "#0A1628";
    matrix.forEach((row, r) => {
      row.forEach((filled, c) => {
        if (filled) {
          ctx.fillRect(
            Math.round(qrX + c * cell),
            Math.round(qrY + r * cell),
            Math.ceil(cell),
            Math.ceil(cell),
          );
        }
      });
    });

    // CTA inside cream card
    ctx.fillStyle = "#0A1628";
    ctx.font = "800 42px system-ui, -apple-system, sans-serif";
    ctx.fillText("Scan to Check In & Network", width / 2, cardY + cardH - 58);

    // Bottom instructions
    ctx.fillStyle = "#CBD5E1";
    ctx.font = "500 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      "Point your phone camera at the QR code to register & meet attendees",
      width / 2,
      height - 135,
    );
    ctx.fillStyle = "#D4B483";
    ctx.font = "700 22px system-ui, -apple-system, sans-serif";
    ctx.fillText(qrUrl, width / 2, height - 88);

    const a = document.createElement("a");
    const slug = (eventName || "vims-event").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.download = `vims-${slug}-${format}-poster.png`;
    a.href = canvas.toDataURL("image/png");
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    notify(`Downloaded ${format === "a4" ? "A4 Poster" : "Standee Poster"} as PNG`);
  }

  function handlePrintPdf() {
    const win = window.open("", "_blank", "width=900,height=1100");
    if (!win) {
      notify("Please allow pop-ups to print or save as PDF.");
      return;
    }
    const qrRects = matrix
      .flatMap((row, r) =>
        row.map((filled, c) =>
          filled ? `<rect x="${c * 10}" y="${r * 10}" width="10" height="10" fill="#0A1628" />` : "",
        ),
      )
      .join("");

    win.document.write(`<!DOCTYPE html>
<html>
  <head>
    <title>${eventName} — Venue QR Poster</title>
    <style>
      @page { size: A4; margin: 0; }
      body {
        margin: 0; font-family: system-ui, -apple-system, sans-serif;
        background: linear-gradient(155deg, #0A1628 0%, #102446 55%, #0A1628 100%);
        color: #fff; min-height: 100vh; display: flex; align-items: center; justify-content: center;
        -webkit-print-color-adjust: exact; print-color-adjust: exact;
      }
      .poster {
        width: 190mm; min-height: 272mm; border: 2px solid rgba(212,180,131,0.5);
        border-radius: 18px; padding: 24mm 18mm; box-sizing: border-box;
        display: flex; flex-direction: column; align-items: center; justify-content: space-between; text-align: center;
      }
      .brand { color: #5EEAD4; font-weight: 800; letter-spacing: 0.16em; font-size: 16px; }
      .tag { color: #D4B483; font-size: 11px; letter-spacing: 0.22em; margin-top: 6px; font-weight: 700; }
      h1 { font-size: 36px; margin: 18px 0 8px; line-height: 1.15; }
      .meta { color: #E6DEC8; font-size: 15px; margin: 0; }
      .qr-card { background: #F7F4EE; border-radius: 24px; padding: 24px; margin: 24px 0; color: #0A1628; }
      .cta { font-size: 22px; font-weight: 800; margin: 16px 0 4px; }
      .sub { font-size: 13px; color: #475569; margin: 0; }
      .footer { color: #CBD5E1; font-size: 13px; }
      .url { color: #D4B483; font-weight: 700; margin-top: 6px; font-size: 12px; }
    </style>
  </head>
  <body>
    <div class="poster">
      <div>
        <div class="brand">VIMS EVENTS</div>
        <div class="tag">ATTEND · CONNECT · GROW</div>
        <h1>${eventName}</h1>
        <p class="meta">${dateLabel} · ${venue}</p>
      </div>
      <div class="qr-card">
        <svg viewBox="0 0 210 210" width="320" height="320" xmlns="http://www.w3.org/2000/svg">${qrRects}</svg>
        <p class="cta">Scan to Check In &amp; Network</p>
        <p class="sub">Open camera · Scan QR · Connect with everyone in the room</p>
      </div>
      <div class="footer">
        <div>Official Event Entry &amp; Smart Networking QR</div>
        <div class="url">${qrUrl}</div>
      </div>
    </div>
    <script>window.onload = () => { window.print(); };</script>
  </body>
</html>`);
    win.document.close();
    notify("Opened print / Save as PDF view");
  }

  return (
    <div className="rounded-3xl ios-glass p-5 sm:p-6 border border-[#D4B483]/45 space-y-5 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
            Ready-to-Print Venue Poster
          </p>
          <h2 className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
            Printable Venue QR Poster Generator
          </h2>
        </div>

        {/* Format toggle: A4 vs Standee */}
        <div className="inline-flex rounded-full border border-[#DFD7C4] dark:border-white/15 bg-[#EFE9DC] dark:bg-white/5 p-1 self-start">
          <button
            type="button"
            onClick={() => setFormat("a4")}
            className={`rounded-full px-3.5 py-1.5 text-[11px] font-extrabold transition-all ${
              format === "a4"
                ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628]"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            A4 Desk Poster
          </button>
          <button
            type="button"
            onClick={() => setFormat("standee")}
            className={`rounded-full px-3.5 py-1.5 text-[11px] font-extrabold transition-all ${
              format === "standee"
                ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628]"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            Floor Standee
          </button>
        </div>
      </div>

      {/* Visual Poster Preview */}
      <div className="flex justify-center">
        <div
          className={`w-full ${
            format === "standee" ? "max-w-[290px]" : "max-w-[360px]"
          } rounded-3xl bg-gradient-to-b from-[#0A1628] via-[#102446] to-[#0A1628] p-6 text-center text-white shadow-2xl border-2 border-[#D4B483]/50 transition-all`}
        >
          <div className="flex items-center justify-center gap-2">
            <VimsLogo size={32} variant="onDark" />
            <div className="text-left">
              <p className="text-xs font-extrabold tracking-tight text-white leading-none">
                VIMS <span className="text-[#5EEAD4]">Events</span>
              </p>
              <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-[#D4B483] mt-0.5">
                ATTEND · CONNECT · GROW
              </p>
            </div>
          </div>

          <h3 className="mt-5 text-lg font-extrabold leading-tight text-white">
            {eventName || "Your Event Name"}
          </h3>
          <p className="mt-1.5 text-[11px] font-semibold text-[#E6DEC8]">
            {dateLabel} · {venue || "Event Venue"}
          </p>

          {/* Cream QR Card */}
          <div className="mt-5 rounded-2xl bg-[#F7F4EE] p-4 text-[#0A1628] shadow-inner">
            <svg
              viewBox="0 0 210 210"
              className="mx-auto h-40 w-40 sm:h-44 sm:w-44"
              aria-label="Event Check-in QR Code"
            >
              {matrix.map((row, r) =>
                row.map((filled, c) =>
                  filled ? (
                    <rect
                      key={`${r}-${c}`}
                      x={c * 10}
                      y={r * 10}
                      width={10}
                      height={10}
                      fill="#0A1628"
                    />
                  ) : null,
                ),
              )}
            </svg>
            <p className="mt-3 text-sm font-extrabold text-[#0A1628]">
              Scan to Check In &amp; Network
            </p>
            <p className="mt-0.5 text-[10px] text-[#0E1F3D]/65">
              Open camera · Register in 10s · Meet attendees
            </p>
          </div>

          <p className="mt-4 text-[10px] font-semibold text-[#D4B483] truncate">
            {qrUrl}
          </p>
        </div>
      </div>

      {/* Download & Print Buttons */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <button
          type="button"
          onClick={handleDownloadPng}
          className="btn-navy flex-1 py-3 px-4 text-xs font-extrabold flex items-center justify-center gap-2"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
          </svg>
          Download Poster Image
        </button>
        <button
          type="button"
          onClick={handlePrintPdf}
          className="flex-1 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-3 px-4 text-xs font-extrabold text-[#0E1F3D] dark:text-[#E6DEC8] flex items-center justify-center gap-2"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0110.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0l.229 2.523a1.125 1.125 0 01-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0021 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 00-1.913-.247M6.34 18H5.25A2.25 2.25 0 013 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 011.913-.247m10.5 0a48.536 48.536 0 00-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5z" />
          </svg>
          Print / Save as PDF
        </button>
      </div>

      {downloadedMsg && (
        <p className="text-center text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4]">
          ✓ {downloadedMsg}
        </p>
      )}
    </div>
  );
}
