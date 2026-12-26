"use client";

import type { ReactNode } from "react";

export type StatusTone = "success" | "warning" | "error" | "info" | "neutral" | "gold";

const TONE_STYLES: Record<StatusTone, string> = {
  success:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  warning:
    "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25",
  error:
    "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25",
  info:
    "bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25",
  gold:
    "bg-[#EFE9DC] dark:bg-[#D4B483]/15 text-[#9A6B3F] dark:text-[#D4B483] border-[#DFD7C4] dark:border-[#D4B483]/25",
  neutral:
    "bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/15",
};

const TONE_DOTS: Record<StatusTone, string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  error: "bg-rose-500",
  info: "bg-sky-500",
  gold: "bg-[#9A6B3F] dark:bg-[#D4B483]",
  neutral: "bg-slate-400",
};

/**
 * Accessible status badge that pairs color with a dot/text label (never color alone).
 */
export function StatusBadge({
  label,
  tone = "neutral",
  dot = false,
  className = "",
}: {
  label: string;
  tone?: StatusTone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight ${TONE_STYLES[tone]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOTS[tone]}`} aria-hidden="true" />}
      {label}
    </span>
  );
}

/**
 * Consistent executive page heading block with optional eyebrow, subtitle, and right-aligned actions.
 */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className = "",
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${className}`}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-0.5 text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0A1628] dark:text-[#F5F0E6] leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-[#0E1F3D]/65 dark:text-slate-400 max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

/**
 * Clean enterprise card container (16px radius, crisp 1px border, light white / dark elevated navy).
 */
export function SectionCard({
  title,
  eyebrow,
  description,
  action,
  children,
  className = "",
}: {
  title?: string;
  eyebrow?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-[#DFD7C4] dark:border-[#D4B483]/18 bg-white dark:bg-[#14223A] p-5 sm:p-6 shadow-sm ${className}`}
    >
      {(title || eyebrow || action) && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {eyebrow && (
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                {eyebrow}
              </p>
            )}
            {title && (
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#0A1628] dark:text-[#F5F0E6]">
                {title}
              </h2>
            )}
            {description && (
              <p className="mt-0.5 text-xs sm:text-[13px] text-[#0E1F3D]/60 dark:text-slate-400">
                {description}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Consistent empty state for tables, lists, and search results.
 */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#0B1526] px-6 py-10 text-center">
      <p className="text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6]">{title}</p>
      <p className="mt-1 text-xs text-[#0E1F3D]/60 dark:text-slate-400 max-w-md mx-auto">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/**
 * Accessible loading skeleton block respecting reduced motion.
 */
export function SkeletonBlock({ className = "h-24 w-full" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-2xl bg-[#EFE9DC] dark:bg-white/10 ${className}`}
    />
  );
}
