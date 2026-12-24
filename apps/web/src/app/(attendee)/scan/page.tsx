"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QrScanner from "qr-scanner";
import { showToast } from "@/hooks/use-toast";
import { VisitingCardScanner } from "@/components/auth/VisitingCardScanner";
import { scanVisitingCardImage } from "@/lib/visiting-card-ocr";

type ScanMode = "event" | "attendee" | "visiting_card";

interface SavedVisitingCard {
  id: string;
  name: string;
  designation: string;
  company: string;
  phone: string;
  email: string;
  website: string;
  city: string;
  notes: string;
  scannedAt: string;
}

const STORAGE_KEY = "vims:scanned_visiting_cards";

const INITIAL_DEMO_CARDS: SavedVisitingCard[] = [
  {
    id: "vc-sample-1",
    name: "Arjun Mehta",
    designation: "VP of Engineering",
    company: "CloudScale India",
    phone: "+91 98450 11223",
    email: "arjun.mehta@cloudscale.in",
    website: "www.cloudscale.in",
    city: "Bengaluru",
    notes: "Met at TechSummit keynote",
    scannedAt: new Date().toISOString(),
  },
];

function buildVCardString(cards: SavedVisitingCard[]): string {
  return cards
    .map((c) => {
      const parts = c.name.trim().split(/\s+/);
      const first = parts[0] ?? "";
      const last = parts.slice(1).join(" ");
      return [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:${last};${first};;;`,
        `FN:${c.name}`,
        c.company ? `ORG:${c.company}` : "",
        c.designation ? `TITLE:${c.designation}` : "",
        c.phone ? `TEL;TYPE=CELL:${c.phone}` : "",
        c.email ? `EMAIL;TYPE=WORK:${c.email}` : "",
        c.website ? `URL:${c.website}` : "",
        c.city ? `ADR;TYPE=WORK:;;;${c.city};;;` : "",
        c.notes ? `NOTE:${c.notes}` : "",
        "END:VCARD",
      ]
        .filter(Boolean)
        .join("\r\n");
    })
    .join("\r\n");
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsv(val: string): string {
  const s = (val ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

export default function ScanQrPage() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<ScanMode>("event");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [manualInput, setManualInput] = useState("");

  // Visiting Card OCR & Saved Vault state
  const [cardScannerOpen, setCardScannerOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [savedCards, setSavedCards] = useState<SavedVisitingCard[]>([]);
  const [draftOpen, setDraftOpen] = useState(false);
  const [draft, setDraft] = useState<Omit<SavedVisitingCard, "id" | "scannedAt">>({
    name: "",
    designation: "",
    company: "",
    phone: "",
    email: "",
    website: "",
    city: "",
    notes: "",
  });

  // Load saved visiting cards from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedVisitingCard[];
        if (Array.isArray(parsed)) {
          setSavedCards(parsed);
          return;
        }
      }
      setSavedCards(INITIAL_DEMO_CARDS);
    } catch {
      setSavedCards(INITIAL_DEMO_CARDS);
    }
  }, []);

  function persistCards(next: SavedVisitingCard[]) {
    setSavedCards(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }

  function handleDetectedPayload(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;

    scannerRef.current?.stop();
    setCameraActive(false);

    try {
      const url = new URL(trimmed);
      const parts = url.pathname.split("/").filter(Boolean);
      const eIdx = parts.indexOf("e");
      if (eIdx !== -1 && parts[eIdx + 1]) {
        showToast("Event QR detected — opening event details");
        router.push(`/e/${parts[eIdx + 1]}`);
        return;
      }
      const pIdx = parts.indexOf("profile");
      if (pIdx !== -1 && parts[pIdx + 1]) {
        showToast("Attendee card detected — opening profile");
        router.push(`/profile/${parts[pIdx + 1]}?from=qr`);
        return;
      }
    } catch {
      // raw code
    }

    if (mode === "event") {
      showToast("Opening event registration…");
      router.push(`/e/${encodeURIComponent(trimmed)}`);
    } else {
      showToast("Opening attendee profile…");
      router.push(`/profile/${encodeURIComponent(trimmed)}?from=qr`);
    }
  }

  async function startCamera() {
    setCameraError("");
    if (!videoRef.current) return;
    try {
      scannerRef.current?.destroy();
      const scanner = new QrScanner(
        videoRef.current,
        (result) => {
          if (result?.data) handleDetectedPayload(result.data);
        },
        {
          preferredCamera: "environment",
          highlightScanRegion: false,
          highlightCodeOutline: false,
        },
      );
      scannerRef.current = scanner;
      await scanner.start();
      setCameraActive(true);
    } catch {
      setCameraActive(false);
      setCameraError(
        "Camera access is unavailable or blocked. Allow camera permission or paste a QR link / code below.",
      );
    }
  }

  function stopCamera() {
    scannerRef.current?.stop();
    setCameraActive(false);
  }

  useEffect(() => {
    if (mode === "visiting_card") {
      stopCamera();
    }
  }, [mode]);

  useEffect(() => {
    return () => {
      scannerRef.current?.destroy();
      scannerRef.current = null;
    };
  }, []);

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDetectedPayload(manualInput);
  }

  async function handleVisitingCardFile(file?: File) {
    if (!file) return;
    setCardScannerOpen(false);
    setOcrLoading(true);
    setOcrProgress(12);
    try {
      const result = await scanVisitingCardImage(file, setOcrProgress);
      const fullName = `${result.fields.firstName ?? ""} ${result.fields.lastName ?? ""}`.trim();
      setDraft({
        name: fullName,
        designation: result.fields.designation ?? "",
        company: result.fields.company ?? "",
        phone: result.fields.phone ?? "",
        email: result.fields.email ?? "",
        website: result.fields.websiteUrl ?? "",
        city: result.fields.city ?? "",
        notes: "",
      });
      setDraftOpen(true);
      showToast("Visiting card converted to data — review & save");
    } catch {
      setDraftOpen(true);
      showToast("Couldn't read card clearly — you can type details manually");
    } finally {
      setOcrLoading(false);
    }
  }

  function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.name.trim()) {
      showToast("Please enter the person's name");
      return;
    }
    const item: SavedVisitingCard = {
      ...draft,
      id: `vc-${Date.now()}`,
      scannedAt: new Date().toISOString(),
    };
    persistCards([item, ...savedCards]);
    setDraft({
      name: "",
      designation: "",
      company: "",
      phone: "",
      email: "",
      website: "",
      city: "",
      notes: "",
    });
    setDraftOpen(false);
    showToast(`Saved ${item.name} to your visiting cards`);
  }

  function handleDeleteCard(id: string) {
    persistCards(savedCards.filter((c) => c.id !== id));
    showToast("Card removed");
  }

  function handleExportSingleVcf(card: SavedVisitingCard) {
    const vcf = buildVCardString([card]);
    const slug = card.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "contact";
    downloadBlob(vcf, `${slug}.vcf`, "text/vcard;charset=utf-8");
    showToast(`Saved ${card.name}.vcf — open to add to mobile contacts`);
  }

  function handleExportAllVcf() {
    if (savedCards.length === 0) return;
    const vcf = buildVCardString(savedCards);
    downloadBlob(vcf, "vims-visiting-cards.vcf", "text/vcard;charset=utf-8");
    showToast(`Exported ${savedCards.length} contacts (.vcf) for your mobile`);
  }

  function handleExportAllCsv() {
    if (savedCards.length === 0) return;
    const header = ["Name", "Designation", "Company", "Phone", "Email", "Website", "City", "Notes"];
    const rows = savedCards.map((c) =>
      [c.name, c.designation, c.company, c.phone, c.email, c.website, c.city, c.notes]
        .map(escapeCsv)
        .join(","),
    );
    const csv = [header.join(","), ...rows].join("\r\n");
    downloadBlob(csv, "vims-visiting-cards.csv", "text/csv;charset=utf-8");
    showToast(`Exported ${savedCards.length} cards to CSV / Excel`);
  }

  function handleLoadSampleDraft() {
    setDraft({
      name: "Deeksha Prakash",
      designation: "Product Design Lead",
      company: "VIMS Enterprise Solutions",
      phone: "+91 98401 23456",
      email: "deeksha.prakash@vims.events",
      website: "www.vims.events",
      city: "Bengaluru",
      notes: "Collected physical visiting card at event",
    });
    setDraftOpen(true);
  }

  return (
    <div className="space-y-5">
      {/* Live Camera Visiting Card Modal */}
      {cardScannerOpen && (
        <VisitingCardScanner
          onCapture={(file) => handleVisitingCardFile(file)}
          onCancel={() => setCardScannerOpen(false)}
          onFallbackUpload={() => {
            setCardScannerOpen(false);
            galleryRef.current?.click();
          }}
        />
      )}

      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleVisitingCardFile(e.target.files?.[0])}
      />

      {/* Header */}
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F]">
          Smart Scanner Hub
        </p>
        <h1 className="mt-0.5 text-xl font-extrabold text-[#0A1628]">
          Scan QR or Visiting Cards
        </h1>
        <p className="mt-1 text-xs text-[#0E1F3D]/65 leading-relaxed">
          Scan an Event QR, connect with an attendee, or convert physical visiting cards into mobile contacts &amp; Excel.
        </p>
      </div>

      {/* 3-Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[#DFD7C4] bg-[#EFE9DC] p-1">
        {(
          [
            { key: "event", label: "Event QR" },
            { key: "attendee", label: "Attendee QR" },
            { key: "visiting_card", label: "Visiting Card" },
          ] as const
        ).map((item) => {
          const active = mode === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setMode(item.key)}
              className={`rounded-xl py-2 text-[11px] font-bold transition-all ${
                active
                  ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* ── MODE 1 & 2: QR SCANNER ───────────────────────────────────────── */}
      {mode !== "visiting_card" && (
        <>
          <div className="relative overflow-hidden rounded-3xl vims-hero border border-[#E6DEC8]/25 shadow-xl shadow-[#0A1628]/20">
            <div className="relative aspect-[4/3] w-full overflow-hidden flex items-center justify-center">
              <video
                ref={videoRef}
                muted
                playsInline
                className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
                  cameraActive ? "opacity-100" : "opacity-0"
                }`}
              />

              <div className="relative z-10 flex flex-col items-center justify-center p-6 text-center">
                <div className="relative h-44 w-44">
                  <span className="absolute left-0 top-0 h-7 w-7 rounded-tl-2xl border-l-[3px] border-t-[3px] border-[#E6DEC8]" />
                  <span className="absolute right-0 top-0 h-7 w-7 rounded-tr-2xl border-r-[3px] border-t-[3px] border-[#E6DEC8]" />
                  <span className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-2xl border-b-[3px] border-l-[3px] border-[#E6DEC8]" />
                  <span className="absolute bottom-0 right-0 h-7 w-7 rounded-br-2xl border-b-[3px] border-r-[3px] border-[#E6DEC8]" />

                  {!cameraActive && (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6DEC8]/15 border border-[#E6DEC8]/30 text-[#E6DEC8]">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                        </svg>
                      </div>
                      <span className="text-[11px] font-semibold text-[#E6DEC8]/85">
                        {mode === "event" ? "Align Event QR inside" : "Align Attendee QR inside"}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="relative z-10 flex items-center justify-between gap-3 border-t border-white/10 bg-[#07101E]/85 px-4 py-3 backdrop-blur-md">
              <span className="text-xs text-slate-300">
                {cameraActive ? "Scanning live…" : "Camera paused"}
              </span>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-xl border border-[#E6DEC8]/30 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20 transition-colors"
                >
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className="rounded-xl bg-[#E6DEC8] px-4 py-2 text-xs font-extrabold text-[#0A1628] hover:bg-white transition-colors shadow-sm"
                >
                  Start Camera
                </button>
              )}
            </div>
          </div>

          {cameraError && (
            <div className="rounded-2xl border border-[#BE123C]/25 bg-[#BE123C]/5 px-4 py-3 text-xs font-medium text-[#BE123C]">
              {cameraError}
            </div>
          )}

          <form
            onSubmit={handleManualSubmit}
            className="rounded-3xl border border-[#E6DEC8] bg-white p-5 shadow-sm space-y-3"
          >
            <label className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F]">
              {mode === "event" ? "Or Enter Event Code / QR Link" : "Or Paste Attendee Profile Link"}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={
                  mode === "event"
                    ? "e.g. techsummit-2026-demo"
                    : "e.g. https://vims.events/profile/..."
                }
                className="flex-1 rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3.5 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
              />
              <button type="submit" className="btn-navy px-4 py-2.5 text-xs font-extrabold">
                Open
              </button>
            </div>

            {mode === "event" && (
              <button
                type="button"
                onClick={() => handleDetectedPayload("techsummit-2026-demo")}
                className="w-full rounded-xl border border-[#E6DEC8] bg-[#F7F4EE] py-2.5 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
              >
                Preview Sample Event QR → TechSummit Bengaluru 2026
              </button>
            )}
          </form>
        </>
      )}

      {/* ── MODE 3: VISITING CARD SCANNER + MOBILE SAVE & EXPORT VAULT ──── */}
      {mode === "visiting_card" && (
        <div className="space-y-4">
          {/* Action Hero Card */}
          <div className="rounded-3xl vims-navy-card border border-[#E6DEC8]/25 p-5 text-white shadow-lg shadow-[#0A1628]/20 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C69B6D]">
                  Paper Card → Mobile Contacts
                </p>
                <h2 className="mt-1 text-lg font-extrabold text-white">
                  Scan Collected Visiting Cards
                </h2>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                  Snap any paper card you received at the event. OCR turns it into structured data you can save to your phone (.vcf) or export to Excel (.csv).
                </p>
              </div>
            </div>

            {ocrLoading ? (
              <div className="rounded-2xl bg-white/10 border border-[#E6DEC8]/20 p-4 space-y-2">
                <p className="text-xs font-bold text-[#E6DEC8]">
                  Converting visiting card to contact data… ({ocrProgress}%)
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-[#E6DEC8] transition-all duration-300"
                    style={{ width: `${ocrProgress}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCardScannerOpen(true)}
                  className="flex items-center justify-center gap-2 rounded-xl bg-[#E6DEC8] px-4 py-3 text-xs font-extrabold text-[#0A1628] hover:bg-white transition-colors shadow-sm"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
                  </svg>
                  Scan with Camera
                </button>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-[#E6DEC8]/30 bg-white/10 px-4 py-3 text-xs font-bold text-white hover:bg-white/20 transition-colors"
                >
                  <svg className="h-4 w-4 text-[#E6DEC8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                  </svg>
                  Upload Card Photo
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleLoadSampleDraft}
              className="w-full rounded-xl border border-white/15 bg-white/[0.06] py-2 text-[11px] font-semibold text-[#E6DEC8] hover:bg-white/10 transition-colors"
            >
              + Add Manually / Preview OCR Extracted Card
            </button>
          </div>

          {/* Review & Save Scanned Card Form */}
          {draftOpen && (
            <form
              onSubmit={handleSaveDraft}
              className="rounded-3xl border border-[#0E1F3D]/25 bg-white p-5 shadow-md space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]">
                  Review Extracted Contact
                </p>
                <button
                  type="button"
                  onClick={() => setDraftOpen(false)}
                  className="text-xs font-semibold text-[#0E1F3D]/55 hover:text-[#0A1628]"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                    Full Name *
                  </label>
                  <input
                    required
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Deeksha Prakash"
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                    Phone
                  </label>
                  <input
                    value={draft.phone}
                    onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+91 98401 23456"
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={draft.email}
                    onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))}
                    placeholder="name@company.com"
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                    Designation
                  </label>
                  <input
                    value={draft.designation}
                    onChange={(e) => setDraft((p) => ({ ...p, designation: e.target.value }))}
                    placeholder="Product Lead"
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                    Company
                  </label>
                  <input
                    value={draft.company}
                    onChange={(e) => setDraft((p) => ({ ...p, company: e.target.value }))}
                    placeholder="VIMS Enterprise"
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                    City
                  </label>
                  <input
                    value={draft.city}
                    onChange={(e) => setDraft((p) => ({ ...p, city: e.target.value }))}
                    placeholder="Bengaluru"
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] mb-1">
                  Event Note (optional)
                </label>
                <input
                  value={draft.notes}
                  onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Met at booth #12, follow up about design"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>

              <button type="submit" className="btn-navy w-full py-3 text-xs font-extrabold">
                Save to My Scanned Cards
              </button>
            </form>
          )}

          {/* Saved Cards Header + Bulk Export Buttons */}
          <div className="rounded-3xl border border-[#E6DEC8] bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F]">
                  Saved Visiting Cards
                </p>
                <p className="text-sm font-extrabold text-[#0A1628]">
                  {savedCards.length} {savedCards.length === 1 ? "Contact" : "Contacts"} Ready to Export
                </p>
              </div>
            </div>

            {/* Bulk Export Bar */}
            {savedCards.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleExportAllVcf}
                  className="btn-navy flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-bold"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" />
                  </svg>
                  Save All to Phone (.vcf)
                </button>
                <button
                  type="button"
                  onClick={handleExportAllCsv}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#DFD7C4] bg-[#F7F4EE] py-2.5 px-3 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
                >
                  <svg className="h-4 w-4 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                  </svg>
                  Export CSV / Excel
                </button>
              </div>
            )}

            {/* Saved Cards List */}
            {savedCards.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#0E1F3D]/55">
                No visiting cards scanned yet. Tap &ldquo;Scan with Camera&rdquo; above to digitize a card.
              </p>
            ) : (
              <div className="space-y-3 pt-1">
                {savedCards.map((card) => (
                  <div
                    key={card.id}
                    className="rounded-2xl border border-[#E6DEC8] bg-[#FBF9F5] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#0A1628] truncate">{card.name}</p>
                        {(card.designation || card.company) && (
                          <p className="text-xs text-[#0E1F3D]/70 truncate">
                            {[card.designation, card.company].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCard(card.id)}
                        className="rounded-lg p-1 text-[#0E1F3D]/40 hover:text-[#BE123C] hover:bg-white transition-colors"
                        aria-label={`Remove ${card.name}`}
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#0E1F3D]/70">
                      {card.phone && <span>{card.phone}</span>}
                      {card.email && <span className="truncate">{card.email}</span>}
                      {card.city && <span className="text-[#9A6B3F] font-semibold">{card.city}</span>}
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-[#EFE9DC]">
                      <span className="text-[10px] text-[#0E1F3D]/50 truncate max-w-[55%]">
                        {card.notes || "Scanned visiting card"}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleExportSingleVcf(card)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0E1F3D] px-2.5 py-1.5 text-[11px] font-bold text-[#E6DEC8] hover:bg-[#1B3B7A] transition-colors"
                      >
                        Save to Phone
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
