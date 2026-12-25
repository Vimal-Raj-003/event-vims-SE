"use client";

import { useId } from "react";

interface VimsLogoProps {
  /** Pixel size of the logo mark */
  size?: number;
  /**
   * "onDark" = transparent background, Warm Cream + Champagne Gold mosaic V (for dark headers/sidebars/footers).
   * "onLight" = transparent background, Midnight Navy + Champagne Gold mosaic V (for light surfaces).
   * "navy" = Midnight Navy rounded app-icon tile (for Install App icon).
   */
  variant?: "onDark" | "onLight" | "navy";
  className?: string;
}

/**
 * Original VIMS geometric mosaic-pill-and-dot "V" emblem, recolored to match
 * the Midnight Navy, Warm Cream & Champagne Gold palette.
 */
export function VimsLogo({
  size = 38,
  variant = "onDark",
  className = "",
}: VimsLogoProps) {
  const uid = useId().replace(/:/g, "");
  const leftGradId = `vims-orig-left-${uid}`;
  const rightBarGradId = `vims-orig-bar-${uid}`;
  const clipId = `vims-orig-clip-${uid}`;

  const useLightInk = variant === "onDark" || variant === "navy";

  const containerStyle =
    variant === "navy"
      ? "rounded-xl bg-gradient-to-br from-[#0E1F3D] via-[#13294F] to-[#081224] ring-1 ring-[#D4B483]/35 shadow-md shadow-[#0A1628]/25 p-1.5"
      : "";

  const accentDot = useLightInk ? "#D4B483" : "#C69B6D";
  const softDot = useLightInk ? "#F7F4EE" : "#1B3B7A";
  const deepDot = useLightInk ? "#5EEAD4" : "#0D9488";

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${containerStyle} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={leftGradId} x1="12" y1="14" x2="54" y2="86" gradientUnits="userSpaceOnUse">
            {useLightInk ? (
              <>
                <stop offset="0%" stopColor="#F5EBD8" />
                <stop offset="55%" stopColor="#D4B483" />
                <stop offset="100%" stopColor="#B88A56" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#1B3B7A" />
                <stop offset="60%" stopColor="#0E1F3D" />
                <stop offset="100%" stopColor="#0A1628" />
              </>
            )}
          </linearGradient>

          <linearGradient id={rightBarGradId} x1="74" y1="14" x2="52" y2="56" gradientUnits="userSpaceOnUse">
            {useLightInk ? (
              <>
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#D4B483" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#D4B483" />
                <stop offset="100%" stopColor="#9A6B3F" />
              </>
            )}
          </linearGradient>

          {/* Clean V-shaped outer silhouette clip matching the original logo */}
          <clipPath id={clipId}>
            <path d="M12 16 C12 12 16 10 21 12 L34 12 L50 47 L66 12 L79 12 C84 10 88 12 88 16 L58 84 C55 90 45 90 42 84 Z" />
          </clipPath>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          {/* Left arm mosaic pills & dot */}
          <rect x="12" y="13" width="23" height="11" rx="5.5" fill={`url(#${leftGradId})`} />
          <rect x="13" y="27" width="14" height="10" rx="5" fill={`url(#${leftGradId})`} />
          <circle cx="36" cy="39" r="8" fill={accentDot} />
          <rect x="18" y="40" width="10" height="9" rx="4.5" fill={`url(#${leftGradId})`} />
          <rect x="22" y="51" width="24" height="11" rx="5.5" fill={`url(#${leftGradId})`} />
          <rect x="31" y="65" width="18" height="18" rx="9" fill={`url(#${leftGradId})`} />

          {/* Right arm sleek diagonal pill */}
          <path
            d="M68.5 14.5 C71.5 12.5 75.5 14.2 74.5 18.2 L59.5 51.5 C57.8 55 53 54.5 51.5 51 C50.5 48.8 51.2 46.2 52.5 43.8 Z"
            fill={`url(#${rightBarGradId})`}
          />

          {/* Bottom-right diagonal pill */}
          <path
            d="M61 63.5 C63.5 61.5 67.2 63.2 66.2 66.8 L58 83 C56.2 86.2 51.5 85.8 50.2 82.4 C49.4 80.2 50.2 77.8 51.5 75.5 Z"
            fill={`url(#${leftGradId})`}
          />

          {/* Right outer edge 4 stacked circles */}
          <circle cx="82" cy="18" r="4.6" fill={softDot} />
          <circle cx="77" cy="29" r="4.6" fill={deepDot} />
          <circle cx="72" cy="40" r="4.6" fill={softDot} />
          <circle cx="67" cy="51" r="4.6" fill={accentDot} />
        </g>
      </svg>
    </span>
  );
}
