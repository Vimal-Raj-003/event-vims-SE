"use client";

/**
 * Even, subtle editorial micro-dot backdrop — keeps pages softly textured
 * without uneven left/right color blotches.
 */
export function AmbientBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      <div
        className="absolute inset-0 opacity-[0.18] dark:opacity-[0.1]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(14, 31, 61, 0.16) 1px, transparent 1px)",
          backgroundSize: "30px 30px",
        }}
      />
    </div>
  );
}
