"use client";

import { motion } from "framer-motion";
import { ConnectingFiguresAnimation } from "./ConnectingFiguresAnimation";

interface LinkLoaderProps {
  label?: string;
  size?: "sm" | "md" | "lg";
}

export function LinkLoader({ label = "Connecting…", size = "md" }: LinkLoaderProps) {
  const width = size === "sm" ? 76 : size === "lg" ? 128 : 96;

  return (
    <div
      role="status"
      aria-label={label}
      className="flex flex-col items-center justify-center gap-2.5 py-6 select-none"
    >
      <ConnectingFiguresAnimation variant="auto" width={width} />

      {label && (
        <motion.p
          animate={{ opacity: [0.55, 1, 0.55] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          className="text-[11px] font-bold tracking-[0.16em] uppercase text-[#9A6B3F] dark:text-[#D4B483]"
        >
          {label}
        </motion.p>
      )}
    </div>
  );
}
