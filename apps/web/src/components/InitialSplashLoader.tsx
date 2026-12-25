"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ConnectingFiguresAnimation } from "./ConnectingFiguresAnimation";

/**
 * Brief, refined page-load / refresh splash showing the two-people-connecting
 * animation for ~850ms before smoothly fading away.
 */
export function InitialSplashLoader() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, 1150);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="vims-initial-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-3 ios-canvas pointer-events-none"
          aria-hidden="true"
        >
          <ConnectingFiguresAnimation variant="auto" width={132} />
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9A6B3F] dark:text-[#D4B483]"
          >
            VIMS Events
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
