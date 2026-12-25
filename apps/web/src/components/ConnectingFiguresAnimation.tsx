"use client";

interface ConnectingFiguresAnimationProps {
  /**
   * "auto" adapts to light/dark theme (Midnight Navy + Bronze in light mode, Cream + Champagne Gold in dark mode).
   * "onDark" forces Warm Cream + Champagne Gold for dark Navy hero banners.
   */
  variant?: "auto" | "onDark";
  width?: number;
  className?: string;
}

export function ConnectingFiguresAnimation({
  variant = "auto",
  width = 148,
  className = "",
}: ConnectingFiguresAnimationProps) {
  const height = Math.round((width * 130) / 220);

  const leftFillClass =
    variant === "onDark"
      ? "fill-[#F7F4EE]"
      : "fill-[#0E1F3D] dark:fill-[#F7F4EE]";

  const rightFillClass =
    variant === "onDark"
      ? "fill-[#D4B483]"
      : "fill-[#9A6B3F] dark:fill-[#D4B483]";

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width, height }}
    >
      <style>{`
        @keyframes vimsPullLeft {
          0%   { transform: translate(-18px, 3px) rotate(-6deg); }
          45%  { transform: translate(3px, -2px) rotate(3deg); }
          72%  { transform: translate(-13px, 2px) rotate(-5deg); }
          100% { transform: translate(-18px, 3px) rotate(-6deg); }
        }
        @keyframes vimsPullRight {
          0%   { transform: translate(18px, -3px) rotate(6deg); }
          45%  { transform: translate(-3px, 2px) rotate(-3deg); }
          72%  { transform: translate(13px, -2px) rotate(5deg); }
          100% { transform: translate(18px, -3px) rotate(6deg); }
        }
        @keyframes vimsBridgeGlow {
          0%, 100% { transform: scale(0.55); opacity: 0.2; }
          45%      { transform: scale(1.45); opacity: 0.9; }
          72%      { transform: scale(0.85); opacity: 0.4; }
        }
        .vims-pull-left {
          transform-box: fill-box;
          transform-origin: center;
          animation: vimsPullLeft 1.15s cubic-bezier(0.37, 0, 0.25, 1) infinite;
        }
        .vims-pull-right {
          transform-box: fill-box;
          transform-origin: center;
          animation: vimsPullRight 1.15s cubic-bezier(0.37, 0, 0.25, 1) infinite;
        }
        .vims-bridge-glow {
          transform-box: fill-box;
          transform-origin: center;
          animation: vimsBridgeGlow 1.15s cubic-bezier(0.37, 0, 0.25, 1) infinite;
        }
      `}</style>

      <svg
        width={width}
        height={height}
        viewBox="0 0 220 130"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="vimsConnectGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#D4B483" stopOpacity="0.9" />
            <stop offset="55%" stopColor="#D4B483" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#D4B483" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Soft Champagne Gold glow blooming right where the hands pull together */}
        <circle
          cx="106"
          cy="53"
          r="20"
          fill="url(#vimsConnectGlow)"
          className="vims-bridge-glow"
        />

        {/* Left figure — pulling in & tugging dynamically */}
        <g className={`vims-pull-left ${leftFillClass}`}>
          <ellipse cx="67" cy="48" rx="9.2" ry="7.6" transform="rotate(-14 67 48)" />
          <path d="M56 56 C66 56 84 55 107 51 C109 50.8 109.5 54.8 107 55.6 C88 61 70 63 63 68 C58 71.5 60 75 68 76 C79 77.5 83 84 74 96 C67 104 59 109 56 106 C54 104 61 96 63 89 C65 83 61 81 54 83 C43 86 35 98 25 113 C22 117 17 115 18 108 C21 90 31 68 48 59 C51 57.5 53.5 56 56 56 Z" />
        </g>

        {/* Right figure — mirroring the pull from the right side */}
        <g className={`vims-pull-right ${rightFillClass}`}>
          <ellipse cx="147" cy="30" rx="9.2" ry="7.6" transform="rotate(14 147 30)" />
          <path d="M105 51.5 C121 47.5 135 42 146 39 C158 36 171 42 179 56 C185 67 185 78 179 81 C175 83 173 77 174 71 C175 64 171 57 166 57 C160 57 161 65 156 73 C145 90 123 105 104 114 C98 117 95 113 100 107 C114 93 128 80 137 70 C140 67 137 64 132 67 C122 73 112 80 104 83 C98 85 96 81 101 76 C113 66 128 59 139 54 C146 51 146 47 139 48 C127 50 116 54 105 56 C102.5 56.5 102.5 52 105 51.5 Z" />
        </g>

        {/* Crisp tiny spark dot right at the joined hands */}
        <circle
          cx="106"
          cy="53"
          r="2.6"
          fill="#F7F4EE"
          stroke="#D4B483"
          strokeWidth="1.2"
          className="vims-bridge-glow"
        />
      </svg>
    </div>
  );
}
