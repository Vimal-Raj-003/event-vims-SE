"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { toPng } from "html-to-image";
import { apiClient } from "@/lib/api-client";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showToast } from "@/hooks/use-toast";
import {
  TimePicker12h,
  formatTime12,
  parseTime12String,
} from "@/components/TimePicker12h";

interface OrganiserEvent {
  id: string;
  name: string;
  slug?: string;
  venue: string;
  registrationUrl?: string | null;
  startAt: string;
  endAt: string;
  description?: string;
  expectedCount?: number;
  status: string;
}

type PosterTemplateId = "royal-lilac" | "midnight-cobalt" | "aurora-slate" | "cyber-emerald";

const TEMPLATES: Array<{
  id: PosterTemplateId;
  name: string;
  tag: string;
  swatch: string;
}> = [
  {
    id: "royal-lilac",
    name: "Velvet Lilac",
    tag: "Geometric",
    swatch: "linear-gradient(135deg, #1E1338 0%, #8B5CF6 65%, #C4B5FD 100%)",
  },
  {
    id: "midnight-cobalt",
    name: "Cobalt Night",
    tag: "Executive",
    swatch: "linear-gradient(135deg, #030714 0%, #1D4ED8 60%, #60A5FA 100%)",
  },
  {
    id: "aurora-slate",
    name: "Aurora Luxe",
    tag: "Editorial",
    swatch: "linear-gradient(135deg, #0D1526 0%, #2DD4BF 50%, #A78BFA 100%)",
  },
  {
    id: "cyber-emerald",
    name: "Cyber Summit",
    tag: "Neon Tech",
    swatch: "linear-gradient(135deg, #06131E 0%, #0E2B3E 55%, #10E867 100%)",
  },
];

function InvitationStudioContent() {
  const searchParams = useSearchParams();
  const presetEventId = searchParams.get("eventId") ?? "";
  const user = useAuthStore((s) => s.user);
  const posterRef = useRef<HTMLDivElement | null>(null);

  const [events, setEvents] = useState<OrganiserEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [template, setTemplate] = useState<PosterTemplateId>("royal-lilac");

  const [registrationLink, setRegistrationLink] = useState("");
  const [savingRegLink, setSavingRegLink] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copiedQr, setCopiedQr] = useState(false);

  // Card content fields (filled by selected event + AI prompt + manual edits)
  const [orgName, setOrgName] = useState(user?.organisation || "VIMS Enterprise");
  const [title, setTitle] = useState("VIMS TechSummit");
  const [year, setYear] = useState("2026");
  const [eyebrow, setEyebrow] = useState("YOU ARE CORDIALLY INVITED");
  const [subtitle, setSubtitle] = useState(
    "Join founders, enterprise leaders, and innovators to connect, collaborate, and grow.",
  );
  const [themeLabel, setThemeLabel] = useState("Innovating Today, Transforming Tomorrow");
  const [dayLabel, setDayLabel] = useState("FRIDAY");
  const [dateText, setDateText] = useState("25 December 2026");
  const [timeText, setTimeText] = useState("09:00 AM - 06:00 PM");
  const [venueText, setVenueText] = useState("Chennai Trade Centre, Chennai");
  const [speaker1, setSpeaker1] = useState("Priya Sharma");
  const [speaker1Role, setSpeaker1Role] = useState("Keynote Host");
  const [speaker2, setSpeaker2] = useState("Rahul Krishnan");
  const [speaker2Role, setSpeaker2Role] = useState("CTO, CloudNine");
  const [seatsNote, setSeatsNote] = useState("250 Seats · Digital Networking Pass Included");
  const [contactEmail, setContactEmail] = useState(user?.email || "events@vimsenterprise.com");

  useEffect(() => {
    apiClient
      .get<OrganiserEvent[] | { data?: OrganiserEvent[] }>("/events")
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        setEvents(list);
        const initial =
          list.find((e) => e.id === presetEventId) ??
          list.find((e) => e.status === "PUBLISHED") ??
          list[0];
        if (initial) {
          setSelectedEventId(initial.id);
          applyEvent(initial);
        }
      })
      .catch(() => setEvents([]));
  }, [presetEventId]);

  function applyEvent(ev: OrganiserEvent) {
    const cleanedTitle = ev.name.replace(/\b20\d{2}\b/, "").replace(/\(Demo\)/i, "").trim();
    const yearMatch = ev.name.match(/\b(20\d{2})\b/);
    setTitle(cleanedTitle || ev.name);
    setYear(yearMatch?.[1] ?? String(new Date(ev.startAt).getFullYear() || 2026));
    if (ev.description) {
      setSubtitle(ev.description);
      setThemeLabel(ev.description.slice(0, 72));
    }
    setVenueText(ev.venue);
    setRegistrationLink(ev.registrationUrl ?? "");
    const start = new Date(ev.startAt);
    const end = new Date(ev.endAt);
    if (!Number.isNaN(start.getTime())) {
      setDayLabel(start.toLocaleDateString("en-US", { weekday: "long" }).toUpperCase());
      setDateText(
        start.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
      );
      const st = start.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
      const et = !Number.isNaN(end.getTime())
        ? end.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })
        : "06:00 PM";
      setTimeText(`${st} - ${et}`);
    }
    if (ev.expectedCount) {
      setSeatsNote(`${ev.expectedCount} Seats · Digital Networking Pass Included`);
    }
  }

  function handleSelectEvent(id: string) {
    setSelectedEventId(id);
    const ev = events.find((e) => e.id === id);
    if (ev) applyEvent(ev);
  }

  async function handleSaveRegistrationLink(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId || savingRegLink) return;
    setSavingRegLink(true);
    try {
      const clean = registrationLink.trim();
      await apiClient.patch(`/events/${selectedEventId}`, {
        registrationUrl: clean || "",
      });
      setEvents((prev) =>
        prev.map((ev) => (ev.id === selectedEventId ? { ...ev, registrationUrl: clean } : ev)),
      );
      showToast(clean ? "Registration Form QR updated!" : "Reset QR to VIMS Event Page");
    } catch {
      showToast("Could not save registration link");
    } finally {
      setSavingRegLink(false);
    }
  }

  const selectedEvent = events.find((e) => e.id === selectedEventId);
  const origin = usePublicAppOrigin();
  const slugOrId = selectedEvent?.slug || selectedEvent?.id || "techsummit-2026-demo";
  const cleanedExternalReg = registrationLink.trim();
  const hasExternalReg = /^https?:\/\//i.test(cleanedExternalReg);
  // Scanning the Invitation Poster QR opens the organiser's Google Form / Registration Form directly!
  const inviteQrUrl = hasExternalReg ? cleanedExternalReg : `${origin}/invite/${slugOrId}`;
  const organiserLinkUrl = selectedEvent ? `${origin}/events/${selectedEvent.id}` : `${origin}/dashboard`;

  function handleCopyQrLink() {
    navigator.clipboard?.writeText(inviteQrUrl).catch(() => {});
    setCopiedQr(true);
    showToast("Invitation QR link copied!");
    setTimeout(() => setCopiedQr(false), 2000);
  }

  function handleCopyOrganiserLink() {
    navigator.clipboard?.writeText(organiserLinkUrl).catch(() => {});
    showToast("Organiser event link copied!");
  }

  async function handleDownloadPng() {
    if (!posterRef.current || downloading) return;
    setDownloading(true);
    try {
      const dataUrl = await toPng(posterRef.current, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${title.replace(/[^a-zA-Z0-9-]+/g, "-").toLowerCase()}-invitation.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("Invitation PNG downloaded!");
    } catch {
      showToast("Download failed");
    } finally {
      setDownloading(false);
    }
  }

  async function handleShareInvite() {
    const shareText = `You're invited to ${title} ${year}\nDate: ${dateText} · ${timeText}\nVenue: ${venueText}\n\nView full details & check in:\n${inviteQrUrl}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${title} ${year} — Invitation`,
          text: shareText,
          url: inviteQrUrl,
        });
        return;
      } catch {
        // cancelled
      }
    }
    navigator.clipboard?.writeText(shareText).catch(() => {});
    showToast("Invitation text & QR link copied!");
  }

  const titleWords = title.trim().split(/\s+/);
  const firstLineTitle =
    titleWords.length > 2 ? titleWords.slice(0, Math.ceil(titleWords.length / 2)).join(" ") : titleWords[0] || "VIMS";
  const secondLineTitle =
    titleWords.length > 2 ? titleWords.slice(Math.ceil(titleWords.length / 2)).join(" ") : titleWords.slice(1).join(" ") || "SUMMIT";

  return (
    <div className="space-y-4 pb-6">
      {/* Header + Event Picker */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">Invitation Studio</h1>
          <p className="text-[11px] text-muted-foreground">
            Pick a template · Attach Google Form QR · Share
          </p>
        </div>
        {events.length > 0 && (
          <select
            value={selectedEventId}
            onChange={(e) => handleSelectEvent(e.target.value)}
            aria-label="Select Event"
            className="max-w-[165px] truncate rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-2.5 py-1.5 text-xs font-bold text-foreground focus:outline-none"
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Registration Form Link Box (Controls where the Invitation Poster QR scans!) */}
      <form
        onSubmit={handleSaveRegistrationLink}
        className="rounded-3xl border border-[#D4B483]/45 bg-white dark:bg-[#0D1829] p-3.5 space-y-2.5 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            Registration Form Link (Poster QR)
          </span>
          <span className="rounded-full bg-[#0D9488]/15 px-2 py-0.5 text-[10px] font-bold text-[#0D9488] dark:text-[#5EEAD4]">
            {hasExternalReg ? "Google Form QR Active ✓" : "Default Invite QR"}
          </span>
        </div>
        <input
          type="url"
          value={registrationLink}
          onChange={(e) => setRegistrationLink(e.target.value)}
          placeholder="Paste your Google Form / Razorpay URL (e.g. https://forms.gle/...)"
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-[#0D9488] focus:outline-none"
        />
        <p className="text-[10px] text-muted-foreground leading-relaxed">
          Scanning the Invitation Poster QR opens your registration form directly. Before Event Day, upload your registered Excel in{" "}
          <Link href={selectedEventId ? `/events/${selectedEventId}` : "/events"} className="font-bold text-[#0D9488] underline">
            Event Details → Import Excel
          </Link>
          .
        </p>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={savingRegLink || !selectedEventId}
            className="flex-1 rounded-xl bg-[#0E1F3D] dark:bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
          >
            {savingRegLink ? "Saving…" : "Save Registration Link to QR"}
          </button>
          <button
            type="button"
            onClick={() => setShowEditor((v) => !v)}
            className="rounded-xl border border-[#DFD7C4] dark:border-white/15 px-3 py-2.5 text-xs font-bold text-foreground"
          >
            {showEditor ? "Hide Edit" : "Edit Poster"}
          </button>
        </div>
      </form>

      {/* 4 Dark+Light Universal Poster Template Selector */}
      <div className="grid grid-cols-4 gap-2">
        {TEMPLATES.map((t) => {
          const active = template === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTemplate(t.id)}
              className={`rounded-2xl border p-1.5 text-center transition-all ${
                active
                  ? "border-[#0D9488] ring-2 ring-[#0D9488]/30 bg-white dark:bg-[#0D1829]"
                  : "border-[#DFD7C4] dark:border-white/10 bg-white/80 dark:bg-white/5 opacity-85"
              }`}
            >
              <div className="h-7 w-full rounded-xl" style={{ background: t.swatch }} />
              <p className="mt-1 text-[10px] font-extrabold text-foreground truncate">{t.name}</p>
            </button>
          );
        })}
      </div>

      {/* ================================================================
          LIVE 4:5 INVITATION POSTER CANVAS (Cohesive in Dark & Light UI)
      ================================================================ */}
      <div className="rounded-[28px] overflow-hidden shadow-[0_22px_55px_-16px_rgba(0,0,0,0.45)] ring-1 ring-[#D4B483]/30 dark:ring-white/15">
        <div ref={posterRef} className="w-full aspect-[4/5] relative overflow-hidden select-none">
          {/* ─── TEMPLATE 1: VELVET LILAC (Deep plum + luminous lavender geo) ─── */}
          {template === "royal-lilac" && (
            <div
              className="relative h-full w-full flex flex-col justify-between p-5 text-white overflow-hidden"
              style={{
                background:
                  "radial-gradient(circle at 12% 10%, #3B1E6D 0%, #170F2E 48%, #0E091E 100%)",
              }}
            >
              {/* Concentric lavender arcs & bottom-right geometric star rays */}
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox="0 0 400 500"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="vl-grad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#C4B5FD" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.1" />
                  </linearGradient>
                  <linearGradient id="vl-ray" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.06" />
                    <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.55" />
                  </linearGradient>
                </defs>
                <circle cx="12" cy="12" r="76" fill="none" stroke="url(#vl-grad)" strokeWidth="18" />
                <circle cx="12" cy="12" r="46" fill="none" stroke="url(#vl-grad)" strokeWidth="12" />
                <circle cx="405" cy="245" r="145" fill="none" stroke="url(#vl-grad)" strokeWidth="26" />
                <g transform="translate(348,430)">
                  <rect x="-155" y="-26" width="170" height="52" fill="url(#vl-ray)" transform="rotate(-135)" />
                  <rect x="-165" y="-26" width="180" height="52" fill="url(#vl-ray)" transform="rotate(-180)" />
                  <rect x="-155" y="-26" width="170" height="52" fill="url(#vl-ray)" transform="rotate(135)" />
                  <rect x="-26" y="-175" width="52" height="190" fill="url(#vl-ray)" />
                </g>
              </svg>

              {/* Top Org Header */}
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="rounded-full bg-[#C4B5FD]/15 border border-[#C4B5FD]/30 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.18em] text-[#DDD6FE]">
                  {eyebrow}
                </span>
                <span className="text-[11px] font-bold text-[#E9D5FF] truncate max-w-[140px]">
                  {orgName}
                </span>
              </div>

              {/* Bold Stacked Lilac Gradient Title + Prompt Details */}
              <div className="relative z-10 mt-1 space-y-2">
                <h2
                  className="text-[31px] font-black uppercase leading-[0.94] tracking-tight break-words"
                  style={{
                    backgroundImage: "linear-gradient(110deg, #FFFFFF 0%, #DDD6FE 50%, #A78BFA 100%)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  {title} {year}
                </h2>
                <p className="text-[11px] leading-snug text-[#E2DCF5]/90 line-clamp-3 max-w-[92%]">
                  {subtitle}
                </p>
              </div>

              {/* Vertical Frosted Lavender Pill Rail (DATE / TIME / VENUE) */}
              <div className="relative z-10 flex items-center gap-3 my-1">
                <div className="flex flex-col items-center justify-between gap-3 rounded-full py-2.5 px-1.5 border border-[#C4B5FD]/25 bg-[#C4B5FD]/10 backdrop-blur-sm">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#8B5CF6] text-white">
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25" />
                    </svg>
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#8B5CF6] text-white">
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#8B5CF6] text-white">
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                    </svg>
                  </span>
                </div>

                <div className="space-y-2 min-w-0 flex-1">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[#C4B5FD]">DATE</p>
                    <p className="text-[12px] font-bold text-white leading-tight truncate">{dateText}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[#C4B5FD]">TIME</p>
                    <p className="text-[12px] font-bold text-white leading-tight truncate">{timeText}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[#C4B5FD]">VENUE</p>
                    <p className="text-[11.5px] font-bold text-white leading-tight line-clamp-2">{venueText}</p>
                  </div>
                </div>
              </div>

              {/* Bottom Dock: Contact + Scannable QR */}
              <div className="relative z-10 flex items-end justify-between gap-2 pt-2 border-t border-white/15">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[9px] font-extrabold uppercase tracking-[0.16em] text-[#C4B5FD]">
                    SCAN FOR DETAILS &amp; PASS
                  </p>
                  <p className="text-[10.5px] font-semibold text-white/90 truncate">{contactEmail}</p>
                  {speaker1 && (
                    <p className="text-[9.5px] text-[#DDD6FE]/80 truncate">
                      Featuring: {speaker1}{speaker2 ? ` · ${speaker2}` : ""}
                    </p>
                  )}
                </div>
                <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-lg">
                  <QRCodeSVG value={inviteQrUrl} size={62} level="M" bgColor="#FFFFFF" fgColor="#170F2E" />
                </div>
              </div>
            </div>
          )}

          {/* ─── TEMPLATE 2: COBALT NIGHT (Obsidian + Glowing Blue Orbs) ─── */}
          {template === "midnight-cobalt" && (
            <div
              className="relative h-full w-full flex flex-col justify-between p-5 text-white overflow-hidden"
              style={{ background: "#030714" }}
            >
              <div
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 -top-10 h-52 w-52 rounded-full opacity-80 blur-2xl"
                style={{ background: "radial-gradient(circle, #3B82F6 0%, #1D4ED8 50%, transparent 74%)" }}
              />
              <div
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-[35%] h-56 w-56 rounded-full opacity-75 blur-2xl"
                style={{ background: "radial-gradient(circle, #2563EB 0%, #1E3A8A 55%, transparent 74%)" }}
              />
              <div
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 -bottom-12 h-52 w-52 rounded-full opacity-80 blur-2xl"
                style={{ background: "radial-gradient(circle, #60A5FA 0%, #1D4ED8 55%, transparent 74%)" }}
              />

              {/* Top Brand */}
              <div className="relative z-10 flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-[0.18em] text-[#93C5FD]">{eyebrow}</span>
                <span className="font-bold text-white/85 truncate max-w-[130px]">{orgName}</span>
              </div>

              {/* Left Stacked Display Title + Right Topic */}
              <div className="relative z-10 flex items-start justify-between gap-3 pt-1">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[29px] font-black leading-[0.96] tracking-tight text-white break-words">
                    {title}
                  </h2>
                  <p className="text-[24px] font-light leading-none text-[#93C5FD] mt-0.5 tabular-nums">
                    {year}
                  </p>
                </div>
                <div className="text-right max-w-[125px] shrink-0 pt-1">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[#93C5FD]">Theme</p>
                  <p className="text-[10.5px] font-semibold leading-snug text-white/95 line-clamp-3 mt-0.5">
                    {themeLabel}
                  </p>
                </div>
              </div>

              {/* Prompt Description */}
              <p className="relative z-10 text-[10.5px] leading-snug text-slate-200/90 line-clamp-2">
                {subtitle}
              </p>

              {/* Structured Info Block: Date, Time, Venue, Speakers */}
              <div className="relative z-10 space-y-2.5 rounded-2xl bg-white/[0.06] border border-white/15 p-3 backdrop-blur-md">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#93C5FD]">
                      Date · {dayLabel}
                    </p>
                    <p className="text-[11.5px] font-extrabold text-white truncate">{dateText}</p>
                  </div>
                  <div>
                    <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#93C5FD]">Time</p>
                    <p className="text-[11.5px] font-extrabold text-white truncate">{timeText}</p>
                  </div>
                </div>

                <div className="border-t border-white/10 pt-2">
                  <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#93C5FD]">Venue</p>
                  <p className="text-[11px] font-semibold text-white line-clamp-2">{venueText}</p>
                </div>

                {(speaker1 || speaker2) && (
                  <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-2">
                    <div className="min-w-0">
                      <p className="text-[8px] font-semibold uppercase text-slate-300">{speaker1Role || "Speaker"}</p>
                      <p className="text-[11px] font-bold text-white truncate">{speaker1}</p>
                    </div>
                    {speaker2 && (
                      <div className="min-w-0">
                        <p className="text-[8px] font-semibold uppercase text-slate-300">{speaker2Role || "Guest"}</p>
                        <p className="text-[11px] font-bold text-white truncate">{speaker2}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom QR Dock */}
              <div className="relative z-10 flex items-center justify-between gap-2 pt-1">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-white truncate">{seatsNote}</p>
                  <p className="text-[9.5px] text-[#93C5FD] truncate">{contactEmail}</p>
                </div>
                <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-lg">
                  <QRCodeSVG value={inviteQrUrl} size={62} level="M" bgColor="#FFFFFF" fgColor="#030714" />
                </div>
              </div>
            </div>
          )}

          {/* ─── TEMPLATE 3: AURORA LUXE (Midnight Slate + Sweeping Aurora + Serif) ─── */}
          {template === "aurora-slate" && (
            <div
              className="relative h-full w-full flex flex-col justify-between p-5 text-white overflow-hidden"
              style={{ background: "#0B1324" }}
            >
              {/* Sweeping Mint → Electric Blue → Violet Aurora */}
              <div
                className="pointer-events-none absolute -top-10 -right-10 h-60 w-72 rounded-full blur-3xl opacity-80"
                style={{
                  background:
                    "conic-gradient(from 190deg at 50% 50%, #2DD4BF 0deg, #3B82F6 130deg, #A855F7 260deg, #2DD4BF 360deg)",
                }}
              />
              <div
                className="pointer-events-none absolute bottom-12 -left-16 h-44 w-44 rounded-full blur-3xl opacity-35"
                style={{ background: "radial-gradient(circle, #D4B483 0%, transparent 72%)" }}
              />

              {/* Top Bordered Org Crest */}
              <div className="relative z-10 flex items-start justify-between">
                <div className="inline-block border border-[#D4B483]/50 bg-white/5 px-2.5 py-1.5 backdrop-blur-sm">
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-[#F5F0E6]">
                    {orgName}
                  </p>
                </div>
                <span className="text-[10px] font-bold tracking-[0.2em] text-[#5EEAD4]">
                  {year}
                </span>
              </div>

              {/* Center Editorial Serif Headline */}
              <div className="relative z-10 space-y-2.5 my-auto py-2">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.22em] text-[#D4B483]">
                  {eyebrow}
                </p>
                <h2 className="font-serif text-[30px] font-semibold leading-[1.06] tracking-tight text-white">
                  {title}
                </h2>
                <p className="text-[11px] leading-relaxed text-slate-200/90 line-clamp-3">
                  {subtitle}
                </p>
                {themeLabel && (
                  <p className="text-[10px] font-semibold italic text-[#5EEAD4] line-clamp-1">
                    “{themeLabel}”
                  </p>
                )}
              </div>

              {/* Hairline Divider + Structured Date/Time/Venue + QR */}
              <div className="relative z-10 border-t border-white/20 pt-3 flex items-end justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#D4B483]">Date</p>
                      <p className="text-[11px] font-bold text-white truncate">{dateText}</p>
                    </div>
                    <div>
                      <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#D4B483]">Time</p>
                      <p className="text-[11px] font-bold text-white truncate">{timeText}</p>
                    </div>
                  </div>
                  <div>
                    <p className="text-[8.5px] font-bold uppercase tracking-wider text-[#D4B483]">Venue</p>
                    <p className="text-[11px] font-semibold text-white/95 line-clamp-2">{venueText}</p>
                  </div>
                  <p className="text-[9px] text-slate-300 truncate">{contactEmail}</p>
                </div>
                <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-lg">
                  <QRCodeSVG value={inviteQrUrl} size={64} level="M" bgColor="#FFFFFF" fgColor="#0B1324" />
                </div>
              </div>
            </div>
          )}

          {/* ─── TEMPLATE 4: CYBER SUMMIT (Deep Navy + Constellation + Neon Emerald) ─── */}
          {template === "cyber-emerald" && (
            <div
              className="relative h-full w-full flex flex-col justify-between p-4 text-white overflow-hidden"
              style={{
                background:
                  "radial-gradient(circle at 20% 18%, #0E354A 0%, #071929 52%, #040E1A 100%)",
              }}
            >
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
                viewBox="0 0 400 500"
                preserveAspectRatio="none"
              >
                <g stroke="#2DD4BF" strokeWidth="0.9" fill="none">
                  <line x1="20" y1="60" x2="115" y2="95" />
                  <line x1="115" y1="95" x2="210" y2="45" />
                  <line x1="210" y1="45" x2="340" y2="110" />
                  <line x1="340" y1="110" x2="385" y2="230" />
                  <line x1="35" y1="220" x2="120" y2="275" />
                  <line x1="295" y1="265" x2="385" y2="230" />
                </g>
                <g fill="#10E867">
                  <circle cx="20" cy="60" r="2.5" />
                  <circle cx="115" cy="95" r="2.5" />
                  <circle cx="210" cy="45" r="2.5" />
                  <circle cx="340" cy="110" r="2.5" />
                  <circle cx="385" cy="230" r="2.5" />
                </g>
              </svg>

              {/* Top Org Badge */}
              <div className="relative z-10 text-center">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/90">
                  {orgName}
                </p>
                <p className="text-[8.5px] font-semibold uppercase tracking-[0.22em] text-[#10E867]">
                  {eyebrow}
                </p>
              </div>

              {/* Center Headline + Stacked Year */}
              <div className="relative z-10 text-center space-y-1">
                <div className="flex items-center justify-center gap-2">
                  <h2 className="text-[25px] font-black uppercase leading-[1.02] tracking-tight">
                    <span className="text-white block">{firstLineTitle}</span>
                    <span className="text-[#10E867] block">{secondLineTitle}</span>
                  </h2>
                  <div className="flex flex-col text-[16px] font-black leading-[0.88] text-white/90 border-l-2 border-[#10E867] pl-2">
                    <span>{year.slice(0, 2)}</span>
                    <span>{year.slice(2, 4)}</span>
                  </div>
                </div>
              </div>

              {/* Corner-Anchored Wireframe Theme Box */}
              <div className="relative z-10 mx-1 border border-white/50 bg-[#04111E]/75 px-3 py-2 text-center backdrop-blur-sm">
                <span className="absolute -top-1 -left-1 h-2 w-2 bg-white" />
                <span className="absolute -top-1 -right-1 h-2 w-2 bg-white" />
                <span className="absolute -bottom-1 -left-1 h-2 w-2 bg-white" />
                <span className="absolute -bottom-1 -right-1 h-2 w-2 bg-white" />
                <p className="text-[8.5px] font-extrabold uppercase tracking-[0.2em] text-[#10E867]">
                  THEME &amp; HIGHLIGHTS
                </p>
                <p className="mt-0.5 text-[11px] font-bold leading-snug text-white line-clamp-2">
                  {themeLabel}
                </p>
                <p className="mt-0.5 text-[9.5px] text-slate-300 line-clamp-2">{subtitle}</p>
              </div>

              {/* Split Neon-Green TIME + White DATE/VENUE/QR Card */}
              <div className="relative z-10 grid grid-cols-12 rounded-2xl overflow-hidden shadow-xl">
                <div
                  className="col-span-4 flex flex-col justify-center items-center p-2.5 text-center"
                  style={{ background: "#10E867", color: "#04121E" }}
                >
                  <p className="text-[8.5px] font-black uppercase tracking-wider">TIME</p>
                  <p className="mt-1 text-[11px] font-black leading-tight">{timeText}</p>
                  <p className="mt-1 text-[8px] font-extrabold uppercase tracking-wider opacity-85">
                    {dayLabel}
                  </p>
                </div>

                <div className="col-span-8 bg-white text-[#0A1628] p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div>
                      <p className="text-[7.5px] font-black uppercase tracking-wider text-slate-500">DATE</p>
                      <p className="text-[11px] font-extrabold leading-tight truncate">{dateText}</p>
                    </div>
                    <div>
                      <p className="text-[7.5px] font-black uppercase tracking-wider text-slate-500">VENUE</p>
                      <p className="text-[10px] font-bold leading-tight text-slate-700 line-clamp-2">{venueText}</p>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <QRCodeSVG value={inviteQrUrl} size={56} level="M" bgColor="#FFFFFF" fgColor="#04121E" />
                  </div>
                </div>
              </div>

              {/* Bottom Pill Footer */}
              <div className="relative z-10 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-center">
                <p className="text-[9px] font-bold text-white/95 truncate">
                  {seatsNote} · {contactEmail}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* QR Share + Copy + Download + Organiser Link Actions */}
      <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-3.5 space-y-2.5 shadow-sm">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopyQrLink}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0E1F3D] py-3 text-xs font-extrabold text-[#F7F4EE]"
          >
            {copiedQr ? "QR Link Copied ✓" : "Copy QR Link"}
          </button>
          <button
            type="button"
            onClick={handleShareInvite}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white"
          >
            Share QR &amp; Invite
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={downloading}
            className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-2.5 text-xs font-bold text-foreground disabled:opacity-50"
          >
            {downloading ? "Saving PNG…" : "Download Card PNG"}
          </button>
          <button
            type="button"
            onClick={handleCopyOrganiserLink}
            className="rounded-2xl border border-[#D4B483]/50 bg-[#FBF9F5] dark:bg-white/5 py-2.5 text-xs font-bold text-foreground"
          >
            Copy Organiser Link
          </button>
        </div>

        <Link
          href={`/invite/${slugOrId}`}
          className="block w-full rounded-2xl bg-[#0D9488]/10 border border-[#0D9488]/25 py-2.5 text-center text-xs font-extrabold text-[#0D9488] dark:text-[#5EEAD4]"
        >
          Preview Public QR Event Details Page ↗
        </Link>
      </div>

      {/* Collapsible Manual Field Editor */}
      {showEditor && (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-2.5 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Edit Poster Details
          </p>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Organisation / Host"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
            <input
              type="text"
              placeholder="Year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
          </div>
          <input
            type="text"
            placeholder="Event Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
          />
          <input
            type="text"
            placeholder="Top Label"
            value={eyebrow}
            onChange={(e) => setEyebrow(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
          />
          <input
            type="text"
            placeholder="Theme / Topic"
            value={themeLabel}
            onChange={(e) => setThemeLabel(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
          />
          <textarea
            rows={2}
            placeholder="Description / Prompt text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
          />
          <div className="space-y-2">
            <input
              type="text"
              placeholder="Date"
              value={dateText}
              onChange={(e) => setDateText(e.target.value)}
              className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
            <TimePicker12h
              compact
              value={parseTime12String(timeText)}
              onChange={(next) => setTimeText(formatTime12(next))}
            />
          </div>
          <input
            type="text"
            placeholder="Venue"
            value={venueText}
            onChange={(e) => setVenueText(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Speaker 1"
              value={speaker1}
              onChange={(e) => setSpeaker1(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
            <input
              type="text"
              placeholder="Speaker 1 Role"
              value={speaker1Role}
              onChange={(e) => setSpeaker1Role(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Speaker 2"
              value={speaker2}
              onChange={(e) => setSpeaker2(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
            <input
              type="text"
              placeholder="Speaker 2 Role"
              value={speaker2Role}
              onChange={(e) => setSpeaker2Role(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Contact Email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
            <input
              type="text"
              placeholder="Footer / Seats Note"
              value={seatsNote}
              onChange={(e) => setSeatsNote(e.target.value)}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function OrganiserInvitationsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>}>
      <InvitationStudioContent />
    </Suspense>
  );
}
