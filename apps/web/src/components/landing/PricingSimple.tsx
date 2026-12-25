"use client";

import { useState, type FormEvent } from "react";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";

type Status = "idle" | "submitting" | "success" | "error";

export function PricingSimple() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const { ref, revealed } = useScrollReveal<HTMLDivElement>();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.includes("@")) {
      setStatus("error");
      return;
    }
    setStatus("submitting");
    await new Promise((r) => setTimeout(r, 600));
    setStatus("success");
  };

  return (
    <section
      id="pricing"
      className="relative py-16 lg:py-24 scroll-mt-20 overflow-hidden"
      style={{
        background: "linear-gradient(180deg, #EFE9DC 0%, #F4EFE4 55%, #E7E4DC 100%)",
      }}
    >
      <div
        ref={ref}
        className={`relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 transition-all duration-700 ease-out motion-reduce:transition-none ${
          revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
        }`}
      >
        <div className="max-w-2xl mx-auto text-center mb-12">
          <span className="inline-block rounded-full bg-[#EFE9DC] border border-[#DFD7C4] px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] mb-3">
            Pricing
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0A1628] tracking-tight leading-[1.1] text-balance mb-3">
            Free during{" "}
            <span className="font-serif font-semibold italic text-[#1B3B7A]">beta</span>
          </h2>
          <p className="text-base sm:text-lg text-[#0E1F3D]/70 leading-relaxed">
            We&apos;ll lock pricing when we exit beta. Leave your email and we&apos;ll notify you once — no spam, no auto-charges.
          </p>
        </div>

        <div className="max-w-xl mx-auto rounded-3xl border border-[#DFD7C4] bg-[#F7F4EE] p-8 sm:p-10 shadow-sm">
          <div className="flex justify-center mb-4">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0E1F3D] px-3.5 py-1 text-xs font-bold text-[#E6DEC8]">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              Early Access · $0
            </span>
          </div>

          <p className="text-[#0A1628] font-semibold text-base text-center">
            Unlimited events <span className="text-[#C8B99B]">·</span> Unlimited attendees{" "}
            <span className="text-[#C8B99B]">·</span> All features unlocked
          </p>

          <div className="my-6 border-t border-[#DFD7C4]" />

          {status === "success" ? (
            <div role="status" className="flex flex-col items-center text-center py-2">
              <div className="w-10 h-10 rounded-full bg-[#0F766E]/10 border border-[#0F766E]/25 flex items-center justify-center mb-3">
                <svg className="h-5 w-5 text-[#0F766E]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <p className="text-sm font-semibold text-[#0A1628]">
                You&apos;re on the list. We&apos;ll email you once when plans launch.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <label htmlFor="launch-email" className="block text-sm text-[#0E1F3D] font-semibold mb-3">
                Get notified when paid plans launch:
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="launch-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (status === "error") setStatus("idle");
                  }}
                  placeholder="you@company.com"
                  className="flex-1 bg-white border border-[#DFD7C4] rounded-xl px-4 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/40 focus:outline-none focus:border-[#0E1F3D] focus:ring-2 focus:ring-[#0E1F3D]/15 transition-colors"
                  disabled={status === "submitting"}
                />
                <button
                  type="submit"
                  disabled={status === "submitting"}
                  className="btn-navy px-5 py-2.5 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {status === "submitting" ? "Sending…" : "Notify me"}
                </button>
              </div>
              {status === "error" && (
                <p className="mt-2 text-xs text-[#BE123C]" role="alert">
                  Please enter a valid email address.
                </p>
              )}
              <p className="text-xs text-[#0E1F3D]/55 mt-3">
                We&apos;ll only email once, when pricing locks.
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
