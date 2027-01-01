"use client";

import React from "react";

export interface Time12Value {
  hour12: string; // "01" .. "12"
  minute: string; // "00" .. "59"
  meridiem: "AM" | "PM";
}

export const HOURS_12: string[] = Array.from({ length: 12 }, (_, i) =>
  String(i + 1).padStart(2, "0"),
);

export const MINUTES_60: string[] = Array.from({ length: 60 }, (_, i) =>
  String(i).padStart(2, "0"),
);

export const QUICK_TIME_PRESETS: Array<{ label: string } & Time12Value> = [
  { label: "09:00 AM", hour12: "09", minute: "00", meridiem: "AM" },
  { label: "10:00 AM", hour12: "10", minute: "00", meridiem: "AM" },
  { label: "02:00 PM", hour12: "02", minute: "00", meridiem: "PM" },
  { label: "05:00 PM", hour12: "05", minute: "00", meridiem: "PM" },
  { label: "07:00 PM", hour12: "07", minute: "00", meridiem: "PM" },
];

export function formatTime12(v: Time12Value): string {
  return `${v.hour12}:${v.minute} ${v.meridiem}`;
}

export function to24HourString(v: Time12Value): string {
  let h = parseInt(v.hour12, 10) % 12;
  if (v.meridiem === "PM") h += 12;
  return `${String(h).padStart(2, "0")}:${v.minute}`;
}

export function parseTime12String(raw: string): Time12Value {
  const m = raw.match(/(\d{1,2})\s*:\s*(\d{2})\s*(AM|PM)/i);
  if (m && m[1] && m[2] && m[3]) {
    const hNum = Math.min(12, Math.max(1, parseInt(m[1], 10)));
    const minNum = Math.min(59, Math.max(0, parseInt(m[2], 10)));
    return {
      hour12: String(hNum).padStart(2, "0"),
      minute: String(minNum).padStart(2, "0"),
      meridiem: m[3].toUpperCase() === "PM" ? "PM" : "AM",
    };
  }
  return { hour12: "10", minute: "00", meridiem: "AM" };
}

interface TimePicker12hProps {
  value: Time12Value;
  onChange: (next: Time12Value) => void;
  showPresets?: boolean;
  compact?: boolean;
}

export function TimePicker12h({
  value,
  onChange,
  showPresets = false,
  compact = false,
}: TimePicker12hProps) {
  const selectCls = compact
    ? "w-full rounded-xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-2 py-2 text-xs font-extrabold text-foreground text-center tabular-nums focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none cursor-pointer"
    : "w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-2.5 py-2.5 text-sm font-extrabold text-foreground text-center tabular-nums focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none cursor-pointer";

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        {/* Hour: 01 - 12 (clean digits only, no "hr") */}
        <div className="flex-1 min-w-0">
          <select
            aria-label="Hour"
            value={value.hour12}
            onChange={(e) => onChange({ ...value, hour12: e.target.value })}
            className={selectCls}
          >
            {HOURS_12.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>

        <span className="text-base font-black text-foreground/60 select-none">:</span>

        {/* Minute: 00 - 59 */}
        <div className="flex-1 min-w-0">
          <select
            aria-label="Minute"
            value={value.minute}
            onChange={(e) => onChange({ ...value, minute: e.target.value })}
            className={selectCls}
          >
            {MINUTES_60.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {/* Dedicated AM / PM Toggle */}
        <div
          className={`grid grid-cols-2 shrink-0 border border-[#DFD7C4] dark:border-white/10 bg-[#EFE9DC] dark:bg-white/10 p-1 ${
            compact ? "rounded-xl w-[94px]" : "rounded-2xl w-[112px]"
          }`}
        >
          {(["AM", "PM"] as const).map((period) => (
            <button
              key={period}
              type="button"
              onClick={() => onChange({ ...value, meridiem: period })}
              className={`${compact ? "rounded-lg py-1.5 text-[11px]" : "rounded-xl py-2 text-xs"} font-extrabold transition-all ${
                value.meridiem === period
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-foreground/70 hover:text-foreground"
              }`}
            >
              {period}
            </button>
          ))}
        </div>
      </div>

      {showPresets && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
            Quick:
          </span>
          {QUICK_TIME_PRESETS.map((qt) => {
            const isActive =
              value.hour12 === qt.hour12 &&
              value.minute === qt.minute &&
              value.meridiem === qt.meridiem;
            return (
              <button
                key={qt.label}
                type="button"
                onClick={() =>
                  onChange({
                    hour12: qt.hour12,
                    minute: qt.minute,
                    meridiem: qt.meridiem,
                  })
                }
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  isActive
                    ? "bg-[#0D9488] text-white"
                    : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/80 hover:bg-[#E3DAC6]"
                }`}
              >
                {qt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
