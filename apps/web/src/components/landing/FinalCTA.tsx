"use client";

import Link from "next/link";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";

export function FinalCTA() {
  const { ref, revealed } = useScrollReveal<HTMLDivElement>();

  return (
    <section className="vims-hero relative py-20 lg:py-28 overflow-hidden text-white">
      <div
        ref={ref}
        className={`relative mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center transition-all duration-700 ease-out motion-reduce:transition-none ${
          revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
        }`}
      >
        <span className="vims-glass inline-block rounded-full px-4 py-1 text-[10px] font-bold uppercase tracking-[0.2em] text-[#E6DEC8] mb-5">
          Get started
        </span>
        <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-[1.1] text-balance mb-5">
          Ready to elevate your{" "}
          <span className="font-serif font-semibold italic text-[#E6DEC8]">event networking?</span>
        </h2>
        <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl mx-auto">
          Launch your first event in under five minutes — completely free during beta, with visiting card OCR, QR exchange, and live ROI tracking included.
        </p>
        <div className="mt-10 flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3.5">
          <Link href="/register" className="btn-primary px-7 py-3.5 text-base">
            Create Account
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 12h12" />
            </svg>
          </Link>
          <Link href="/login" className="btn-ghost px-7 py-3.5 text-base">
            Login
          </Link>
          <Link
            href="/organiser/apply"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D4B483]/45 bg-white/[0.08] px-6 py-3.5 text-sm font-bold text-[#E6DEC8] hover:bg-white/15 transition-all"
          >
            Want to be an Organiser? →
          </Link>
        </div>
      </div>
    </section>
  );
}
