"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { VimsLogo } from "./VimsLogo";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallAppBannerProps {
  compact?: boolean;
}

export function InstallAppBanner({ compact = false }: InstallAppBannerProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setGuideOpen(true);
  }

  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{ type: "spring", stiffness: 220, damping: 24 }}
        className={`rounded-3xl ios-glass ${
          compact ? "p-4" : "p-5 sm:p-6"
        } flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <VimsLogo size={48} variant="navy" className="rounded-2xl" />
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
              Mobile App · Quick Access
            </p>
            <h3 className="text-sm sm:text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6] truncate">
              Install VIMS Events App
            </h3>
            <p className="text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1] mt-0.5">
              1-tap QR scanning, instant offline visiting card vault &amp; live event notifications on your home screen.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleInstallClick}
          disabled={installed}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] px-5 py-2.5 text-xs font-extrabold text-white dark:text-[#0A1628] shadow-md hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-60"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
          </svg>
          {installed ? "App Installed ✓" : "Install App"}
        </button>
      </motion.section>

      {/* Friendly Install Guide Modal when native prompt isn't triggered */}
      <AnimatePresence>
        {guideOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#07101E]/55 backdrop-blur-sm p-4"
            onClick={() => setGuideOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ type: "spring", stiffness: 260, damping: 24 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl ios-glass p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0E1F3D] text-[#E6DEC8] font-extrabold text-base">
                    V
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                      Add to Home Screen
                    </p>
                    <h4 className="text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                      Install VIMS Events
                    </h4>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  aria-label="Close install instructions"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/5 dark:bg-white/10 text-[#0E1F3D] dark:text-white text-sm font-bold hover:opacity-80"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-[#0E1F3D]/80 dark:text-[#CBD5E1]">
                <div className="rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3.5">
                  <p className="font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                    Android / Chrome / Edge
                  </p>
                  <p className="mt-1">
                    Tap the browser menu (<span className="font-bold">⋮</span>) or address-bar install icon, then choose <span className="font-bold">Install App</span>.
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3.5">
                  <p className="font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                    iPhone / iPad (Safari)
                  </p>
                  <p className="mt-1">
                    Tap the <span className="font-bold">Share</span> icon at the bottom of Safari, scroll down, and tap <span className="font-bold">Add to Home Screen</span>.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-full rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] py-2.5 text-xs font-extrabold text-white dark:text-[#0A1628]"
              >
                Got it
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
