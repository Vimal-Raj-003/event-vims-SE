"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

interface AnimatedPlusIconProps {
  active?: boolean;
  className?: string;
}

/**
 * Distinct center Create (+) animation — alternates cleanly between a crisp bold Plus (+)
 * and a framed Plus-in-circle pulse so it never collides visually with the Events tab icon.
 */
export function AnimatedPlusIcon({
  active = false,
  className = "h-5 w-5",
}: AnimatedPlusIconProps) {
  const [pulseFrame, setPulseFrame] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPulseFrame((prev) => !prev);
    }, 2200);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className={`relative inline-flex items-center justify-center ${className}`}>
      <AnimatePresence mode="wait" initial={false}>
        {!pulseFrame ? (
          <motion.svg
            key="plus-bold"
            initial={{ opacity: 0, scale: 0.72, rotate: -90 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            exit={{ opacity: 0, scale: 0.72, rotate: 90 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={active ? 2.8 : 2.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </motion.svg>
        ) : (
          <motion.svg
            key="plus-circle"
            initial={{ opacity: 0, scale: 0.78 }}
            animate={{ opacity: 1, scale: 1.04 }}
            exit={{ opacity: 0, scale: 0.78 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={active ? 2.2 : 1.95}
          >
            <circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.5" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8.25v7.5m3.75-3.75h-7.5" />
          </motion.svg>
        )}
      </AnimatePresence>
    </span>
  );
}
