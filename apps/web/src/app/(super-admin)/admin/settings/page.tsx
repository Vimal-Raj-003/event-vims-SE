"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  retentionMonths: number;
  allowOrganiserSelfSignup: boolean;
  cardToCardQrEnabled: boolean;
  crossEventNetworkingEnabled: boolean;
  multiLanguageEnabled: boolean;
  updatedAt?: string;
}

const DEFAULT_SETTINGS: PlatformSettings = {
  platformName: "VIMS Event Networking",
  supportEmail: "admin@vims-enterprise.com",
  retentionMonths: 12,
  allowOrganiserSelfSignup: true,
  cardToCardQrEnabled: false,
  crossEventNetworkingEnabled: false,
  multiLanguageEnabled: false,
};

const EXPORTS = [
  {
    key: "organisers",
    label: "Export All Organisers",
    desc: "Name, organisation, email, mobile, status, events",
    endpoint: "/admin/export/organisers",
    prefix: "vims_organisers",
  },
  {
    key: "events",
    label: "Export All Events",
    desc: "Event name, status, venue, dates, attendees, QR link",
    endpoint: "/admin/export/events",
    prefix: "vims_events",
  },
  {
    key: "attendees",
    label: "Export All Attendees",
    desc: "Full contact details, company, industry, consent",
    endpoint: "/admin/export/attendees",
    prefix: "vims_attendees_all",
  },
];

const FLAG_ITEMS: Array<{
  key: keyof Pick<
    PlatformSettings,
    | "allowOrganiserSelfSignup"
    | "cardToCardQrEnabled"
    | "crossEventNetworkingEnabled"
    | "multiLanguageEnabled"
  >;
  label: string;
  desc: string;
}> = [
  {
    key: "allowOrganiserSelfSignup",
    label: "Allow organiser self-signup",
    desc: "Let new organisers register accounts without manual invite",
  },
  {
    key: "cardToCardQrEnabled",
    label: "Card-to-card QR connections",
    desc: "Enable instant peer QR handshake scanning",
  },
  {
    key: "crossEventNetworkingEnabled",
    label: "Cross-event networks (opt-in)",
    desc: "Allow opted-in attendees to reconnect across events",
  },
  {
    key: "multiLanguageEnabled",
    label: "Multi-language support",
    desc: "Expose regional language switcher on attendee portal",
  },
];

const inputCls =
  "w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none";

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get<PlatformSettings>("/admin/settings");
      if (data) setSettings(data);
    } catch {
      showToast("Could not load saved settings — showing defaults");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const { data } = await apiClient.patch<PlatformSettings>("/admin/settings", {
        platformName: settings.platformName.trim(),
        supportEmail: settings.supportEmail.trim(),
        retentionMonths: Math.min(60, Math.max(1, Number(settings.retentionMonths) || 12)),
        allowOrganiserSelfSignup: settings.allowOrganiserSelfSignup,
        cardToCardQrEnabled: settings.cardToCardQrEnabled,
        crossEventNetworkingEnabled: settings.crossEventNetworkingEnabled,
        multiLanguageEnabled: settings.multiLanguageEnabled,
      });
      setSettings(data);
      showToast("Platform settings saved!");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      showToast(
        Array.isArray(msg)
          ? (msg[0] ?? "Could not save settings")
          : (msg ?? "Could not save settings"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAuthenticatedExport(key: string, endpoint: string, prefix: string) {
    if (exportingKey) return;
    setExportingKey(key);
    try {
      const res = await apiClient.get(endpoint, { responseType: "blob" });
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${prefix}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Excel export downloaded!");
    } catch {
      showToast("Export failed");
    } finally {
      setExportingKey(null);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader label="Loading Settings…" />
      </div>
    );
  }

  return (
    <div className="space-y-4 lg:space-y-6 pb-8">
      <div>
        <h1 className="text-xl font-extrabold text-foreground tracking-tight">Platform Settings</h1>
        <p className="text-xs text-muted-foreground">
          Global configuration, feature flags &amp; authenticated exports
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      <div className="lg:col-span-7 space-y-4">
      {/* Platform Identity */}
      <div className="rounded-2xl ios-glass p-4 space-y-3.5">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
          Platform Identity
        </h2>
        <div>
          <label className="block text-xs font-bold text-foreground mb-1">Platform Name</label>
          <input
            value={settings.platformName}
            onChange={(e) => setSettings((s) => ({ ...s, platformName: e.target.value }))}
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-foreground mb-1">Support Email</label>
          <input
            type="email"
            value={settings.supportEmail}
            onChange={(e) => setSettings((s) => ({ ...s, supportEmail: e.target.value }))}
            className={inputCls}
          />
        </div>
      </div>

      {/* Data Retention */}
      <div className="rounded-2xl ios-glass p-4 space-y-3">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
          DPDP Data Retention
        </h2>
        <p className="text-xs text-muted-foreground">
          Attendee records are purged automatically after this retention window.
        </p>
        <div className="flex items-center gap-3">
          <input
            type="number"
            min={1}
            max={60}
            value={settings.retentionMonths}
            onChange={(e) =>
              setSettings((s) => ({ ...s, retentionMonths: Number(e.target.value) || 1 }))
            }
            className="w-24 rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2 text-sm font-extrabold text-foreground text-center tabular-nums"
          />
          <span className="text-xs font-bold text-muted-foreground">months (1 – 60)</span>
        </div>
      </div>

      {/* Feature Flags */}
      <div className="rounded-2xl ios-glass p-4 space-y-3.5">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
          Feature Flags
        </h2>
        <div className="space-y-3">
          {FLAG_ITEMS.map((flag) => {
            const on = settings[flag.key];
            return (
              <button
                key={flag.key}
                type="button"
                onClick={() => setSettings((s) => ({ ...s, [flag.key]: !s[flag.key] }))}
                className="w-full flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-foreground">{flag.label}</p>
                  <p className="text-[11px] text-muted-foreground">{flag.desc}</p>
                </div>
                <div
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    on ? "bg-[#0D9488]" : "bg-slate-300 dark:bg-white/20"
                  }`}
                >
                  <span
                    className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      on ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={handleSave}
        disabled={saving}
        className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg shadow-[#0D9488]/25 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-50"
      >
        {saving ? "Saving Settings…" : "Save Platform Settings"}
      </button>
      </div>

      <div className="lg:col-span-5 space-y-4">
      {/* Authenticated Data Exports */}
      <div className="rounded-2xl ios-glass p-4 space-y-3">
        <div>
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
            Master Excel Exports
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Downloads use your signed-in Super Admin session token.
          </p>
        </div>
        <div className="space-y-2">
          {EXPORTS.map((ex) => (
            <button
              key={ex.key}
              type="button"
              disabled={!!exportingKey}
              onClick={() => handleAuthenticatedExport(ex.key, ex.endpoint, ex.prefix)}
              className="w-full flex items-center justify-between gap-3 rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-3 text-left hover:border-[#0D9488]/40 transition-colors disabled:opacity-50"
            >
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-foreground">{ex.label}</p>
                <p className="text-[11px] text-muted-foreground truncate">{ex.desc}</p>
              </div>
              <span className="shrink-0 rounded-xl bg-[#0E1F3D] px-2.5 py-1.5 text-[10px] font-extrabold text-[#F7F4EE]">
                {exportingKey === ex.key ? "…" : ".xlsx"}
              </span>
            </button>
          ))}
        </div>
      </div>
      </div>
      </div>
    </div>
  );
}
