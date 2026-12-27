"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QrScanner from "qr-scanner";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";

interface ScannedContact {
  id: string;
  previewUrl: string;
  name: string;
  designation: string;
  company: string;
  phone: string;
  email: string;
  city: string;
}

function buildVcf(cards: ScannedContact[]): string {
  return cards
    .map((c) => {
      const parts = c.name.trim().split(/\s+/);
      const first = parts[0] ?? "";
      const last = parts.slice(1).join(" ");
      return [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:${last};${first};;;`,
        `FN:${c.name || "Contact"}`,
        c.company ? `ORG:${c.company}` : "",
        c.designation ? `TITLE:${c.designation}` : "",
        c.phone ? `TEL;TYPE=CELL:${c.phone}` : "",
        c.email ? `EMAIL;TYPE=WORK:${c.email}` : "",
        c.city ? `ADR;TYPE=WORK:;;;${c.city};;;` : "",
        "END:VCARD",
      ]
        .filter(Boolean)
        .join("\r\n");
    })
    .join("\r\n");
}

function downloadVCardFiles(cards: ScannedContact[], filename: string) {
  const vcf = buildVcf(cards);
  const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(
    cards.length === 1
      ? "Contact saved as .vcf"
      : `${cards.length} contacts saved as .vcf`,
  );
}

export default function ScanPage() {
  const router = useRouter();

  // Top side-by-side mode: Scan QR | Enter Event Code
  const [qrMode, setQrMode] = useState<"camera" | "code">("camera");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [eventCode, setEventCode] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<QrScanner | null>(null);

  // Multiple Visiting Cards: Scan / Upload -> Convert & Save as .vcf
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanningCount, setScanningCount] = useState(0);
  const [cards, setCards] = useState<ScannedContact[]>([]);

  useEffect(() => {
    if (!cameraOn || qrMode !== "camera" || !videoRef.current) return;
    let active = true;
    const scanner = new QrScanner(
      videoRef.current,
      (result) => {
        if (!active) return;
        const raw = result.data.trim();
        scanner.stop();
        setCameraOn(false);
        handleQrValue(raw);
      },
      { highlightScanRegion: true, highlightCodeOutline: true },
    );
    scannerRef.current = scanner;
    scanner.start().catch(() => {
      if (active) {
        setCameraError("Camera unavailable. Use Enter Event Code.");
        setCameraOn(false);
      }
    });
    return () => {
      active = false;
      scanner.stop();
      scanner.destroy();
      scannerRef.current = null;
    };
  }, [cameraOn, qrMode]);

  function handleQrValue(raw: string) {
    if (!raw) return;
    const slugMatch = raw.match(/\/e\/([^/?#]+)/);
    if (slugMatch?.[1]) {
      router.push(`/e/${encodeURIComponent(slugMatch[1])}`);
      return;
    }
    const profileMatch = raw.match(/\/profile\/([^/?#]+)/);
    if (profileMatch?.[1]) {
      router.push(`/profile/${encodeURIComponent(profileMatch[1])}`);
      return;
    }
    const idMatch = raw.match(/eventId=([^&]+)/);
    if (idMatch?.[1]) {
      router.push(`/e/${encodeURIComponent(decodeURIComponent(idMatch[1]))}`);
      return;
    }
    router.push(`/e/${encodeURIComponent(raw)}`);
  }

  function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = eventCode.trim();
    if (!cleaned) return;
    handleQrValue(cleaned);
  }

  async function handleCardFiles(fileList: FileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setScanningCount(files.length);
    const results: ScannedContact[] = [];

    for (const file of files) {
      const previewUrl = URL.createObjectURL(file);
      const id = `vc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      try {
        const fd = new FormData();
        fd.append("image", file);
        const { data } = await apiClient.post<{
          fields?: {
            firstName?: string;
            lastName?: string;
            designation?: string;
            company?: string;
            phone?: string;
            email?: string;
            city?: string;
          };
        }>("/ocr/scan-card", fd, {
          headers: { "Content-Type": "multipart/form-data" },
          timeout: 30000,
        });
        const f = data?.fields;
        results.push({
          id,
          previewUrl,
          name: `${f?.firstName ?? ""} ${f?.lastName ?? ""}`.trim() || file.name.replace(/\.[^.]+$/, ""),
          designation: f?.designation ?? "",
          company: f?.company ?? "",
          phone: f?.phone ?? "",
          email: f?.email ?? "",
          city: f?.city ?? "",
        });
      } catch {
        results.push({
          id,
          previewUrl,
          name: file.name.replace(/\.[^.]+$/, "") || "New Contact",
          designation: "",
          company: "",
          phone: "",
          email: "",
          city: "",
        });
      }
    }

    setCards((prev) => [...results, ...prev]);
    setScanningCount(0);
    showToast(
      results.length === 1
        ? "1 visiting card ready"
        : `${results.length} visiting cards ready`,
    );
  }

  function updateCard(id: string, patch: Partial<ScannedContact>) {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function removeCard(id: string) {
    setCards((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <div className="space-y-4">
      {/* Side-by-Side Top Tabs: Scan QR | Enter Event Code */}
      <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm">
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
          <button
            type="button"
            onClick={() => {
              setQrMode("camera");
              setCameraError("");
            }}
            className={`rounded-xl py-2 text-xs font-bold transition-all ${
              qrMode === "camera"
                ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            Scan QR
          </button>
          <button
            type="button"
            onClick={() => {
              setQrMode("code");
              setCameraOn(false);
            }}
            className={`rounded-xl py-2 text-xs font-bold transition-all ${
              qrMode === "code"
                ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            Enter Event Code
          </button>
        </div>

        {qrMode === "camera" ? (
          <div className="space-y-2.5">
            {cameraOn ? (
              <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3]">
                <video ref={videoRef} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setCameraOn(false)}
                  className="absolute right-2.5 top-2.5 rounded-full bg-black/60 px-3 py-1 text-xs font-bold text-white"
                >
                  Close
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCameraError("");
                  setCameraOn(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] transition-colors"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                </svg>
                Open QR Scanner
              </button>
            )}
            {cameraError && (
              <p className="text-center text-xs font-medium text-destructive">{cameraError}</p>
            )}
          </div>
        ) : (
          <form onSubmit={handleCodeSubmit} className="flex gap-2">
            <input
              type="text"
              placeholder="Event code or ID"
              value={eventCode}
              onChange={(e) => setEventCode(e.target.value)}
              className="flex-1 rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] focus:bg-white dark:focus:bg-white/10 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!eventCode.trim()}
              className="shrink-0 rounded-xl bg-[#0E1F3D] px-4 py-2.5 text-xs font-bold text-[#F7F4EE] disabled:opacity-50"
            >
              Go
            </button>
          </form>
        )}
      </div>

      {/* Multiple Visiting Cards -> Convert & Save to Phone (.vcf) */}
      <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm">
        <div>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-foreground">Visiting Cards</h2>
            {cards.length > 0 && (
              <span className="rounded-full bg-[#0E1F3D] px-2 py-0.5 text-[10px] font-bold text-[#E6DEC8]">
                {cards.length}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Upload multiple visiting cards &amp; save them to your phone (.vcf).
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              handleCardFiles(e.target.files);
              e.target.value = "";
            }
          }}
        />

        <button
          type="button"
          disabled={scanningCount > 0}
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#0E1F3D]/25 bg-[#F7F4EE] dark:bg-white/10 py-3 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#EFE9DC] disabled:opacity-50"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
          </svg>
          {scanningCount > 0
            ? `Scanning ${scanningCount} card${scanningCount === 1 ? "" : "s"}…`
            : "Upload Visiting Cards"}
        </button>

        {cards.length > 1 && (
          <button
            type="button"
            onClick={() => downloadVCardFiles(cards, "vims-visiting-cards.vcf")}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0E1F3D] py-3 text-xs font-bold text-[#F7F4EE] shadow-sm"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
            Save All {cards.length} Contacts (.vcf)
          </button>
        )}

        {cards.length > 0 && (
          <div className="space-y-3">
            {cards.map((card) => (
              <div
                key={card.id}
                className="rounded-2xl border border-[#D4B483]/50 bg-[#FBF9F5] dark:bg-white/5 p-3 space-y-2.5"
              >
                <div className="relative overflow-hidden rounded-xl border border-[#DFD7C4] dark:border-white/10 bg-black/5">
                  <img
                    src={card.previewUrl}
                    alt={card.name}
                    className="mx-auto max-h-36 w-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => removeCard(card.id)}
                    aria-label="Remove card"
                    className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs font-bold text-white"
                  >
                    ×
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Name"
                    value={card.name}
                    onChange={(e) => updateCard(card.id, { name: e.target.value })}
                    className="rounded-lg border border-border bg-white dark:bg-[#0D1829] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Company"
                    value={card.company}
                    onChange={(e) => updateCard(card.id, { company: e.target.value })}
                    className="rounded-lg border border-border bg-white dark:bg-[#0D1829] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="tel"
                    placeholder="Phone"
                    value={card.phone}
                    onChange={(e) => updateCard(card.id, { phone: e.target.value })}
                    className="rounded-lg border border-border bg-white dark:bg-[#0D1829] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="email"
                    placeholder="Email"
                    value={card.email}
                    onChange={(e) => updateCard(card.id, { email: e.target.value })}
                    className="rounded-lg border border-border bg-white dark:bg-[#0D1829] px-2.5 py-1.5 text-xs"
                  />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    downloadVCardFiles(
                      [card],
                      `${(card.name || "contact").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.vcf`,
                    )
                  }
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0E1F3D] py-2 text-xs font-bold text-[#F7F4EE]"
                >
                  Download .vcf
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
