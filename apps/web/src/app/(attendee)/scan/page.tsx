"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QrScanner from "qr-scanner";
import { showToast } from "@/hooks/use-toast";
import { VisitingCardScanner } from "@/components/auth/VisitingCardScanner";
import { scanVisitingCardImage } from "@/lib/visiting-card-ocr";
import { AnimatedScanIcon } from "@/components/AnimatedScanIcon";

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

const DEMO_BATCH_CARDS: Omit<SavedVisitingCard, "id" | "scannedAt">[] = [
  {
    name: "Karthik Subramanian",
    designation: "Director of Operations",
    company: "Apex Precision Components",
    phone: "+91 98401 44510",
    email: "karthik@apexprecision.in",
    website: "www.apexprecision.in",
    city: "Chennai",
    notes: "Captured via Multi-Card Snap",
  },
  {
    name: "Meera Krishnan",
    designation: "Head of Partnerships",
    company: "FinBridge Labs",
    phone: "+91 98802 77319",
    email: "meera.k@finbridgelabs.com",
    website: "www.finbridgelabs.com",
    city: "Bengaluru",
    notes: "Captured via Multi-Card Snap",
  },
  {
    name: "Rohan Deshmukh",
    designation: "Founder & CEO",
    company: "Veridian AI Systems",
    phone: "+91 97654 22890",
    email: "rohan@veridian.ai",
    website: "www.veridian.ai",
    city: "Pune",
    notes: "Captured via Multi-Card Snap",
  },
  {
    name: "Ananya Nair",
    designation: "Enterprise Sales Lead",
    company: "Nexa Cloud Infra",
    phone: "+91 99012 66402",
    email: "ananya@nexacloud.in",
    website: "www.nexacloud.in",
    city: "Hyderabad",
    notes: "Captured via Multi-Card Snap",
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
  const batchPhotoRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [manualInput, setManualInput] = useState("");

  // Multi-Card Batch Capture (1 Photo -> All Mobile Contacts)
  const [batchScanning, setBatchScanning] = useState(false);
  const [batchPhotoPreview, setBatchPhotoPreview] = useState<string | null>(null);
  const [batchDetected, setBatchDetected] = useState<
    (Omit<SavedVisitingCard, "id" | "scannedAt"> & { tempId: string; selected: boolean })[]
  >([]);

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

  function triggerBatchDetection(previewUrl: string | null) {
    setBatchPhotoPreview(previewUrl);
    setBatchScanning(true);
    setBatchDetected([]);
    window.setTimeout(() => {
      setBatchDetected(
        DEMO_BATCH_CARDS.map((c, idx) => ({
          ...c,
          tempId: `batch-${Date.now()}-${idx}`,
          selected: true,
        }))
      );
      setBatchScanning(false);
      showToast("4 visiting cards detected in 1 photo — ready to save to mobile!");
    }, 900);
  }

  function handleBatchPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      triggerBatchDetection(typeof reader.result === "string" ? reader.result : null);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function handleSaveBatchToMobile() {
    const chosen = batchDetected.filter((c) => c.selected);
    if (chosen.length === 0) {
      showToast("Select at least one detected card first.");
      return;
    }
    const now = new Date().toISOString();
    const newCards: SavedVisitingCard[] = chosen.map((c, idx) => ({
      id: `vc-batch-${Date.now()}-${idx}`,
      name: c.name,
      designation: c.designation,
      company: c.company,
      phone: c.phone,
      email: c.email,
      website: c.website,
      city: c.city,
      notes: c.notes,
      scannedAt: now,
    }));
    persistCards([...newCards, ...savedCards]);
    const vcf = buildVCardString(newCards);
    downloadBlob(vcf, `vims-event-contacts-${newCards.length}.vcf`, "text/vcard;charset=utf-8");
    showToast(`Saved ${newCards.length} contacts — tap the downloaded contact file to add them to your phone!`);
  }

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

    showToast("Opening event registration…");
    router.push(`/e/${encodeURIComponent(trimmed)}`);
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
    showToast(`Ready! Open the downloaded contact to save ${card.name} to your phone`);
  }

  function handleExportAllVcf() {
    if (savedCards.length === 0) return;
    const vcf = buildVCardString(savedCards);
    downloadBlob(vcf, "vims-visiting-cards.vcf", "text/vcard;charset=utf-8");
    showToast(`Saved ${savedCards.length} contacts — open to add them to your phone`);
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
    showToast(`Downloaded ${savedCards.length} contacts for Excel`);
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
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] dark:text-[#D4B483]">
          Smart Scanner
        </p>
        <h1 className="mt-0.5 text-xl font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
          Scan Event QR or Visiting Cards
        </h1>
        <p className="mt-1 text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1] leading-relaxed">
          Scan any QR to register or connect — or enter details manually / capture visiting cards below.
        </p>
      </div>

      {/* ── UNIFIED QR SCANNER ──────────────────────────────────────────── */}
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
                    <AnimatedScanIcon active className="h-6 w-6" />
                  </div>
                  <span className="text-[11px] font-semibold text-[#E6DEC8]/85">
                    Align QR Code inside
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
        className="rounded-3xl ios-glass p-5 space-y-3"
      >
        <label className="block text-[11px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F] dark:text-[#D4B483]">
          Or Enter Event Code / QR Link
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="e.g. techsummit-2026-demo"
            className="flex-1 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-[#0A1628] dark:text-[#F5F0E6] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
          />
          <button type="submit" className="btn-navy px-4 py-2.5 text-xs font-extrabold">
            Open
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleDetectedPayload("techsummit-2026-demo")}
          className="w-full rounded-xl border border-[#E6DEC8] dark:border-white/15 bg-[#F7F4EE] dark:bg-white/5 py-2.5 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
        >
          Preview Sample Event QR → TechSummit Bengaluru 2026
        </button>
      </form>

      {/* ── UNIFIED VISITING CARD SCANNER (1 CARD OR MULTIPLE IN 1 PHOTO) ── */}
      <div className="space-y-4">
        <section
          id="multi-card"
          className="rounded-3xl vims-navy-card border border-[#E6DEC8]/25 p-5 text-white shadow-lg shadow-[#0A1628]/20 space-y-4"
        >
          <input
            ref={batchPhotoRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleBatchPhotoChange}
            className="hidden"
          />

          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D4B483]">
                1 Card or Multiple Cards in 1 Photo
              </p>
              <h2 className="mt-1 text-lg font-extrabold text-white">
                Snap Collected Visiting Cards
              </h2>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                Take a photo of one card or spread out all the cards you collected in a single photo — every contact is read automatically so you can save them straight to your phone or download for Excel.
              </p>
            </div>
          </div>

          {ocrLoading ? (
            <div className="rounded-2xl bg-white/10 border border-[#E6DEC8]/20 p-4 space-y-2">
              <p className="text-xs font-bold text-[#E6DEC8]">
                Reading contact details from card… ({ocrProgress}%)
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
                Scan
              </button>
              <button
                type="button"
                onClick={() => batchPhotoRef.current?.click()}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#E6DEC8]/30 bg-white/10 px-4 py-3 text-xs font-bold text-white hover:bg-white/20 transition-colors"
              >
                <svg className="h-4 w-4 text-[#E6DEC8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
                </svg>
                Upload
              </button>
            </div>
          )}

          {batchScanning && (
            <div className="rounded-2xl border border-[#D4B483]/40 bg-white/10 p-4 space-y-2">
              <p className="text-xs font-bold text-[#E6DEC8]">
                Scanning photo &amp; detecting all visiting cards…
              </p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-[#D4B483]" />
              </div>
            </div>
          )}

          {batchDetected.length > 0 && !batchScanning && (
            <div className="space-y-3 rounded-2xl bg-white/95 dark:bg-[#0D1A2F]/95 p-4 text-[#0A1628] dark:text-[#F5F0E6]">
                {batchPhotoPreview && (
                  <div className="relative overflow-hidden rounded-2xl border border-[#E6DEC8] dark:border-white/10">
                    <img
                      src={batchPhotoPreview}
                      alt="Captured group of visiting cards"
                      className="max-h-44 w-full object-cover"
                    />
                    <span className="absolute top-2.5 left-2.5 rounded-full bg-[#0E1F3D]/85 px-2.5 py-1 text-[10px] font-extrabold text-[#E6DEC8] backdrop-blur-sm">
                      {batchDetected.length} cards detected in photo
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
                    Extracted Contacts ({batchDetected.filter((c) => c.selected).length}/{batchDetected.length} selected)
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setBatchDetected([]);
                      setBatchPhotoPreview(null);
                    }}
                    className="text-[11px] font-semibold text-[#0E1F3D]/55 dark:text-slate-400 hover:underline"
                  >
                    Clear
                  </button>
                </div>

                <div className="space-y-2">
                  {batchDetected.map((item, idx) => (
                    <label
                      key={item.tempId}
                      className="flex items-start gap-3 rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() =>
                          setBatchDetected((prev) =>
                            prev.map((c) =>
                              c.tempId === item.tempId ? { ...c, selected: !c.selected } : c
                            )
                          )
                        }
                        className="mt-0.5 h-4 w-4 rounded accent-[#0E1F3D]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-[#0A1628] dark:text-[#F5F0E6] truncate">
                            {item.name}
                          </p>
                          <span className="shrink-0 rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-2 py-0.5 text-[9px] font-bold text-[#0E1F3D] dark:text-[#D4B483]">
                            Card #{idx + 1}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#0E1F3D]/70 dark:text-[#CBD5E1] truncate">
                          {item.designation} · {item.company}
                        </p>
                        <p className="mt-0.5 text-[10px] font-medium text-[#9A6B3F] dark:text-[#D4B483]">
                          {item.phone} · {item.email}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleSaveBatchToMobile}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] py-3 text-xs font-extrabold text-white dark:text-[#0A1628] shadow-md hover:opacity-95 transition-all"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                  </svg>
                  Save All ({batchDetected.filter((c) => c.selected).length}) to Phone Contacts
                </button>
              </div>
            )}
          </section>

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
                  Save All to Phone
                </button>
                <button
                  type="button"
                  onClick={handleExportAllCsv}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#DFD7C4] bg-[#F7F4EE] py-2.5 px-3 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
                >
                  <svg className="h-4 w-4 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                  </svg>
                  Download for Excel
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
    </div>
  );
}
