"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";
import { TimePicker12h, to24HourString, type Time12Value } from "@/components/TimePicker12h";
import { EventQrShareSheet, type ApprovedQrEvent } from "@/components/EventQrShareSheet";

interface OrganiserOption {
  id: string;
  name: string;
  organisation: string;
  status: string;
}

const inputCls =
  "block w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none transition-colors";

function defaultDateIso(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function AdminCreateEventForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedOrgId = searchParams.get("organiserId") ?? "";

  const [organisers, setOrganisers] = useState<OrganiserOption[]>([]);
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [organiserId, setOrganiserId] = useState(preselectedOrgId);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [venue, setVenue] = useState("");
  const [venueMapUrl, setVenueMapUrl] = useState("");
  const [registrationUrl, setRegistrationUrl] = useState("");
  const [eventDate, setEventDate] = useState(defaultDateIso);
  const [startTime, setStartTime] = useState<Time12Value>({
    hour12: "10",
    minute: "00",
    meridiem: "AM",
  });
  const [endTime, setEndTime] = useState<Time12Value>({
    hour12: "06",
    minute: "00",
    meridiem: "PM",
  });
  const [expectedCount, setExpectedCount] = useState("");
  const [brandPrimary, setBrandPrimary] = useState("#0E1F3D");
  const [brandSecondary, setBrandSecondary] = useState("#D4B483");
  const [publishImmediately, setPublishImmediately] = useState(true);

  const [createdQr, setCreatedQr] = useState<ApprovedQrEvent | null>(null);
  const [createdEventId, setCreatedEventId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await apiClient.get<{ data: OrganiserOption[] }>(
          "/admin/organisers?page=1&pageSize=100",
        );
        if (!active) return;
        const list = data.data ?? [];
        setOrganisers(list);
        if (preselectedOrgId && list.some((o) => o.id === preselectedOrgId)) {
          setOrganiserId(preselectedOrgId);
        } else if (list.length > 0) {
          const firstActive = list.find((o) => o.status === "ACTIVE") ?? list[0];
          if (firstActive) {
            setOrganiserId((prev) => prev || firstActive.id);
          }
        }
      } catch {
        showToast("Could not load organisers");
      } finally {
        if (active) setLoadingOrgs(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [preselectedOrgId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!organiserId) {
      showToast("Please select an organiser");
      return;
    }
    if (!name.trim() || !description.trim() || !venue.trim() || !eventDate) {
      showToast("Please fill all required fields");
      return;
    }

    const start24 = to24HourString(startTime);
    const end24 = to24HourString(endTime);
    const startDt = new Date(`${eventDate}T${start24}:00`);
    let endDt = new Date(`${eventDate}T${end24}:00`);
    if (endDt <= startDt) {
      endDt = new Date(startDt.getTime() + 4 * 60 * 60 * 1000);
    }

    setSubmitting(true);
    try {
      const payload = {
        organiserId,
        name: name.trim(),
        description: description.trim(),
        venue: venue.trim(),
        venueMapUrl: venueMapUrl.trim() || undefined,
        registrationUrl: registrationUrl.trim() || undefined,
        startAt: startDt.toISOString(),
        endAt: endDt.toISOString(),
        expectedCount: expectedCount ? Number(expectedCount) : undefined,
        brandPrimary,
        brandSecondary,
        publishImmediately,
      };

      const { data } = await apiClient.post<ApprovedQrEvent>("/admin/events", payload);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setCreatedEventId(data.id);

      if (publishImmediately) {
        showToast(`"${data.name}" published & QR ready!`);
        setCreatedQr(data);
      } else {
        showToast(`"${data.name}" saved as Draft`);
        router.push(`/admin/events/${data.id}`);
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      showToast(
        Array.isArray(msg)
          ? (msg[0] ?? "Could not create event")
          : (msg ?? "Could not create event"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingOrgs) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader label="Loading Organisers…" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-8">
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
          Super Admin Direct Create
        </span>
        <h1 className="mt-2 text-xl font-extrabold tracking-tight">Create New Event</h1>
        <p className="mt-0.5 text-xs text-slate-300">
          Assign an organiser and publish immediately with an active Check-In &amp; Invite QR.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-2xl ios-glass p-4 space-y-3.5">
          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
              Organiser *
            </label>
            {organisers.length === 0 ? (
              <p className="text-xs text-rose-600 font-semibold">
                No organisers registered yet. An organiser must exist first.
              </p>
            ) : (
              <select
                value={organiserId}
                onChange={(e) => setOrganiserId(e.target.value)}
                required
                className={inputCls}
              >
                {organisers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.organisation} — {o.name} {o.status === "SUSPENDED" ? "(Suspended)" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
              Event Name *
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., VIMS Founder & Tech Summit 2026"
              className={inputCls}
            />
          </div>

          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
              Description * ({description.length}/500)
            </label>
            <textarea
              required
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of the event agenda and audience…"
              className={`${inputCls} resize-none`}
            />
          </div>

          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
              Venue *
            </label>
            <input
              type="text"
              required
              maxLength={300}
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="e.g., Sheraton Grand, Bengaluru"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
                Event Date *
              </label>
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
                Expected Count
              </label>
              <input
                type="number"
                min={1}
                placeholder="e.g. 250"
                value={expectedCount}
                onChange={(e) => setExpectedCount(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
                Start Time
              </label>
              <TimePicker12h value={startTime} onChange={setStartTime} compact showPresets />
            </div>

            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1.5">
                End Time
              </label>
              <TimePicker12h value={endTime} onChange={setEndTime} compact />
            </div>
          </div>
        </div>

        {/* Optional Branding & Links */}
        <div className="rounded-2xl ios-glass p-4 space-y-3">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
            Branding &amp; Optional Links
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                Primary Color
              </label>
              <div className="flex items-center gap-2 rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-2.5 py-1.5">
                <input
                  type="color"
                  value={brandPrimary}
                  onChange={(e) => setBrandPrimary(e.target.value)}
                  className="h-7 w-7 rounded-lg border-0 bg-transparent cursor-pointer"
                />
                <span className="text-xs font-mono font-bold text-foreground">{brandPrimary}</span>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                Accent Color
              </label>
              <div className="flex items-center gap-2 rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-2.5 py-1.5">
                <input
                  type="color"
                  value={brandSecondary}
                  onChange={(e) => setBrandSecondary(e.target.value)}
                  className="h-7 w-7 rounded-lg border-0 bg-transparent cursor-pointer"
                />
                <span className="text-xs font-mono font-bold text-foreground">{brandSecondary}</span>
              </div>
            </div>
          </div>

          <input
            type="url"
            value={venueMapUrl}
            onChange={(e) => setVenueMapUrl(e.target.value)}
            placeholder="Google Maps URL (optional)"
            className={inputCls}
          />
          <input
            type="url"
            value={registrationUrl}
            onChange={(e) => setRegistrationUrl(e.target.value)}
            placeholder="External Registration URL (optional)"
            className={inputCls}
          />
        </div>

        {/* Publish Toggle */}
        <button
          type="button"
          onClick={() => setPublishImmediately((v) => !v)}
          className="w-full rounded-2xl ios-glass p-4 flex items-center justify-between gap-3 text-left"
        >
          <div>
            <p className="text-xs font-extrabold text-foreground">
              Publish immediately &amp; generate QR
            </p>
            <p className="text-[11px] text-muted-foreground">
              Skip pending queue and activate check-in right away
            </p>
          </div>
          <div
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
              publishImmediately ? "bg-[#0D9488]" : "bg-slate-300 dark:bg-white/20"
            }`}
          >
            <span
              className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                publishImmediately ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </div>
        </button>

        <button
          type="submit"
          disabled={submitting || organisers.length === 0}
          className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg shadow-[#0D9488]/25 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-50"
        >
          {submitting
            ? "Creating Event…"
            : publishImmediately
              ? "Create, Publish & Open QR"
              : "Save as Draft Event"}
        </button>
      </form>

      <EventQrShareSheet
        event={createdQr}
        headline="Created & Published · QR Ready"
        onClose={() => {
          setCreatedQr(null);
          if (createdEventId) {
            router.push(`/admin/events/${createdEventId}`);
          } else {
            router.push("/admin/events");
          }
        }}
      />
    </div>
  );
}

export default function AdminCreateEventPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[45vh] items-center justify-center">
          <LinkLoader />
        </div>
      }
    >
      <AdminCreateEventForm />
    </Suspense>
  );
}
