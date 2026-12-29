"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { toPng } from "html-to-image";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { showToast } from "@/hooks/use-toast";
import { BottomShareAppsSheet } from "@/components/EventQrShareSheet";
import { TimePicker12h, to24HourString, type Time12Value } from "@/components/TimePicker12h";

interface CreateEventFormState {
  name: string;
  description: string;
  eventDate: string; // YYYY-MM-DD
  hour12: string; // "01".."12"
  minute: string; // "00".."55"
  meridiem: "AM" | "PM";
  venue: string;
  venueMapUrl: string;
  registrationUrl: string;
  expectedCount: number | undefined;
  brandPrimary: string;
  brandSecondary: string;
}

interface RequestedEvent {
  id: string;
  name: string;
  slug?: string;
  shortHash?: string;
  venue: string;
  startAt: string;
  endAt: string;
  status: string;
  rejectionReason?: string | null;
}

interface PlaceSuggestion {
  id: string;
  name: string;
  address: string;
  lat: string | null;
  lon: string | null;
  mapsUrl: string;
  embedQuery?: string;
}

const INITIAL_FORM: CreateEventFormState = {
  name: "",
  description: "",
  eventDate: "",
  hour12: "10",
  minute: "00",
  meridiem: "AM",
  venue: "",
  venueMapUrl: "",
  registrationUrl: "",
  expectedCount: undefined,
  brandPrimary: "#0E1F3D",
  brandSecondary: "#D4B483",
};

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const inputCls =
  "block w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none transition-colors";

function formatPreviewDate(dateStr: string): string {
  if (!dateStr) return "";
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function NoScrollCalendarPicker({
  value,
  onChange,
  onClose,
}: {
  value: string;
  onChange: (nextDate: string) => void;
  onClose: () => void;
}) {
  const today = useMemo(() => new Date(), []);
  const initialDate = value ? new Date(`${value}T12:00:00`) : today;
  const [viewYear, setViewYear] = useState(
    Number.isNaN(initialDate.getTime()) ? today.getFullYear() : initialDate.getFullYear(),
  );
  const [viewMonth, setViewMonth] = useState(
    Number.isNaN(initialDate.getTime()) ? today.getMonth() : initialDate.getMonth(),
  );

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  function goPrevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goNextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const todayIso = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <div
      onWheel={(e) => e.preventDefault()}
      className="mt-2 overflow-hidden select-none rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0A1526] p-3.5 shadow-lg space-y-3"
    >
      {/* Button-only Month Switcher (No scrolling — tap Up/Down buttons to change month) */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-extrabold text-foreground leading-none">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            Tap arrows to switch month
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goPrevMonth}
            aria-label="Previous month"
            title="Previous month"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 text-foreground hover:bg-[#EFE9DC] active:scale-95 transition-all"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
            </svg>
          </button>
          <button
            type="button"
            onClick={goNextMonth}
            aria-label="Next month"
            title="Next month"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0E1F3D] text-[#F7F4EE] hover:bg-[#1B3B7A] active:scale-95 transition-all"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-[10px] font-bold uppercase text-muted-foreground py-1">
            {w}
          </span>
        ))}
      </div>

      {/* Static Month Grid (Zero Scroll) */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {cells.map((day, idx) => {
          if (day === null) return <span key={`empty-${idx}`} />;
          const iso = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
          const isSelected = value === iso;
          const isToday = iso === todayIso;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => {
                onChange(iso);
                onClose();
              }}
              className={`h-9 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                isSelected
                  ? "bg-[#0D9488] text-white shadow-sm"
                  : isToday
                    ? "border border-[#0E1F3D] dark:border-[#D4B483] text-foreground bg-[#EFE9DC]/60 dark:bg-white/10"
                    : "text-foreground hover:bg-[#EFE9DC] dark:hover:bg-white/10"
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-border/60">
        <button
          type="button"
          onClick={() => {
            onChange(todayIso);
            onClose();
          }}
          className="text-[11px] font-bold text-[#0D9488] hover:underline"
        >
          Today
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-muted px-3 py-1 text-[11px] font-bold text-foreground"
        >
          Done
        </button>
      </div>
    </div>
  );
}

export default function NewEventPage() {
  const qrCardRef = useRef<HTMLDivElement | null>(null);
  const suppressMapSearchRef = useRef(false);
  const mapBoxRef = useRef<HTMLDivElement | null>(null);
  const [form, setForm] = useState<CreateEventFormState>(INITIAL_FORM);
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Google Maps location search state
  const [mapQuery, setMapQuery] = useState("");
  const [mapEmbedQuery, setMapEmbedQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [showPlaceDropdown, setShowPlaceDropdown] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [error, setError] = useState("");

  // Populated after submitting request to Super Admin
  const [requestedEvent, setRequestedEvent] = useState<RequestedEvent | null>(null);
  const [qrGenerated, setQrGenerated] = useState(false);
  const [qrMode, setQrMode] = useState<"checkin" | "invite">("checkin");
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [downloadingQr, setDownloadingQr] = useState(false);

  const set = <K extends keyof CreateEventFormState>(key: K, value: CreateEventFormState[K]) =>
    setForm((p) => ({ ...p, [key]: value }));

  // Close Maps dropdown on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (mapBoxRef.current && !mapBoxRef.current.contains(e.target as Node)) {
        setShowPlaceDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Live Google Maps location search (debounced)
  useEffect(() => {
    if (suppressMapSearchRef.current) {
      suppressMapSearchRef.current = false;
      return;
    }
    const q = mapQuery.trim();
    if (q.length < 2) {
      setPlaceResults([]);
      setShowPlaceDropdown(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingPlaces(true);
      try {
        const res = await fetch(`/api/v1/places/search?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { results?: PlaceSuggestion[] };
        if (!cancelled) {
          setPlaceResults(data.results ?? []);
          setShowPlaceDropdown(true);
        }
      } catch {
        if (!cancelled) setPlaceResults([]);
      } finally {
        if (!cancelled) setSearchingPlaces(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mapQuery]);

  function handleSelectPlace(place: PlaceSuggestion) {
    const cleanName = place.name.replace(/^Use\s+"|" on Google Maps$/g, "").trim();
    suppressMapSearchRef.current = true;
    setForm((prev) => ({
      ...prev,
      venue: prev.venue.trim() ? prev.venue : cleanName,
      venueMapUrl: place.mapsUrl,
    }));
    setMapQuery(cleanName);
    setMapEmbedQuery(place.embedQuery || place.address || cleanName);
    setPlaceResults([]);
    setShowPlaceDropdown(false);
    showToast("Google Maps location selected!");
  }

  function handleUseDirectGoogleMapsLink() {
    const q = mapQuery.trim() || form.venue.trim();
    if (!q) {
      showToast("Enter a location or paste a Google Maps link first");
      return;
    }
    suppressMapSearchRef.current = true;
    const isUrl = /^https?:\/\//i.test(q);
    const gmapsUrl = isUrl
      ? q
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    setForm((prev) => ({
      ...prev,
      venue: prev.venue.trim() || isUrl ? prev.venue : q,
      venueMapUrl: gmapsUrl,
    }));
    if (!isUrl) setMapEmbedQuery(q);
    setPlaceResults([]);
    setShowPlaceDropdown(false);
    showToast("Google Maps link attached!");
  }

  function handleUseMyGps() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      showToast("GPS not supported in this browser");
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude.toFixed(6);
          const lon = pos.coords.longitude.toFixed(6);
          const res = await fetch(`/api/v1/places/search?lat=${lat}&lon=${lon}`);
          const data = (await res.json()) as { results?: PlaceSuggestion[] };
          const first = data.results?.[0];
          if (first) {
            handleSelectPlace(first);
          } else {
            const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
            setForm((p) => ({ ...p, venueMapUrl: gmapsUrl }));
            setMapEmbedQuery(`${lat},${lon}`);
            showToast("Current GPS pin set on Google Maps!");
          }
        } catch {
          showToast("Could not resolve GPS address");
        } finally {
          setLocatingGps(false);
        }
      },
      () => {
        setLocatingGps(false);
        showToast("Allow location permission to pin current spot");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  const refreshEventStatus = useCallback(
    async (eventId: string, silent = true) => {
      if (!silent) setCheckingStatus(true);
      try {
        const { data } = await apiClient.get<RequestedEvent>(`/events/${eventId}`);
        setRequestedEvent((prev) => {
          if (prev && prev.status !== "PUBLISHED" && data.status === "PUBLISHED") {
            showToast("Admin approved your event! Event is now created & live.");
          } else if (prev && prev.status !== "REJECTED" && data.status === "REJECTED") {
            showToast("Admin declined your event request.");
          }
          return data;
        });
      } catch {
        // ignore transient polling errors
      } finally {
        if (!silent) setCheckingStatus(false);
      }
    },
    [],
  );

  // Instant live SSE push + lightweight backup poll while waiting for Admin decision
  useEffect(() => {
    if (!requestedEvent || requestedEvent.status !== "PENDING_APPROVAL") return;

    const unsubscribe = subscribeLiveEvents({
      onEventApproved: (payload) => {
        if (!payload?.eventId || payload.eventId === requestedEvent.id) {
          refreshEventStatus(requestedEvent.id, true);
        }
      },
      onEventRejected: (payload) => {
        if (!payload?.eventId || payload.eventId === requestedEvent.id) {
          refreshEventStatus(requestedEvent.id, true);
        }
      },
    });

    const interval = setInterval(() => {
      refreshEventStatus(requestedEvent.id, true);
    }, 6000);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, [requestedEvent, refreshEventStatus]);

  async function handleSubmitRequest(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.name.trim() || !form.venue.trim() || !form.description.trim()) {
      setError("Please fill Event Name, Description, and Venue.");
      return;
    }
    if (!form.eventDate) {
      setError("Please select the Event Date.");
      return;
    }

    const time24 = to24HourString({
      hour12: form.hour12,
      minute: form.minute,
      meridiem: form.meridiem,
    });
    const startDate = new Date(`${form.eventDate}T${time24}:00`);
    if (Number.isNaN(startDate.getTime())) {
      setError("Invalid date or time selected.");
      return;
    }
    // Derive endAt automatically (+4 hours) so user only enters one clean Date and Time
    const endDate = new Date(startDate.getTime() + 4 * 60 * 60 * 1000);

    const resolvedMapUrl =
      form.venueMapUrl.trim() ||
      (mapQuery.trim()
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery.trim())}`
        : "");

    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        startAt: startDate.toISOString(),
        endAt: endDate.toISOString(),
        venue: form.venue.trim(),
        ...(resolvedMapUrl && { venueMapUrl: resolvedMapUrl }),
        ...(form.registrationUrl.trim() && { registrationUrl: form.registrationUrl.trim() }),
        ...(form.expectedCount && { expectedCount: form.expectedCount }),
        brandPrimary: form.brandPrimary,
        brandSecondary: form.brandSecondary,
      };
      const { data } = await apiClient.post<RequestedEvent>("/events", payload);
      setRequestedEvent(data);
      setQrGenerated(false);
      showToast("Request sent to Super Admin for approval!");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      setError(
        Array.isArray(msg)
          ? msg.join(", ")
          : typeof msg === "string"
            ? msg
            : "Could not submit event request. Please check fields and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResubmit() {
    if (!requestedEvent || resubmitting) return;
    setResubmitting(true);
    try {
      await apiClient.post(`/events/${requestedEvent.id}/submit-approval`);
      await refreshEventStatus(requestedEvent.id, true);
      showToast("Resubmitted to Super Admin for approval!");
    } catch {
      showToast("Could not resubmit request");
    } finally {
      setResubmitting(false);
    }
  }

  function handleGenerateQr() {
    if (!requestedEvent || requestedEvent.status !== "PUBLISHED") return;
    setQrGenerated(true);
    showToast("Event QR generated!");
  }

  const origin = usePublicAppOrigin();
  const attendeeCheckinUrl = requestedEvent
    ? `${origin}/e/${requestedEvent.slug || requestedEvent.id}`
    : "";
  const attendeeInviteUrl = requestedEvent
    ? `${origin}/invite/${requestedEvent.slug || requestedEvent.id}`
    : "";
  const activeQrUrl = qrMode === "checkin" ? attendeeCheckinUrl : attendeeInviteUrl;
  const organiserEventUrl = requestedEvent ? `${origin}/events/${requestedEvent.id}` : "";

  function handleCopy(url: string, label: string) {
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast(`${label} copied`);
  }

  function handleShareQr() {
    if (!requestedEvent) return;
    setShareSheetOpen(true);
  }

  async function handleDownloadQrPng() {
    if (!qrCardRef.current || downloadingQr || !requestedEvent) return;
    setDownloadingQr(true);
    try {
      const dataUrl = await toPng(qrCardRef.current, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${requestedEvent.name.replace(/[^a-zA-Z0-9-]+/g, "-").toLowerCase()}-qr.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("Event QR PNG downloaded!");
    } catch {
      showToast("Download failed");
    } finally {
      setDownloadingQr(false);
    }
  }

  // ── Status Screen: Pending Admin Approval / Approved & Created / Rejected ──
  if (requestedEvent) {
    const startDateObj = new Date(requestedEvent.startAt);
    const dateLabel = startDateObj.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const timeLabel = startDateObj.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    const isPending = requestedEvent.status === "PENDING_APPROVAL";
    const isApproved = requestedEvent.status === "PUBLISHED";
    const isRejected = requestedEvent.status === "REJECTED";

    return (
      <div className="space-y-4 pb-6">
        <div
          className={`rounded-3xl border bg-white dark:bg-[#0D1829] p-5 space-y-4 shadow-sm ${
            isApproved
              ? "border-emerald-500/35"
              : isRejected
                ? "border-rose-500/35"
                : "border-amber-500/40"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            {isPending && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                Waiting for Admin Approval
              </span>
            )}
            {isApproved && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Approved &amp; Event Created
              </span>
            )}
            {isRejected && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                Request Rejected
              </span>
            )}

            <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
              {isApproved ? "Live" : isPending ? "Pending" : requestedEvent.status}
            </span>
          </div>

          <div>
            <h1 className="text-xl font-extrabold text-foreground leading-snug">
              {requestedEvent.name}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {requestedEvent.venue} · {dateLabel} · {timeLabel}
            </p>
          </div>

          {isPending && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-amber-300/60 dark:border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <p className="font-bold">Request sent to Super Admin</p>
                <p className="mt-1 opacity-90">
                  Direct event creation is disabled. Once the Super Admin accepts your request, your
                  event will be created automatically and Event QR will unlock right here.
                </p>
              </div>

              <button
                type="button"
                onClick={() => refreshEventStatus(requestedEvent.id, false)}
                disabled={checkingStatus}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0E1F3D] py-3 text-xs font-extrabold text-[#F7F4EE] hover:bg-[#1B3B7A] disabled:opacity-60 transition-colors"
              >
                {checkingStatus ? "Checking Approval Status…" : "Check Approval Status"}
              </button>

              <button
                type="button"
                disabled
                className="w-full rounded-2xl border border-dashed border-[#DFD7C4] dark:border-white/15 py-3 text-xs font-bold text-muted-foreground opacity-60 cursor-not-allowed"
              >
                Generate Event QR (Unlocks after Admin accepts)
              </button>
            </div>
          )}

          {isRejected && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-rose-300/60 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10 p-3.5 text-xs text-rose-900 dark:text-rose-200">
                <p className="font-bold">Admin Reason:</p>
                <p className="mt-1">{requestedEvent.rejectionReason || "No reason provided."}</p>
              </div>
              <button
                type="button"
                onClick={handleResubmit}
                disabled={resubmitting}
                className="w-full rounded-2xl bg-[#0E1F3D] py-3 text-xs font-extrabold text-[#F7F4EE] disabled:opacity-60"
              >
                {resubmitting ? "Resubmitting…" : "Resubmit Request to Admin"}
              </button>
            </div>
          )}

          {isApproved && !qrGenerated && (
            <button
              type="button"
              onClick={handleGenerateQr}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-md hover:brightness-110"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
              </svg>
              Generate Event QR
            </button>
          )}

          {isApproved && qrGenerated && (
            <div className="space-y-3 pt-1">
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

              <div
                ref={qrCardRef}
                className="rounded-3xl bg-[#071022] border border-[#D4B483]/30 p-5 text-center text-white space-y-3"
              >
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D4B483]">
                  {qrMode === "checkin" ? "Event Day Venue Check-In QR" : "Invitation & Pre-Register QR"}
                </p>
                <p className="text-base font-extrabold leading-tight">{requestedEvent.name}</p>
                <div className="mx-auto inline-flex rounded-2xl bg-white p-3 shadow-lg">
                  <QRCodeSVG
                    value={activeQrUrl}
                    size={168}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#0A1628"
                  />
                </div>
                <p className="text-[11px] text-slate-300">
                  {requestedEvent.venue} · {dateLabel} · {timeLabel}
                </p>
                <p className="text-[10px] text-[#5EEAD4]">
                  {qrMode === "checkin"
                    ? "Event Day: Scan → Email OTP Login (or Walk-In Register) → Network"
                    : "Before Event: Scan → Register Name, Email, Contact & Business Details"}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleShareQr}
                  className="rounded-2xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white"
                >
                  Share QR
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  disabled={downloadingQr}
                  className="rounded-2xl bg-[#0E1F3D] py-2.5 text-xs font-extrabold text-[#F7F4EE]"
                >
                  {downloadingQr ? "Saving…" : "Download PNG"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(activeQrUrl, qrMode === "checkin" ? "Check-In QR link" : "Invite QR link")
                  }
                  className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-2.5 text-xs font-bold text-foreground"
                >
                  Copy QR Link
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(organiserEventUrl, "Organiser link")}
                  className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-2.5 text-xs font-bold text-foreground"
                >
                  Copy Organiser Link
                </button>
              </div>

              <Link
                href={`/invitations?eventId=${encodeURIComponent(requestedEvent.id)}`}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#D4B483] to-[#E6DEC8] py-3 text-xs font-extrabold text-[#0A1628] shadow-md hover:brightness-105 transition-all"
              >
                ✨ Customise Your Invitation
              </Link>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60">
            <Link
              href="/events"
              className="rounded-2xl border border-[#D4B483]/50 bg-[#0E1F3D]/5 dark:bg-white/5 py-2.5 text-center text-xs font-bold text-foreground"
            >
              My Events
            </Link>
            <Link
              href={`/events/${requestedEvent.id}`}
              className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 py-2.5 text-center text-xs font-bold text-foreground"
            >
              View Details →
            </Link>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setRequestedEvent(null);
            setQrGenerated(false);
            setForm(INITIAL_FORM);
            setMapQuery("");
          }}
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 py-3 text-xs font-bold text-muted-foreground"
        >
          + Request Another Event
        </button>

        <BottomShareAppsSheet
          isOpen={shareSheetOpen}
          onClose={() => setShareSheetOpen(false)}
          title={requestedEvent.name}
          shareText={`Join ${requestedEvent.name} at ${requestedEvent.venue} (${dateLabel} · ${timeLabel}):`}
          shareUrl={activeQrUrl}
          qrCardRef={qrCardRef}
          downloadFilename={`${requestedEvent.name.replace(/[^a-zA-Z0-9-]+/g, "-").toLowerCase()}-qr.png`}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <div>
        <h1 className="text-xl font-extrabold text-foreground tracking-tight">Request New Event</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Step 1: Send request to Super Admin · Step 2: Event goes live once Admin approves
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmitRequest} className="space-y-4">
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-4 shadow-sm">
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Event Name <span className="text-destructive">*</span>
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Chennai Founders Summit 2026"
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Description <span className="text-destructive">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="What is this event about? Keynote, networking, agenda…"
              className={inputCls + " resize-none"}
            />
          </div>

          {/* Event Date: Button-only No-Scroll Calendar Picker */}
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Event Date <span className="text-destructive">*</span>
            </label>
            <button
              type="button"
              onClick={() => setCalendarOpen((v) => !v)}
              className={`${inputCls} flex items-center justify-between text-left cursor-pointer`}
            >
              <span className={form.eventDate ? "font-semibold text-foreground" : "text-muted-foreground/70"}>
                {form.eventDate ? formatPreviewDate(form.eventDate) : "Select event date"}
              </span>
              <svg className="h-4 w-4 text-muted-foreground shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
              </svg>
            </button>

            {calendarOpen && (
              <NoScrollCalendarPicker
                value={form.eventDate}
                onChange={(iso) => set("eventDate", iso)}
                onClose={() => setCalendarOpen(false)}
              />
            )}
          </div>

          {/* Event Time: App-Wide Clean 12h Time Picker (01-12 : 00-59 + AM/PM) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-foreground">
              Event Time <span className="text-destructive">*</span>
            </label>

            <TimePicker12h
              value={{
                hour12: form.hour12,
                minute: form.minute,
                meridiem: form.meridiem,
              }}
              onChange={(next: Time12Value) =>
                setForm((p) => ({
                  ...p,
                  hour12: next.hour12,
                  minute: next.minute,
                  meridiem: next.meridiem,
                }))
              }
              showPresets
            />

            {form.eventDate && (
              <div className="inline-flex items-center gap-2 rounded-xl bg-[#0E1F3D]/5 dark:bg-white/5 border border-[#DFD7C4]/80 dark:border-white/10 px-3 py-1.5 text-xs font-semibold text-foreground">
                <span>Scheduled:</span>
                <span className="text-[#0D9488] dark:text-[#5EEAD4]">
                  {formatPreviewDate(form.eventDate)} · {form.hour12}:{form.minute} {form.meridiem}
                </span>
              </div>
            )}
          </div>

          {/* Venue Name */}
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Venue <span className="text-destructive">*</span>
            </label>
            <input
              type="text"
              required
              value={form.venue}
              onChange={(e) => set("venue", e.target.value)}
              placeholder="Chennai Trade Centre, Nandambakkam"
              className={inputCls}
            />
          </div>

          {/* Google Maps Connected Location Search (Any Street, Corner, Shop or Pin Link) */}
          <div ref={mapBoxRef} className="space-y-2.5 relative">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-foreground">
                Google Maps Location Search
              </label>
              <a
                href={
                  form.venueMapUrl ||
                  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery.trim() || form.venue.trim() || "India")}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold text-[#0D9488] hover:underline"
              >
                Open Google Maps ↗
              </a>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={mapQuery}
                  onChange={(e) => {
                    setMapQuery(e.target.value);
                    setShowPlaceDropdown(true);
                  }}
                  onFocus={() => {
                    if (placeResults.length > 0) setShowPlaceDropdown(true);
                  }}
                  placeholder="Search any street, corner, shop or paste Maps link…"
                  className={inputCls + " pr-9"}
                />
                {searchingPlaces && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 rounded-full border-2 border-[#0D9488] border-t-transparent animate-spin" />
                )}
              </div>
              <button
                type="button"
                onClick={handleUseDirectGoogleMapsLink}
                className="shrink-0 rounded-2xl bg-[#0E1F3D] px-3.5 py-2.5 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A]"
              >
                Set Map
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleUseMyGps}
                disabled={locatingGps}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-[#EFE9DC] disabled:opacity-50"
              >
                <svg className="h-3.5 w-3.5 text-[#0D9488]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8.25a3.75 3.75 0 100 7.5 3.75 3.75 0 000-7.5zM12 2.25v2.25m0 15v2.25M2.25 12h2.25m15 0h2.25" />
                </svg>
                {locatingGps ? "Getting GPS Pin…" : "Pin My Current Spot"}
              </button>
              <span className="text-[10px] text-muted-foreground">
                Or drop a pin in Google Maps &amp; paste its link above
              </span>
            </div>

            {/* Live Search Suggestions Dropdown */}
            {showPlaceDropdown && placeResults.length > 0 && (
              <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0A1526] shadow-xl divide-y divide-border/60 overflow-hidden max-h-64 overflow-y-auto">
                {placeResults.map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => handleSelectPlace(place)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F7F4EE] dark:hover:bg-white/10 transition-colors flex items-start gap-2.5"
                  >
                    <svg className="h-4 w-4 mt-0.5 shrink-0 text-[#0D9488]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-foreground truncate">{place.name}</p>
                      <p className="text-[11px] text-muted-foreground line-clamp-2">{place.address}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Selected Google Maps Link + Live Interactive Google Maps Preview */}
            {form.venueMapUrl && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px]">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-emerald-800 dark:text-emerald-300">
                      Google Maps Connected ✓
                    </p>
                    <p className="truncate text-muted-foreground font-mono text-[10px]">
                      {form.venueMapUrl}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      set("venueMapUrl", "");
                      setMapQuery("");
                      setMapEmbedQuery("");
                    }}
                    className="shrink-0 rounded-lg bg-white/80 dark:bg-white/10 px-2 py-1 text-[10px] font-bold text-foreground"
                  >
                    Clear
                  </button>
                </div>

                {mapEmbedQuery && (
                  <div className="overflow-hidden rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-muted/20">
                    <iframe
                      title="Google Maps Location Preview"
                      src={`https://maps.google.com/maps?q=${encodeURIComponent(mapEmbedQuery)}&t=&z=16&ie=UTF8&iwloc=&output=embed`}
                      className="h-44 w-full border-0"
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Organiser's Own Registration Form Link (Google Form / Payment URL) */}
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Registration Form Link (Google Form / Payment URL)
            </label>
            <input
              type="url"
              value={form.registrationUrl}
              onChange={(e) => set("registrationUrl", e.target.value)}
              placeholder="e.g. https://forms.gle/your-event-form"
              className={inputCls}
            />
            <p className="mt-1 text-[10px] text-muted-foreground">
              Scanning the Invitation Poster QR will open this form directly. Upload the registered Excel before Event Day for instant OTP check-in.
            </p>
          </div>

          {/* Expected Count */}
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Expected Count
            </label>
            <input
              type="number"
              min={1}
              value={form.expectedCount ?? ""}
              onChange={(e) =>
                set("expectedCount", e.target.value ? parseInt(e.target.value, 10) : undefined)
              }
              placeholder="250"
              className={inputCls}
            />
          </div>
        </div>

        <div className="space-y-2.5">
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-extrabold text-[#F7F4EE] shadow-lg shadow-[#0A1628]/20 transition-all hover:bg-[#1B3B7A] disabled:opacity-50"
          >
            {submitting ? "Sending Request to Admin…" : "Send Request to Admin"}
          </button>

          <p className="text-center text-[11px] text-muted-foreground">
            Super Admin will review and accept your request before the event goes live.
          </p>
        </div>
      </form>
    </div>
  );
}
