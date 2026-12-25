"use client";

import { useId } from "react";

interface VimsLogoProps {
  /** Pixel size of the logo mark */
  size?: number;
  /**
   * "onDark" = transparent background, Warm Cream + Champagne Gold mark (for dark navbars/sidebars/footers).
   * "onLight" = transparent background, Midnight Navy + Champagne Gold mark (for light headers/surfaces).
   * "navy" = Midnight Navy rounded app-icon tile (for Install App icon preview).
   */
  variant?: "onDark" | "onLight" | "navy";
  className?: string;
}

/**
 * Official VIMS Events Brand Mark (Two connecting figures forming a V,
 * orbiting connection ring, and 4-point star sparkle) — transparent background
 * by default, colored to match Midnight Navy, Warm Cream & Champagne Gold.
 */
export function VimsLogo({
  size = 38,
  variant = "onDark",
  className = "",
}: VimsLogoProps) {
  const uid = useId().replace(/:/g, "");
  const leftGradId = `vims-left-${uid}`;
  const ringGradId = `vims-ring-${uid}`;

  const useLightInk = variant === "onDark" || variant === "navy";

  const containerStyle =
    variant === "navy"
      ? "rounded-xl bg-gradient-to-br from-[#0E1F3D] via-[#13294F] to-[#081224] ring-1 ring-[#D4B483]/35 shadow-md shadow-[#0A1628]/25 p-1"
      : "";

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
          <linearGradient id={leftGradId} x1="18" y1="24" x2="54" y2="80" gradientUnits="userSpaceOnUse">
            {useLightInk ? (
              <>
                <stop offset="0%" stopColor="#F5EBD8" />
                <stop offset="100%" stopColor="#C69B6D" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#1B3B7A" />
                <stop offset="100%" stopColor="#9A6B3F" />
              </>
            )}
          </linearGradient>
          <linearGradient id={ringGradId} x1="12" y1="68" x2="86" y2="34" gradientUnits="userSpaceOnUse">
            {useLightInk ? (
              <>
                <stop offset="0%" stopColor="#D4B483" />
                <stop offset="55%" stopColor="#F7F4EE" />
                <stop offset="100%" stopColor="#C69B6D" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#0E1F3D" />
                <stop offset="50%" stopColor="#C69B6D" />
                <stop offset="100%" stopColor="#1B3B7A" />
              </>
            )}
          </linearGradient>
        </defs>

        {/* Left head */}
        <circle
          cx="32"
          cy="25"
          r="7.2"
          fill={useLightInk ? "#E6DEC8" : "#1B3B7A"}
        />

        {/* Right head */}
        <circle
          cx="63.5"
          cy="25"
          r="7.2"
          fill={useLightInk ? "#FFFFFF" : "#0A1628"}
        />

        {/* Left figure sweeping into V apex */}
        <path
          d="M21 38.5 C26 33.5 36.5 34 41.5 41.5 L53.5 64.5 L45.5 76.5 C43.5 79.5 40.5 78.5 38.5 74.5 L24 46.5 C22.5 43.5 19 40.5 21 38.5 Z"
          fill={`url(#${leftGradId})`}
        />

        {/* Right figure sweeping into V apex */}
        <path
          d="M75 36.5 C69.5 33.5 59.5 34.5 55 42.5 L42.5 68.5 C40.5 72.5 43.2 80 49.2 80 C53.8 80 56.5 76.5 58.5 72.5 L73 43.5 C74.5 40.5 76.8 37.5 75 36.5 Z"
          fill={useLightInk ? "#F7F4EE" : "#0A1628"}
        />

        {/* Orbiting connection swoosh ring */}
        <path
          d="M71.5 34.5 C86.5 31.5 91 41.5 76 53.5 C60 66 25 74.5 15.5 66.5 C10 61.8 15.5 54.8 25.5 51.2"
          stroke={`url(#${ringGradId})`}
          strokeWidth="4.6"
          strokeLinecap="round"
        />

        {/* 4-point Champagne Gold sparkle star */}
        <path
          d="M81 11 L82.9 16.6 L88.5 18.5 L82.9 20.4 L81 26 L79.1 20.4 L73.5 18.5 L79.1 16.6 Z"
          fill="#D4B483"
          className="origin-center animate-pulse"
        />
      </svg>
    </span>
  );
}
