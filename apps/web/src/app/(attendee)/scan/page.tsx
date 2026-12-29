"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QrScanner from "qr-scanner";
import { apiClient } from "@/lib/api-client";
import { saveContactsToPhone } from "@/lib/phone-contacts";
import { showToast } from "@/hooks/use-toast";

interface ScannedContact {
  id: string;
  previewUrl?: string;
  name: string;
  company: string;
  phone: string;
  phones?: string[];
  email: string;
  location: string;
  websiteUrl: string;
  designation: string;
  industry: string;
  verificationNote?: string;
  persisted?: boolean;
}

const MAX_BATCH_FILES = 50;

/**
 * Compresses large phone photos (e.g. 6-12 MB iPhone/Android shots) to a crisp ~2000px JPEG (~350 KB)
 * with a 5-second safety timeout so slow Android browsers never hang during upload.
 */
async function compressCardImage(file: File): Promise<File> {
  if (file.size < 450 * 1024 && file.type === "image/jpeg") return file;
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("decode_timeout")), 5000);
      const el = new Image();
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = (err) => {
        clearTimeout(timer);
        reject(err);
      };
      el.src = objUrl;
    });
    const maxDim = 2400;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

function normalizePhone10(phone: string): string {
  const first = phone.split(/[\/,;]+/)[0] ?? phone;
  const digits = first.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function splitPhoneList(phone: string): string[] {
  return phone
    .split(/[\/,;]+/)
    .map((p) => p.trim())
    .filter((p) => p.replace(/\D/g, "").length >= 6);
}

function mergePhoneStrings(existingPhone: string, incomingPhone: string, incomingList?: string[]): string {
  const combined = [
    ...splitPhoneList(existingPhone),
    ...splitPhoneList(incomingPhone),
    ...(incomingList ?? []).flatMap(splitPhoneList),
  ];
  const seenDigits = new Set<string>();
  const unique: string[] = [];
  for (const num of combined) {
    const key = normalizePhone10(num) || num.replace(/\D/g, "");
    if (!key || seenDigits.has(key)) continue;
    seenDigits.add(key);
    unique.push(num);
  }
  return unique.join(" / ") || existingPhone || incomingPhone;
}

function stripVerifySuffix(rawLocation: string): { address: string; verifyNote: string } {
  const idx = rawLocation.indexOf("| Verify:");
  if (idx === -1) return { address: rawLocation.trim(), verifyNote: "" };
  return {
    address: rawLocation.slice(0, idx).trim(),
    verifyNote: rawLocation.slice(idx + "| Verify:".length).trim(),
  };
}

function downloadVCardFiles(cards: ScannedContact[], filename: string) {
  const count = saveContactsToPhone(
    cards.map((c) => ({ name: c.name, company: c.company, phone: c.phone })),
    filename,
  );
  if (count === 0) {
    showToast("No contacts to save");
    return;
  }
  showToast(
    count === 1
      ? "Opening Contacts to save 1 contact…"
      : `Opening Contacts to save all ${count} contacts at once!`,
  );
}

export default function ScanPage() {
  const router = useRouter();

  // Top side-by-side mode: Scan QR | Enter Event Code
  const [qrMode, setQrMode] = useState<"camera" | "code">("camera");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [decodingQrPhoto, setDecodingQrPhoto] = useState(false);
  const [eventCode, setEventCode] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const qrPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Visiting Cards: Up-to-50 Batch Streaming Queue -> Persist to DB + Save to Phone (.vcf) + Export Excel (.xlsx)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraCardInputRef = useRef<HTMLInputElement | null>(null);
  const cancelBatchRef = useRef(false);
  const [scanError, setScanError] = useState("");
  const [scanWarning, setScanWarning] = useState("");
  const [batchProgress, setBatchProgress] = useState<{
    active: boolean;
    currentPhoto: number;
    totalPhotos: number;
    extractedCount: number;
  }>({ active: false, currentPhoto: 0, totalPhotos: 0, extractedCount: 0 });
  const [exportingExcel, setExportingExcel] = useState(false);
  // Active fresh scans for THIS session (starts blank every time you open /scan!)
  const [cards, setCards] = useState<ScannedContact[]>([]);
  // Previously saved visiting cards tucked cleanly in collapsible history below
  const [savedHistory, setSavedHistory] = useState<ScannedContact[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Load previously saved visiting card contacts into separate collapsible History
  useEffect(() => {
    apiClient
      .get<{
        data?: Array<{
          id: string;
          fullName: string;
          designation: string;
          company: string;
          phone: string;
          email: string;
          city: string;
          industry?: string;
          websiteUrl?: string | null;
          notes?: string | null;
        }>;
      }>("/attendees/me/contacts")
      .then(({ data }) => {
        const saved = (data?.data ?? [])
          .filter((c) => (c.fullName || c.company || c.phone || c.email).trim().length > 0)
          .map((c) => {
            const rawLoc = (c.notes || c.city || "").trim();
            const { address, verifyNote } = stripVerifySuffix(rawLoc);
            return {
              id: c.id,
              name: c.fullName || c.company || "",
              company: c.company ?? "",
              phone: c.phone ?? "",
              phones: splitPhoneList(c.phone ?? ""),
              email: c.email ?? "",
              location: address || c.city || "",
              websiteUrl: c.websiteUrl ?? "",
              designation: c.designation ?? "",
              industry: c.industry ?? "",
              verificationNote: verifyNote,
              persisted: true,
            };
          });
        setSavedHistory(saved);
      })
      .catch(() => {});
  }, []);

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
        // On iPhone over local HTTP Wi-Fi, Safari blocks live getUserMedia streams.
        // Fall back smoothly to native camera photo QR capture instead of a dead error!
        setCameraOn(false);
        setCameraError("Live stream needs HTTPS — tap Snap QR Photo below (works on iPhone!)");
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
    const inviteMatch = raw.match(/\/invite\/([^/?#]+)/);
    if (inviteMatch?.[1]) {
      router.push(`/invite/${encodeURIComponent(inviteMatch[1])}`);
      return;
    }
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

  async function handleQrPhotoFile(file: File) {
    setCameraError("");
    setDecodingQrPhoto(true);
    try {
      // 1. Try fast in-browser QR decode first
      try {
        const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
        const raw = result?.data?.trim();
        if (raw) {
          showToast("QR scanned! Opening event…");
          handleQrValue(raw);
          return;
        }
      } catch {
        // Fall through to OpenCV server-side QR decoder (handles 12MP iPhone shots & screen glare!)
      }

      // 2. Reliable OpenCV multi-scale QR decoder fallback
      const compressed = await compressCardImage(file);
      const fd = new FormData();
      fd.append("image", compressed);
      const { data } = await apiClient.post<{ found?: boolean; data?: string }>(
        "/ocr/decode-qr",
        fd,
        { headers: { "Content-Type": "multipart/form-data" }, timeout: 25000 },
      );
      const decoded = data?.data?.trim();
      if (data?.found && decoded) {
        showToast("QR scanned! Opening event…");
        handleQrValue(decoded);
        return;
      }

      setCameraError("No QR code detected in photo. Try getting closer or use Enter Event Code.");
    } catch {
      setCameraError("Could not read QR photo. Try again or use Enter Event Code.");
    } finally {
      setDecodingQrPhoto(false);
    }
  }

  function handleOpenQrScanner() {
    setCameraError("");
    // If browser is on non-HTTPS local Wi-Fi (e.g. http://192.168.1.10:3001 on iPhone Safari),
    // open native iPhone Camera directly for instant QR decoding!
    const canLiveStream =
      typeof window !== "undefined" &&
      window.isSecureContext &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    if (canLiveStream) {
      setCameraOn(true);
    } else {
      qrPhotoInputRef.current?.click();
    }
  }

  function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = eventCode.trim();
    if (!cleaned) return;
    handleQrValue(cleaned);
  }

  async function handleCardFiles(fileList: FileList) {
    const allFiles = Array.from(fileList);
    if (allFiles.length === 0) return;

    const files = allFiles.slice(0, MAX_BATCH_FILES);
    if (allFiles.length > MAX_BATCH_FILES) {
      showToast(`Processing first ${MAX_BATCH_FILES} photos in this batch`);
    }

    cancelBatchRef.current = false;
    setScanError("");
    setScanWarning("");
    setBatchProgress({
      active: true,
      currentPhoto: 0,
      totalPhotos: files.length,
      extractedCount: 0,
    });

    // Track existing contacts by email & 10-digit phone so multiple photos UPDATE missing fields cleanly
    const existingByKey = new Map<string, ScannedContact>();
    const registerExisting = (item: ScannedContact) => {
      if (item.email) existingByKey.set(`e:${item.email.toLowerCase().trim()}`, item);
      for (const p of [item.phone, ...(item.phones ?? [])].flatMap(splitPhoneList)) {
        const p10 = normalizePhone10(p);
        if (p10.length >= 10) existingByKey.set(`p:${p10}`, item);
      }
    };
    for (const existing of savedHistory) registerExisting(existing);
    for (const existing of cards) registerExisting(existing);

    let totalExtracted = 0;
    let totalUpdated = 0;

    for (let idx = 0; idx < files.length; idx++) {
      if (cancelBatchRef.current) break;
      const rawFile = files[idx]!;
      setBatchProgress({
        active: true,
        currentPhoto: idx + 1,
        totalPhotos: files.length,
        extractedCount: totalExtracted,
      });

      const fallbackPreviewUrl = URL.createObjectURL(rawFile);
      const uploadFile = await compressCardImage(rawFile);

      type OcrFieldsPayload = {
        firstName?: string;
        lastName?: string;
        designation?: string;
        company?: string;
        phone?: string;
        phones?: string[];
        email?: string;
        city?: string;
        address?: string;
        websiteUrl?: string;
        industry?: string;
        verificationNote?: string;
      };

      let extractedBatch: Array<
        Omit<ScannedContact, "id" | "persisted">
      > = [];

      try {
        const fd = new FormData();
        fd.append("image", uploadFile);
        const { data } = await apiClient.post<{
          cropPreview?: string;
          isBlurry?: boolean;
          fields?: OcrFieldsPayload;
          cards?: Array<{ cropPreview?: string; fields?: OcrFieldsPayload }>;
        }>("/ocr/scan-card", fd, {
          headers: { "Content-Type": "multipart/form-data" },
          timeout: 120000,
        });

        if (data?.isBlurry) {
          setScanWarning("Photo looks blurry — retake for sharper accuracy or review/edit the extracted fields below.");
          showToast("Photo looks blurry — hold steady for sharper results");
        }

        const rawCards =
          Array.isArray(data?.cards) && data.cards.length > 0
            ? data.cards
            : data?.fields
              ? [{ cropPreview: data.cropPreview, fields: data.fields }]
              : [];

        extractedBatch = rawCards
          .map((entry) => {
            const f = entry.fields ?? {};
            const personName = `${f.firstName ?? ""} ${f.lastName ?? ""}`.trim();
            const companyName = (f.company ?? "").trim();
            const locationText = (f.address || f.city || "").trim();
            const phonesList = Array.isArray(f.phones)
              ? f.phones.map((p) => p.trim()).filter(Boolean)
              : [];
            const formattedPhone =
              phonesList.length > 1
                ? mergePhoneStrings("", (f.phone ?? "").trim(), phonesList)
                : (f.phone ?? "").trim();
            return {
              // Individual card crop returned by OCR engine (never repeats multi-card table image!)
              previewUrl: entry.cropPreview || fallbackPreviewUrl,
              // Leave Name blank on company-only cards (never duplicate Company into Name!)
              name: personName,
              company: companyName,
              phone: formattedPhone,
              phones: phonesList.length > 0 ? phonesList : splitPhoneList(formattedPhone),
              email: (f.email ?? "").trim(),
              location: locationText,
              websiteUrl: (f.websiteUrl ?? "").trim(),
              designation: (f.designation ?? "").trim(),
              industry: (f.industry ?? "").trim(),
              verificationNote: (f.verificationNote ?? "").trim(),
            };
          })
          .filter((item) => item.name || item.company || item.phone || item.email);
      } catch (err: unknown) {
        const axErr = err as {
          code?: string;
          message?: string;
          response?: { status?: number; data?: { message?: string | string[] } };
        };
        const rawMsg = axErr?.response?.data?.message;
        const serverMsg = Array.isArray(rawMsg) ? rawMsg.join(", ") : rawMsg;
        const status = axErr?.response?.status;
        let friendly = serverMsg || "";
        if (!friendly) {
          if (axErr?.code === "ECONNABORTED") {
            friendly = "OCR request timed out — try uploading fewer cards per photo or retry.";
          } else if (status === 413) {
            friendly = "Photo is too large (max 8 MB). Try taking a standard resolution photo.";
          } else if (status === 429) {
            friendly = "Too many scan requests — wait a few seconds and try again.";
          } else if (status) {
            friendly = `Upload failed (HTTP ${status}) — please retry.`;
          } else {
            friendly = "Could not reach the OCR server — check connection and retry.";
          }
        }
        setScanError(friendly);
        showToast(friendly);
        continue;
      }

      if (extractedBatch.length === 0) {
        const noTextMsg = "No readable card text detected in photo — try better lighting or closer framing.";
        setScanError(noTextMsg);
        showToast(noTextMsg);
        continue;
      }

      // Stream EVERY extracted card immediately into PostgreSQL + live UI as soon as this photo finishes!
      const photoSavedCards: ScannedContact[] = [];
      for (const extracted of extractedBatch) {
        const emailKey = extracted.email ? `e:${extracted.email.toLowerCase().trim()}` : "";
        const phoneKeys = [extracted.phone, ...(extracted.phones ?? [])]
          .flatMap(splitPhoneList)
          .map((p) => normalizePhone10(p))
          .filter((p10) => p10.length >= 10)
          .map((p10) => `p:${p10}`);

        const matchedExisting =
          (emailKey ? existingByKey.get(emailKey) : undefined) ??
          phoneKeys.map((k) => existingByKey.get(k)).find(Boolean);

        // If this card already exists across multiple photos, MERGE & UPDATE all 5 fields instead of skipping!
        if (matchedExisting) {
          const mergedPhone = mergePhoneStrings(
            matchedExisting.phone,
            extracted.phone,
            extracted.phones,
          );
          const mergedName =
            matchedExisting.name &&
            matchedExisting.name.toLowerCase() !== matchedExisting.company.toLowerCase()
              ? matchedExisting.name
              : extracted.name || matchedExisting.name;
          const mergedCompany = matchedExisting.company || extracted.company;
          const mergedEmail = matchedExisting.email || extracted.email;
          const mergedLocation =
            extracted.location.length > matchedExisting.location.length
              ? extracted.location
              : matchedExisting.location || extracted.location;
          const mergedDesignation = matchedExisting.designation || extracted.designation;
          const mergedWebsite = matchedExisting.websiteUrl || extracted.websiteUrl;
          const mergedNote = matchedExisting.verificationNote || extracted.verificationNote;

          const updatedCard: ScannedContact = {
            ...matchedExisting,
            previewUrl: matchedExisting.previewUrl || extracted.previewUrl,
            name: mergedName,
            company: mergedCompany,
            phone: mergedPhone,
            phones: splitPhoneList(mergedPhone),
            email: mergedEmail,
            location: mergedLocation,
            designation: mergedDesignation,
            websiteUrl: mergedWebsite,
            verificationNote: mergedNote,
          };

          const notesForDb = mergedNote
            ? mergedLocation
              ? `${mergedLocation} | Verify: ${mergedNote}`
              : ` | Verify: ${mergedNote}`
            : mergedLocation || undefined;

          if (updatedCard.persisted) {
            await apiClient
              .patch(`/attendees/me/contacts/${updatedCard.id}`, {
                fullName: updatedCard.name || updatedCard.company || "Contact",
                designation: updatedCard.designation,
                company: updatedCard.company,
                phone: updatedCard.phone,
                email: updatedCard.email,
                city: updatedCard.location.split(",").pop()?.trim() || updatedCard.location,
                websiteUrl: updatedCard.websiteUrl || undefined,
                notes: notesForDb,
              })
              .catch(() => {});
          }

          registerExisting(updatedCard);
          totalUpdated += 1;
          setCards((prev) => {
            const existsInCurrent = prev.some((c) => c.id === updatedCard.id);
            if (existsInCurrent) {
              return prev.map((c) => (c.id === updatedCard.id ? updatedCard : c));
            }
            return [updatedCard, ...prev];
          });
          setSavedHistory((prev) =>
            prev.map((c) => (c.id === updatedCard.id ? updatedCard : c)),
          );
          setBatchProgress((prev) => ({
            ...prev,
            extractedCount: totalExtracted + totalUpdated,
          }));
          continue;
        }

        let savedId = `vc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        let persisted = false;
        const allPhonesForDb =
          extracted.phones && extracted.phones.length > 1
            ? mergePhoneStrings("", extracted.phone, extracted.phones)
            : extracted.phone;
        const notesForDb = extracted.verificationNote
          ? extracted.location
            ? `${extracted.location} | Verify: ${extracted.verificationNote}`
            : ` | Verify: ${extracted.verificationNote}`
          : extracted.location || undefined;
        try {
          const { data: saved } = await apiClient.post<{ id: string }>("/attendees/me/contacts", {
            fullName: extracted.name || extracted.company,
            designation: extracted.designation,
            company: extracted.company,
            phone: allPhonesForDb,
            email: extracted.email,
            city: extracted.location.split(",").pop()?.trim() || extracted.location,
            industry: extracted.industry,
            websiteUrl: extracted.websiteUrl || undefined,
            notes: notesForDb,
            source: "ocr",
          });
          if (saved?.id) {
            savedId = saved.id;
            persisted = true;
          }
        } catch {
          // Keep local card state if unauthenticated
        }

        const newCard: ScannedContact = {
          id: savedId,
          persisted,
          ...extracted,
          phone: allPhonesForDb,
          phones: splitPhoneList(allPhonesForDb),
        };
        registerExisting(newCard);
        photoSavedCards.push(newCard);
      }

      if (photoSavedCards.length > 0) {
        totalExtracted += photoSavedCards.length;
        // Stream cards onto screen immediately!
        setCards((prev) => [...photoSavedCards, ...prev]);
        setBatchProgress((prev) => ({
          ...prev,
          extractedCount: totalExtracted + totalUpdated,
        }));
      }
    }

    setBatchProgress({ active: false, currentPhoto: 0, totalPhotos: 0, extractedCount: 0 });
    const summaryParts: string[] = [];
    if (totalExtracted > 0) {
      summaryParts.push(`${totalExtracted} new card${totalExtracted === 1 ? "" : "s"} saved`);
    }
    if (totalUpdated > 0) {
      summaryParts.push(`${totalUpdated} existing card${totalUpdated === 1 ? "" : "s"} updated`);
    }
    showToast(
      cancelBatchRef.current
        ? `Stopped — ${summaryParts.join(" & ") || "0 cards saved"}`
        : summaryParts.length > 0
          ? summaryParts.join(" & ")
          : "No new cards found",
    );
  }

  function updateCard(id: string, patch: Partial<ScannedContact>) {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    setSavedHistory((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  async function saveCardEdits(card: ScannedContact, silent = false) {
    const cleanName = card.name.trim() || card.company.trim();
    if (!cleanName && !card.phone.trim() && !card.email.trim()) return;
    const cleanAddress = card.location.trim();
    const notesForDb = card.verificationNote
      ? cleanAddress
        ? `${cleanAddress} | Verify: ${card.verificationNote}`
        : ` | Verify: ${card.verificationNote}`
      : cleanAddress || undefined;

    if (!card.persisted) {
      try {
        const { data: saved } = await apiClient.post<{ id: string }>("/attendees/me/contacts", {
          fullName: cleanName || "Contact",
          company: card.company.trim(),
          phone: card.phone.trim(),
          email: card.email.trim(),
          city: cleanAddress.split(",").pop()?.trim() || cleanAddress,
          websiteUrl: card.websiteUrl.trim() || undefined,
          notes: notesForDb,
          source: "manual",
        });
        if (saved?.id) {
          setCards((prev) =>
            prev.map((c) => (c.id === card.id ? { ...c, id: saved.id, persisted: true } : c)),
          );
          if (!silent) showToast("Contact saved");
        }
      } catch {
        if (!silent) showToast("Could not save contact");
      }
      return;
    }
    try {
      await apiClient.patch(`/attendees/me/contacts/${card.id}`, {
        fullName: cleanName || "Contact",
        company: card.company.trim(),
        phone: card.phone.trim(),
        email: card.email.trim(),
        city: cleanAddress.split(",").pop()?.trim() || cleanAddress,
        websiteUrl: card.websiteUrl.trim() || undefined,
        notes: notesForDb,
      });
      if (!silent) showToast("Contact updated");
    } catch {
      if (!silent) showToast("Could not save changes");
    }
  }

  async function removeCard(id: string) {
    const target = cards.find((c) => c.id === id) ?? savedHistory.find((c) => c.id === id);
    setCards((prev) => prev.filter((c) => c.id !== id));
    setSavedHistory((prev) => prev.filter((c) => c.id !== id));
    if (target?.persisted) {
      await apiClient.delete(`/attendees/me/contacts/${id}`).catch(() => {});
    }
  }

  async function clearAllHistory() {
    const toDelete = [...savedHistory];
    setSavedHistory([]);
    await Promise.allSettled(
      toDelete
        .filter((c) => c.persisted)
        .map((c) => apiClient.delete(`/attendees/me/contacts/${c.id}`)),
    );
    showToast("Saved card history cleared");
  }

  async function handleExportExcel() {
    if (exportingExcel || (cards.length === 0 && savedHistory.length === 0)) return;
    setExportingExcel(true);
    try {
      const res = await apiClient.get("/attendees/me/contacts/export", {
        responseType: "blob",
      });
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vims-visiting-cards-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Excel downloaded (.xlsx) with all details!");
    } catch {
      showToast("Could not export Excel");
    } finally {
      setExportingExcel(false);
    }
  }

  const progressPct =
    batchProgress.totalPhotos > 0
      ? Math.round((batchProgress.currentPhoto / batchProgress.totalPhotos) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Side-by-Side Top Tabs: Scan QR | Enter Event Code */}
      <div className="rounded-3xl ios-glass p-4 space-y-3">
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
            <input
              ref={qrPhotoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  handleQrPhotoFile(f);
                  e.target.value = "";
                }
              }}
            />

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
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={decodingQrPhoto}
                  onClick={handleOpenQrScanner}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] transition-colors disabled:opacity-60"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                  </svg>
                  {decodingQrPhoto ? "Reading QR Code…" : "Open QR Scanner"}
                </button>

                <button
                  type="button"
                  disabled={decodingQrPhoto}
                  onClick={() => qrPhotoInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-2 text-xs font-bold text-foreground"
                >
                  Snap / Upload QR Photo
                </button>
              </div>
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

      {/* Visiting Cards: Up-to-50 Batch Upload -> Auto-Crop -> Save to Phone (.vcf) + Export Excel (.xlsx) */}
      <div className="rounded-3xl ios-glass p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">Visiting Cards</h2>
          {cards.length > 0 && (
            <span className="rounded-full bg-[#0E1F3D] px-2.5 py-0.5 text-[10px] font-bold text-[#E6DEC8] tabular-nums">
              {cards.length}
            </span>
          )}
        </div>

        <input
          ref={cameraCardInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              handleCardFiles(e.target.files);
              e.target.value = "";
            }
          }}
        />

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

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={batchProgress.active}
            onClick={() => cameraCardInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0E1F3D] py-3.5 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] disabled:opacity-50"
          >
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
            </svg>
            {batchProgress.active ? "Scanning…" : "Take Photo"}
          </button>

          <button
            type="button"
            disabled={batchProgress.active}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-[#0E1F3D]/25 bg-[#F7F4EE] dark:bg-white/10 py-3.5 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#EFE9DC] disabled:opacity-50"
          >
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            {batchProgress.active
              ? `${batchProgress.currentPhoto}/${batchProgress.totalPhotos}…`
              : "Upload"}
          </button>
        </div>

        {scanError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-destructive"
          >
            <span>{scanError}</span>
            <button
              type="button"
              onClick={() => setScanError("")}
              aria-label="Dismiss error"
              className="shrink-0 font-bold opacity-75 hover:opacity-100"
            >
              ×
            </button>
          </div>
        )}

        {scanWarning && !scanError && (
          <div className="flex items-start justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <span>{scanWarning}</span>
            <button
              type="button"
              onClick={() => setScanWarning("")}
              aria-label="Dismiss warning"
              className="shrink-0 font-bold opacity-75 hover:opacity-100"
            >
              ×
            </button>
          </div>
        )}

        {/* Live Streaming Batch Progress Bar */}
        {batchProgress.active && (
          <div className="rounded-2xl border border-[#0D9488]/30 bg-[#0D9488]/8 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-foreground tabular-nums">
                Photo {batchProgress.currentPhoto}/{batchProgress.totalPhotos} · {batchProgress.extractedCount} extracted
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelBatchRef.current = true;
                }}
                className="rounded-lg bg-destructive/15 px-2.5 py-1 text-[11px] font-bold text-destructive"
              >
                Stop
              </button>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#0D9488] to-[#D4B483] transition-all duration-300"
                style={{ width: `${Math.max(progressPct, 8)}%` }}
              />
            </div>
          </div>
        )}

        {/* Bulk Export Row for Current Scan Session */}
        {cards.length > 0 && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={exportingExcel}
                className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
              >
                {exportingExcel ? "Exporting…" : "Export Excel"}
              </button>
              <button
                type="button"
                onClick={() => downloadVCardFiles(cards, "vims-all-visiting-cards.vcf")}
                className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0E1F3D] py-2.5 text-xs font-extrabold text-[#F7F4EE] shadow-sm"
              >
                Save All ({cards.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setCards([])}
              className="w-full rounded-xl border border-border/70 py-1.5 text-[11px] font-bold text-muted-foreground hover:text-foreground"
            >
              Clear Current Batch
            </button>
          </div>
        )}

        {cards.length > 0 && (
          <div className="space-y-3">
            {cards.map((card) => (
              <div
                key={card.id}
                className="rounded-2xl border border-[#D4B483]/45 bg-[#FBF9F5] dark:bg-white/[0.04] p-3 space-y-2.5"
              >
                {card.previewUrl ? (
                  <div className="relative overflow-hidden rounded-xl border border-[#DFD7C4] dark:border-white/10 bg-black/5">
                    <img
                      src={card.previewUrl}
                      alt={card.name || "Visiting card"}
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
                ) : (
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold text-[#0D9488] dark:text-[#5EEAD4]">Saved Contact</span>
                    <button
                      type="button"
                      onClick={() => removeCard(card.id)}
                      className="text-xs font-bold text-destructive"
                    >
                      Delete
                    </button>
                  </div>
                )}

                {/* 5 Editable Fields: Name, Company Name, Contact, Email, Address */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                        Name
                      </span>
                      <input
                        type="text"
                        autoComplete="off"
                        placeholder="e.g. Priya Sharma"
                        value={card.name}
                        onChange={(e) => updateCard(card.id, { name: e.target.value })}
                        onBlur={() => saveCardEdits(card, true)}
                        className="w-full rounded-xl border border-border bg-white dark:bg-[#0D1829] px-3 py-2 text-xs font-semibold text-foreground"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                        Company Name
                      </span>
                      <input
                        type="text"
                        autoComplete="off"
                        placeholder="e.g. Acme Tech"
                        value={card.company}
                        onChange={(e) => updateCard(card.id, { company: e.target.value })}
                        onBlur={() => saveCardEdits(card, true)}
                        className="w-full rounded-xl border border-border bg-white dark:bg-[#0D1829] px-3 py-2 text-xs text-foreground"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      Contact
                    </span>
                    <input
                      type="tel"
                      autoComplete="off"
                      placeholder="e.g. +91 98765 43210"
                      value={card.phone}
                      onChange={(e) => updateCard(card.id, { phone: e.target.value })}
                      onBlur={() => saveCardEdits(card, true)}
                      className="w-full rounded-xl border border-border bg-white dark:bg-[#0D1829] px-3 py-2 text-xs font-semibold text-foreground tabular-nums"
                    />
                  </label>

                  {card.phones && card.phones.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 px-0.5">
                      <span className="text-[10px] font-semibold text-muted-foreground">
                        Numbers found:
                      </span>
                      {card.phones.map((num) => {
                        const active = card.phone.includes(num);
                        return (
                          <button
                            key={num}
                            type="button"
                            onClick={() => {
                              const updated = { ...card, phone: num };
                              updateCard(card.id, { phone: num });
                              saveCardEdits(updated, true);
                            }}
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                              active
                                ? "bg-[#0E1F3D] text-[#F7F4EE] dark:bg-[#D4B483] dark:text-[#0A1628]"
                                : "border border-border bg-white/70 dark:bg-white/5 text-foreground"
                            }`}
                          >
                            {num}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <label className="block space-y-1">
                    <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      Email
                    </span>
                    <input
                      type="email"
                      autoComplete="off"
                      placeholder="e.g. priya@acmetech.com"
                      value={card.email}
                      onChange={(e) => updateCard(card.id, { email: e.target.value })}
                      onBlur={() => saveCardEdits(card, true)}
                      className="w-full rounded-xl border border-border bg-white dark:bg-[#0D1829] px-3 py-2 text-xs text-foreground"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="px-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                      Address
                    </span>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. 12 Anna Salai, Chennai 600002"
                      value={card.location}
                      onChange={(e) => updateCard(card.id, { location: e.target.value })}
                      onBlur={() => saveCardEdits(card, true)}
                      className="w-full rounded-xl border border-border bg-white dark:bg-[#0D1829] px-3 py-2 text-xs text-foreground"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => removeCard(card.id)}
                    className="rounded-xl border border-destructive/30 bg-destructive/5 py-2.5 text-xs font-bold text-destructive"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveCardEdits(card, true);
                      downloadVCardFiles(
                        [card],
                        `${(card.name || card.company || "contact").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.vcf`,
                      );
                    }}
                    className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-[#0E1F3D] py-2.5 text-xs font-bold text-[#F7F4EE]"
                  >
                    Save
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Collapsible Previously Saved Cards History (keeps active scan area clean & fresh!) */}
        {savedHistory.length > 0 && (
          <div className="pt-2 border-t border-border/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-extrabold text-foreground"
              >
                <span>Previously Saved ({savedHistory.length})</span>
                <svg
                  className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${showHistory ? "rotate-180" : ""}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadVCardFiles(savedHistory, "vims-saved-history-contacts.vcf")
                  }
                  className="text-[11px] font-bold text-[#0D9488] dark:text-[#5EEAD4]"
                >
                  Save All
                </button>
                <button
                  type="button"
                  onClick={clearAllHistory}
                  className="text-[11px] font-bold text-destructive"
                >
                  Clear All
                </button>
              </div>
            </div>

            {showHistory && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={exportingExcel}
                  className="w-full rounded-xl bg-[#0D9488]/12 border border-[#0D9488]/30 py-2 text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]"
                >
                  {exportingExcel ? "Exporting…" : "Export Excel"}
                </button>
                {savedHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-[#F7F4EE] dark:bg-white/[0.04] px-3 py-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-foreground truncate">
                        {item.name || item.company}
                        {item.company && item.name && item.name.toLowerCase() !== item.company.toLowerCase()
                          ? ` (${item.company})`
                          : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[item.phone, item.email].filter(Boolean).join(" · ") || "No phone/email"}
                      </p>
                      {item.location && (
                        <p className="text-[10px] text-muted-foreground/85 truncate">
                          {item.location}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeCard(item.id)}
                      className="shrink-0 text-[11px] font-bold text-destructive"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
