"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { toPng } from "html-to-image";
import { AnimatePresence, motion } from "framer-motion";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showToast } from "@/hooks/use-toast";

export interface ApprovedQrEvent {
  id: string;
  name: string;
  slug?: string;
  shortHash?: string;
  venue: string;
  startAt: string;
  status?: string;
  qrUrl?: string;
  checkinPath?: string;
  invitePath?: string;
  qrDataUrl?: string;
}

interface BottomShareAppsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  shareText: string;
  shareUrl: string;
  qrCardRef?: React.RefObject<HTMLDivElement | null>;
  downloadFilename?: string;
}

export function BottomShareAppsSheet({
  isOpen,
  onClose,
  title,
  shareText,
  shareUrl,
  qrCardRef,
  downloadFilename = "vims-event-qr.png",
}: BottomShareAppsSheetProps) {
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const fullMessage = `${shareText}\n${shareUrl}`;

  async function buildPngBlob(): Promise<Blob | null> {
    if (!qrCardRef?.current) return null;
    try {
      const dataUrl = await toPng(qrCardRef.current, { pixelRatio: 3, cacheBust: true });
      const res = await fetch(dataUrl);
      return await res.blob();
    } catch {
      return null;
    }
  }

  async function handleDownloadPng() {
    if (!qrCardRef?.current || saving) return;
    setSaving(true);
    try {
      const dataUrl = await toPng(qrCardRef.current, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = downloadFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("Event QR PNG saved!");
    } catch {
      showToast("Could not save PNG");
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      showToast("QR link copied!");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast("Copy failed");
    }
  }

  async function handleNativeSystemShare() {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        const blob = await buildPngBlob();
        if (blob) {
          const file = new File([blob], downloadFilename, { type: "image/png" });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title,
              text: shareText,
              url: shareUrl,
              files: [file],
            });
            onClose();
            return;
          }
        }
        await navigator.share({ title, text: shareText, url: shareUrl });
        onClose();
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    await handleCopyLink();
  }

  const apps = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      bg: "bg-[#25D366]",
      onClick: () => {
        window.open(`https://wa.me/?text=${encodeURIComponent(fullMessage)}`, "_blank", "noopener,noreferrer");
        onClose();
      },
      icon: (
        <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
        </svg>
      ),
    },
    {
      id: "telegram",
      label: "Telegram",
      bg: "bg-[#26A5E4]",
      onClick: () => {
        window.open(
          `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
          "_blank",
          "noopener,noreferrer",
        );
        onClose();
      },
      icon: (
        <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M11.944 0A12 12 0 000 12a12 12 0 0012 12 12 12 0 0012-12A12 12 0 0012 0a12 12 0 00-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 01.171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
        </svg>
      ),
    },
    {
      id: "email",
      label: "Email",
      bg: "bg-[#EA4335]",
      onClick: () => {
        window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(fullMessage)}`;
        onClose();
      },
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
        </svg>
      ),
    },
    {
      id: "sms",
      label: "Messages",
      bg: "bg-[#10B981]",
      onClick: () => {
        window.location.href = `sms:?body=${encodeURIComponent(fullMessage)}`;
        onClose();
      },
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zM21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
        </svg>
      ),
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      bg: "bg-[#0A66C2]",
      onClick: () => {
        window.open(
          `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
          "_blank",
          "noopener,noreferrer",
        );
        onClose();
      },
      icon: (
        <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
        </svg>
      ),
    },
    {
      id: "twitter",
      label: "X / Twitter",
      bg: "bg-[#0F172A]",
      onClick: () => {
        window.open(
          `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
          "_blank",
          "noopener,noreferrer",
        );
        onClose();
      },
      icon: (
        <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      ),
    },
    {
      id: "copy",
      label: copied ? "Copied!" : "Copy Link",
      bg: "bg-[#0E1F3D]",
      onClick: handleCopyLink,
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" />
        </svg>
      ),
    },
    {
      id: "save",
      label: saving ? "Saving…" : "Save QR",
      bg: "bg-[#D97706]",
      onClick: handleDownloadPng,
      icon: (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
        </svg>
      ),
    },
  ];

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[999] flex items-end lg:items-center justify-center lg:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#050A14]/65 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            className="relative z-10 w-full max-w-[430px] lg:max-w-md rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#E6DEC8] dark:border-white/15 bg-white dark:bg-[#0D1829] px-5 pt-3 lg:pt-5 pb-7 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />

            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                  Share via Apps
                </p>
                <h3 className="text-base font-extrabold text-foreground truncate">{title}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
                aria-label="Close share sheet"
              >
                ✕
              </button>
            </div>

            <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-[#F7F4EE] dark:bg-white/5 border border-[#E6DEC8] dark:border-white/10 px-3 py-2">
              <p className="text-[11px] font-mono text-muted-foreground truncate">{shareUrl}</p>
              <button
                type="button"
                onClick={handleCopyLink}
                className="shrink-0 rounded-lg bg-[#0E1F3D] px-2.5 py-1 text-[10px] font-bold text-[#F7F4EE]"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>

            {/* Apps Grid */}
            <div className="grid grid-cols-4 gap-3">
              {apps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={app.onClick}
                  className="flex flex-col items-center gap-1.5 rounded-2xl py-2 transition-transform active:scale-95 hover:bg-muted/50"
                >
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-md ${app.bg}`}
                  >
                    {app.icon}
                  </div>
                  <span className="text-[11px] font-semibold text-foreground/85 leading-tight">
                    {app.label}
                  </span>
                </button>
              ))}
            </div>

            {/* Native OS Bottom Sheet Trigger (all installed phone apps) */}
            <button
              type="button"
              onClick={handleNativeSystemShare}
              className="mt-4 w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110 active:scale-[0.99] transition-all"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
              </svg>
              More Apps (System Share Sheet)
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface EventQrShareSheetProps {
  event: ApprovedQrEvent | null;
  onClose: () => void;
  headline?: string;
}

export function EventQrShareSheet({
  event,
  onClose,
  headline = "Approved & Event Created",
}: EventQrShareSheetProps) {
  const userRole = useAuthStore((s) => s.user?.role);
  const qrCardRef = useRef<HTMLDivElement | null>(null);
  const [qrMode, setQrMode] = useState<"checkin" | "invite">("checkin");
  const [shareOpen, setShareOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [mounted, setMounted] = useState(false);

  const origin = usePublicAppOrigin();

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!event || !mounted) return null;

  const slugOrId = event.slug || event.id;
  const checkinUrl = `${origin}${event.checkinPath || `/e/${slugOrId}`}`;
  const inviteUrl = `${origin}${event.invitePath || `/invite/${slugOrId}`}`;
  const activeUrl = qrMode === "checkin" ? checkinUrl : inviteUrl;

  const dateObj = event.startAt ? new Date(event.startAt) : null;
  const dateLabel =
    dateObj && !Number.isNaN(dateObj.getTime())
      ? dateObj.toLocaleString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        })
      : "";

  const filename = `${event.name.replace(/[^a-zA-Z0-9-]+/g, "-").toLowerCase()}-${qrMode}-qr.png`;

  async function handleDownload() {
    if (!qrCardRef.current || downloading) return;
    setDownloading(true);
    try {
      const dataUrl = await toPng(qrCardRef.current, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("Event QR PNG downloaded!");
    } catch {
      showToast("Download failed");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <>
      {createPortal(
        <div className="fixed inset-0 z-[990] flex items-end lg:items-center justify-center lg:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#050A14]/65 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 310 }}
            className="relative z-10 w-full max-w-[430px] lg:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#D4B483]/40 bg-[#F7F4EE] dark:bg-[#0B1424] px-4 lg:px-5 pt-3 lg:pt-5 pb-7 shadow-2xl space-y-3.5"
          >
          <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              {headline}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white dark:bg-white/10 text-xs font-bold text-foreground shadow-sm"
              aria-label="Close QR sheet"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
            <button
              type="button"
              onClick={() => setQrMode("checkin")}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                qrMode === "checkin"
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-foreground/70"
              }`}
            >
              Event Day Check-In
            </button>
            <button
              type="button"
              onClick={() => setQrMode("invite")}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                qrMode === "invite"
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-foreground/70"
              }`}
            >
              Pre-Register Invite
            </button>
          </div>

          {/* Printable Event QR Card */}
          <div
            ref={qrCardRef}
            className="rounded-3xl bg-[#071022] border border-[#D4B483]/35 p-5 text-center text-white space-y-3 shadow-lg"
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D4B483]">
              {qrMode === "checkin" ? "Event Day Venue Check-In QR" : "Invitation & Pre-Register QR"}
            </p>
            <p className="text-base font-extrabold leading-snug">{event.name}</p>
            <div className="mx-auto inline-flex rounded-2xl bg-white p-3 shadow-lg">
              <QRCodeSVG
                value={activeUrl}
                size={180}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#0A1628"
              />
            </div>
            <p className="text-[11px] text-slate-300">
              {event.venue}
              {dateLabel ? ` · ${dateLabel}` : ""}
            </p>
            <p className="text-[10px] text-[#5EEAD4]">
              {qrMode === "checkin"
                ? "Event Day: Scan → Email OTP Login (or Walk-In Register)"
                : "Before Event: Scan → Register Name, Email, Contact & Business Details"}
            </p>
          </div>

          {/* Primary Actions: Share + Download + Copy + Customise Your Invitation */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg shadow-[#0D9488]/25 hover:brightness-110 active:scale-[0.99] transition-all"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
              </svg>
              Share Event QR
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="rounded-2xl bg-[#0E1F3D] py-2.5 text-xs font-bold text-[#F7F4EE] disabled:opacity-60"
              >
                {downloading ? "Saving…" : "Download PNG"}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(activeUrl).catch(() => {});
                  showToast("QR link copied!");
                }}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 py-2.5 text-xs font-bold text-foreground"
              >
                Copy Link
              </button>
            </div>

            {userRole === "super-admin" ? (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href={event.checkinPath || `/e/${slugOrId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-[#D4B483] to-[#E6DEC8] py-2.5 text-xs font-extrabold text-[#0A1628] shadow-sm hover:brightness-105 transition-all"
                >
                  Open Check-In ↗
                </Link>
                <Link
                  href={event.invitePath || `/invite/${slugOrId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 py-2.5 text-xs font-extrabold text-foreground hover:border-[#0D9488]/50 transition-all"
                >
                  Open Invite Page ↗
                </Link>
              </div>
            ) : (
              <Link
                href={`/invitations?eventId=${encodeURIComponent(event.id)}`}
                onClick={onClose}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#D4B483] to-[#E6DEC8] py-3 text-xs font-extrabold text-[#0A1628] shadow-sm hover:brightness-105 transition-all"
              >
                ✨ Customise Your Invitation
              </Link>
            )}
          </div>
          </motion.div>
        </div>,
        document.body,
      )}

      <BottomShareAppsSheet
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        title={event.name}
        shareText={`You're invited to ${event.name} at ${event.venue}${dateLabel ? ` (${dateLabel})` : ""}. Scan or tap the link to check in & connect:`}
        shareUrl={activeUrl}
        qrCardRef={qrCardRef}
        downloadFilename={filename}
      />
    </>
  );
}
