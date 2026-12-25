"use client";

import { useScrollReveal } from "@/hooks/use-scroll-reveal";

type Track = "organiser" | "attendee";

interface Step {
  title: string;
  body: string;
}

interface TrackColumn {
  track: Track;
  label: string;
  steps: readonly [Step, Step, Step];
}

const COLUMNS: ReadonlyArray<TrackColumn> = [
  {
    track: "organiser",
    label: "For Organisers",
    steps: [
      {
        title: "Set up in 5 minutes",
        body: "A guided wizard handles branding, registration fields, and networking rules in one pass.",
      },
      {
        title: "Share one event QR",
        body: "Attendees join with one QR scan on mobile web or right inside the VIMS Events app.",
      },
      {
        title: "Track ROI in real time",
        body: "Live engagement analytics, top connectors, drop-off, and structured Excel exports.",
      },
    ],
  },
  {
    track: "attendee",
    label: "For Attendees",
    steps: [
      {
        title: "Scan the event QR or card",
        body: "Open in any mobile browser and auto-fill your profile by scanning a visiting card.",
      },
      {
        title: "One-scan QR exchange",
        body: "Connect with anyone in two seconds; contact details stay protected until mutual consent.",
      },
      {
        title: "Walk out with a clean address book",
        body: "Every connection saved with notes — ready to save to your phone contacts or download for Excel.",
      },
    ],
  },
];

const ORGANISER_BADGE_CLASS = "bg-[#0E1F3D] text-[#E6DEC8] border-[#0E1F3D]";
const ATTENDEE_BADGE_CLASS = "bg-[#EFE9DC] text-[#9A6B3F] border-[#C8B99B]";

const ORGANISER_LABEL_CLASS = "bg-[#0E1F3D]/8 text-[#0E1F3D] border-[#0E1F3D]/20";
const ATTENDEE_LABEL_CLASS = "bg-[#9A6B3F]/10 text-[#9A6B3F] border-[#9A6B3F]/25";

export function HowItWorks() {
  const { ref, revealed } = useScrollReveal<HTMLDivElement>();

  return (
    <section
      id="how-it-works"
      className="relative py-16 lg:py-24 scroll-mt-20 overflow-hidden"
      style={{
        background:
          "linear-gradient(180deg, #DCE2EC 0%, #EAE8E2 46%, #F7F4EE 100%)",
      }}
    >
      <div
        ref={ref}
        className={`relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 transition-all duration-700 ease-out motion-reduce:transition-none ${
          revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
        }`}
      >
        <div className="max-w-2xl mb-14">
          <span className="inline-block rounded-full bg-[#EFE9DC] border border-[#DFD7C4] px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] mb-3">
            How it works
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0A1628] tracking-tight leading-[1.1] text-balance mb-3">
            From setup to follow-up in{" "}
            <span className="font-serif font-semibold italic text-[#1B3B7A]">three steps</span>
          </h2>
          <p className="text-base sm:text-lg text-[#0E1F3D]/70 leading-relaxed">
            Whether you host the room or work it, the path is short and every introduction is measurable.
          </p>
        </div>

        {/* Journey infographic */}
        <div aria-hidden="true" className="relative hidden lg:block mb-14 select-none">
          <div className="relative z-10 flex items-end justify-between mb-3 px-4">
            <div className="flex flex-col items-start gap-1">
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#0E1F3D]">Organiser</span>
              <span className="text-xs text-[#0E1F3D]/60">Sets up &amp; tracks ROI</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#9A6B3F]">Attendee</span>
              <span className="text-xs text-[#0E1F3D]/60">Joins &amp; connects</span>
            </div>
          </div>

          <div className="relative h-24">
            <svg
              viewBox="0 0 1000 100"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full overflow-visible"
              fill="none"
            >
              <defs>
                <linearGradient id="orgPath" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#0E1F3D" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#1B3B7A" />
                </linearGradient>
                <linearGradient id="attPath" x1="1" y1="0" x2="0" y2="0">
                  <stop offset="0%" stopColor="#9A6B3F" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#9A6B3F" />
                </linearGradient>
                <radialGradient id="hubAura" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#1B3B7A" stopOpacity="0.18" />
                  <stop offset="50%" stopColor="#9A6B3F" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#9A6B3F" stopOpacity="0" />
                </radialGradient>
              </defs>

              <path
                d="M 80 50 C 220 50, 340 50, 470 50"
                stroke="#1B3B7A"
                strokeWidth="2.5"
                strokeDasharray="0 11"
                strokeLinecap="round"
                opacity="0.55"
              />
              <path
                d="M 920 50 C 780 50, 660 50, 530 50"
                stroke="#9A6B3F"
                strokeWidth="2.5"
                strokeDasharray="0 11"
                strokeLinecap="round"
                opacity="0.6"
              />
              <path d="M 80 50 C 130 50, 170 50, 200 50" stroke="url(#orgPath)" strokeWidth="2" strokeLinecap="round" opacity="0.4" />
              <path d="M 920 50 C 870 50, 830 50, 800 50" stroke="url(#attPath)" strokeWidth="2" strokeLinecap="round" opacity="0.4" />

              <circle cx="500" cy="50" r="55" fill="url(#hubAura)" />

              <g transform="translate(500 50)">
                <circle r="30" fill="none" stroke="#C8B99B" strokeWidth="1" strokeDasharray="3 4" opacity="0.8">
                  <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="22s" repeatCount="indefinite" />
                </circle>
              </g>

              <circle cx="500" cy="50" r="22" fill="none" stroke="#1B3B7A" strokeWidth="1.5" opacity="0.5">
                <animate attributeName="r" values="22;42" dur="2.6s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.5;0" dur="2.6s" repeatCount="indefinite" />
              </circle>

              <circle cx="500" cy="50" r="22" fill="#FFFFFF" stroke="#E6DEC8" strokeWidth="1.5" />

              <g transform="translate(500 50)" fill="none" strokeWidth="2" strokeLinecap="round">
                <circle cx="-3.5" cy="0" r="5.5" stroke="#0E1F3D" />
                <circle cx="3.5" cy="0" r="5.5" stroke="#9A6B3F" />
                <circle cx="0" cy="0" r="1.4" fill="#0A1628" stroke="none" />
              </g>

              <g transform="translate(50 50)">
                <circle r="18" fill="#FFFFFF" stroke="#0E1F3D" strokeWidth="2" />
                <g stroke="#0E1F3D" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
                  <rect x="-7" y="-4" width="14" height="9" rx="1.5" />
                  <path d="M -3 -4 V -6 H 3 V -4" />
                  <path d="M -7 0 H 7" />
                </g>
              </g>

              <g transform="translate(950 50)">
                <circle r="18" fill="#FFFFFF" stroke="#9A6B3F" strokeWidth="2" />
                <g stroke="#9A6B3F" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
                  <circle cx="0" cy="-3" r="3" />
                  <path d="M -6 7 C -6 3, -3 1, 0 1 C 3 1, 6 3, 6 7" />
                </g>
              </g>

              <circle r="4.5" fill="#1B3B7A">
                <animateMotion dur="2.6s" repeatCount="indefinite" path="M 80 50 C 220 50, 340 50, 470 50" />
                <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.85;1" dur="2.6s" repeatCount="indefinite" />
              </circle>
              <circle r="4.5" fill="#9A6B3F">
                <animateMotion dur="2.6s" begin="1.3s" repeatCount="indefinite" path="M 920 50 C 780 50, 660 50, 530 50" />
                <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.85;1" dur="2.6s" begin="1.3s" repeatCount="indefinite" />
              </circle>
            </svg>

            <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-3">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E6DEC8] bg-white px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#0E1F3D] shadow-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-[#0F766E]" />
                Connection
              </div>
            </div>
          </div>

          <div className="relative mt-3 flex items-center justify-between px-4 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#9A6B3F]/80">
            <span>5 min</span>
            <span>Live event</span>
            <span>2 sec</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {COLUMNS.map((col) => {
            const badgeClass =
              col.track === "organiser" ? ORGANISER_BADGE_CLASS : ATTENDEE_BADGE_CLASS;
            const labelClass =
              col.track === "organiser" ? ORGANISER_LABEL_CLASS : ATTENDEE_LABEL_CLASS;
            return (
              <div
                key={col.track}
                className="relative rounded-3xl border border-[#E6DEC8] bg-white p-7 sm:p-8 shadow-sm"
              >
                <span
                  className={`inline-block rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.15em] mb-6 ${labelClass}`}
                >
                  {col.label}
                </span>

                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute left-5 top-10 bottom-10 w-px bg-[#E6DEC8]"
                  />

                  <ol className="flex flex-col gap-7">
                    {col.steps.map((step, idx) => (
                      <li key={step.title} className="relative flex items-start gap-4">
                        <div
                          className={`relative z-10 flex-shrink-0 w-10 h-10 rounded-full border flex items-center justify-center text-xs font-extrabold ${badgeClass}`}
                        >
                          {String(idx + 1).padStart(2, "0")}
                        </div>
                        <div className="flex-1 pt-0.5">
                          <h3 className="text-base font-bold text-[#0A1628] mb-1">
                            {step.title}
                          </h3>
                          <p className="text-sm text-[#0E1F3D]/70 leading-relaxed">
                            {step.body}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
