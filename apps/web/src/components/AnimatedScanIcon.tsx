"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

interface AnimatedScanIconProps {
  active?: boolean;
  className?: string;
}

/**
 * Smoothly alternates between a QR Code symbol and a Visiting Card symbol
 * with a gentle scanner-beam feel — signaling that this hub scans both QR
 * codes and physical visiting cards.
 */
export function AnimatedScanIcon({
  active = false,
  className = "h-5 w-5",
}: AnimatedScanIconProps) {
  const [showCard, setShowCard] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setShowCard((prev) => !prev);
    }, 2400);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className={`relative inline-flex items-center justify-center ${className}`}>
      <AnimatePresence mode="wait" initial={false}>
        {!showCard ? (
          <motion.svg
            key="qr-icon"
            initial={{ opacity: 0, scale: 0.78, rotateY: -70 }}
            animate={{ opacity: 1, scale: 1, rotateY: 0 }}
            exit={{ opacity: 0, scale: 0.78, rotateY: 70 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={active ? 2.15 : 1.85}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M13.5 14.25h1.5v1.5h-1.5v-1.5zm3 0h3v1.5h-3v-1.5zm-3 3h3v1.5h-3v-1.5zm4.5 0h1.5v1.5H18v-1.5z"
            />
          </motion.svg>
        ) : (
          <motion.svg
            key="card-icon"
            initial={{ opacity: 0, scale: 0.78, rotateY: -70 }}
            animate={{ opacity: 1, scale: 1, rotateY: 0 }}
            exit={{ opacity: 0, scale: 0.78, rotateY: 70 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={active ? 2.1 : 1.8}
          >
            {/* Visiting card frame with profile avatar & contact lines */}
            <rect x="2.75" y="5.25" width="18.5" height="13.5" rx="2.75" />
            <circle cx="8.25" cy="10.75" r="1.75" />
            <path strokeLinecap="round" d="M5.75 15.25c.65-1.15 1.6-1.7 2.5-1.7s1.85.55 2.5 1.7" />
            <path strokeLinecap="round" d="M13.25 10h5M13.25 13.5h3.5" />
          </motion.svg>
        )}
      </AnimatePresence>
    </span>
  );
}
