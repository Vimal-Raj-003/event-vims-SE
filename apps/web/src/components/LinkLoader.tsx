"use client";

interface LinkLoaderProps {
  label?: string;
  size?: "sm" | "md" | "lg";
}

export function LinkLoader({ label, size = "md" }: LinkLoaderProps) {
  const dim = size === "sm" ? "h-5 w-5" : size === "lg" ? "h-8 w-8" : "h-6 w-6";

  return (
    <div
      role="status"
      aria-label={label ?? "Loading"}
      className="flex flex-col items-center justify-center gap-2 py-6 select-none"
    >
      <div
        className={`${dim} animate-spin rounded-full border-2 border-[#0E1F3D]/20 border-t-[#0E1F3D] dark:border-[#D4B483]/25 dark:border-t-[#D4B483]`}
      />
      {label && (
        <p className="text-[11px] font-semibold tracking-wider text-[#0E1F3D]/60 dark:text-[#D4B483]/80">
          {label}
        </p>
      )}
    </div>
  );
}
