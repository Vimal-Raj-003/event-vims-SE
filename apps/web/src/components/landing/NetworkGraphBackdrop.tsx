/**
 * Animated connecting-network backdrop styled in the VIMS Events palette
 * (Midnight Navy, Royal Navy & Champagne Gold) with gently pulsing nodes
 * and live connection rings.
 */
export function NetworkGraphBackdrop({
  idPrefix,
  accentTone = "gold",
}: {
  idPrefix: string;
  accentTone?: "gold" | "navy" | "emerald" | "indigo";
}) {
  const linkId = `${idPrefix}-link`;
  const nodeId = `${idPrefix}-node`;
  const orbColor =
    accentTone === "navy" || accentTone === "indigo"
      ? "bg-[#1B3B7A]/15"
      : "bg-[#C69B6D]/20";

  return (
    <>
      {/* Soft Champagne Gold / Navy ambient orb */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-28 -right-20 h-[400px] w-[400px] rounded-full ${orbColor} blur-[120px]`}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-20 h-[340px] w-[340px] rounded-full bg-[#1B3B7A]/12 blur-[110px]"
      />

      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.65]"
        viewBox="0 0 1200 600"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <defs>
          <linearGradient id={linkId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#1B3B7A" stopOpacity="0.06" />
            <stop offset="50%" stopColor="#C69B6D" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#0E1F3D" stopOpacity="0.08" />
          </linearGradient>
          <radialGradient id={nodeId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#C69B6D" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0E1F3D" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Connection network lines */}
        <g stroke={`url(#${linkId})`} strokeWidth="1.2">
          <line x1="120" y1="120" x2="380" y2="220" />
          <line x1="380" y1="220" x2="640" y2="100" />
          <line x1="640" y1="100" x2="900" y2="260" />
          <line x1="900" y1="260" x2="1080" y2="140" />
          <line x1="220" y1="420" x2="480" y2="500" />
          <line x1="480" y1="500" x2="760" y2="380" />
          <line x1="760" y1="380" x2="1020" y2="460" />
          <line x1="380" y1="220" x2="480" y2="500" />
          <line x1="640" y1="100" x2="760" y2="380" />
          <line x1="900" y1="260" x2="1020" y2="460" />
        </g>

        {/* Pulsing nodes in Midnight Navy, Royal Navy & Champagne Gold */}
        {[
          { x: 120, y: 120, r: 6, c: "#C69B6D" },
          { x: 380, y: 220, r: 8, c: "#1B3B7A" },
          { x: 640, y: 100, r: 6.5, c: "#0E1F3D" },
          { x: 900, y: 260, r: 8, c: "#C69B6D" },
          { x: 1080, y: 140, r: 6, c: "#1B3B7A" },
          { x: 220, y: 420, r: 6, c: "#9A6B3F" },
          { x: 480, y: 500, r: 7, c: "#0E1F3D" },
          { x: 760, y: 380, r: 8, c: "#1B3B7A" },
          { x: 1020, y: 460, r: 6, c: "#C69B6D" },
        ].map((n, i) => (
          <g key={i}>
            <circle cx={n.x} cy={n.y} r={n.r * 4.2} fill={`url(#${nodeId})`} />
            <circle cx={n.x} cy={n.y} r={n.r} fill={n.c}>
              <animate
                attributeName="opacity"
                values="0.45;1;0.45"
                dur={`${2.2 + (i % 3) * 0.45}s`}
                repeatCount="indefinite"
                begin={`${i * 0.2}s`}
              />
            </circle>
          </g>
        ))}

        {/* Expanding hub connection rings */}
        <circle cx="640" cy="100" r="10" fill="none" stroke="#C69B6D" strokeWidth="1.5" opacity="0.55">
          <animate attributeName="r" values="10;32" dur="2.6s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.55;0" dur="2.6s" repeatCount="indefinite" />
        </circle>
        <circle cx="380" cy="220" r="9" fill="none" stroke="#1B3B7A" strokeWidth="1.4" opacity="0.45">
          <animate attributeName="r" values="9;28" dur="3.1s" repeatCount="indefinite" begin="0.8s" />
          <animate attributeName="opacity" values="0.45;0" dur="3.1s" repeatCount="indefinite" begin="0.8s" />
        </circle>
      </svg>
    </>
  );
}
