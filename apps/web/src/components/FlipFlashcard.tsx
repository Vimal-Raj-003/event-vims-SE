"use client";

import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";

interface FlipFlashcardProps {
  index?: number;
  front: ReactNode;
  back: ReactNode;
  className?: string;
}

export function FlipFlashcard({
  index = 0,
  front,
  back,
  className = "h-[164px]",
}: FlipFlashcardProps) {
  const [flipped, setFlipped] = useState(false);
  const [hovered, setHovered] = useState(false);
  const prefersReduced = useReducedMotion();

  // Gentle, executive 3D peek on hover and smooth 180-degree flip on click
  const targetRotateY = prefersReduced
    ? flipped
      ? 180
      : 0
    : flipped
      ? hovered
        ? 172
        : 180
      : hovered
        ? 8
        : 0;

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: prefersReduced ? 0 : 0.28,
        ease: [0.22, 1, 0.36, 1],
        delay: prefersReduced ? 0 : index * 0.04,
      }}
      whileHover={prefersReduced ? undefined : { y: -2 }}
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      onClick={() => setFlipped((v) => !v)}
      role="button"
      tabIndex={0}
      data-flip-card="true"
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setFlipped((v) => !v);
        }
      }}
      aria-pressed={flipped}
      aria-label={flipped ? "Flip card to front" : "Flip card for insights"}
      className={`group cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] dark:focus-visible:ring-[#5EEAD4] rounded-2xl ${className}`}
      style={{ perspective: 1400 }}
    >
      <motion.div
        animate={{ rotateY: targetRotateY }}
        transition={{
          duration: prefersReduced ? 0 : hovered && !flipped ? 0.32 : 0.56,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="relative h-full w-full"
        style={{ transformStyle: "preserve-3d" }}
      >
        {/* Front Face — Clean Enterprise Surface */}
        <div
          className="absolute inset-0 rounded-2xl ios-glass p-5 flex flex-col justify-between overflow-hidden"
          style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}
        >
          {front}

          {/* Subtle corner-peel hint */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-7 w-7 rounded-tl-xl bg-gradient-to-tl from-[#D4B483]/28 via-[#D4B483]/10 to-transparent transition-all duration-200 group-hover:h-8 group-hover:w-8 group-hover:from-[#D4B483]/40"
          />
        </div>

        {/* Back Face — Midnight Navy */}
        <div
          className="absolute inset-0 rounded-2xl ios-glass-dark p-5 text-white flex flex-col justify-between overflow-hidden"
          style={{
            transform: "rotateY(180deg)",
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
          }}
        >
          {back}

          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-7 w-7 rounded-tl-xl bg-gradient-to-tl from-[#E6DEC8]/25 via-[#E6DEC8]/10 to-transparent transition-all duration-200 group-hover:h-8 group-hover:w-8 group-hover:from-[#E6DEC8]/38"
          />
        </div>
      </motion.div>
    </motion.div>
  );
}
