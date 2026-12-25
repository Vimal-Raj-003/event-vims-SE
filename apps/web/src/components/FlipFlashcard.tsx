"use client";

import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";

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

  // Subtle half-peek tilt on hover so the card visibly hints that it turns,
  // followed by a silky, unhurried 180-degree 3D flip on click.
  const targetRotateY = flipped
    ? hovered
      ? 166
      : 180
    : hovered
      ? 14
      : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        type: "spring",
        stiffness: 200,
        damping: 24,
        delay: index * 0.07,
      }}
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.985 }}
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      onClick={() => setFlipped((v) => !v)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setFlipped((v) => !v);
        }
      }}
      aria-pressed={flipped}
      aria-label={flipped ? "Flip card to front" : "Flip card for insights"}
      className={`group cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[#0E1F3D] rounded-3xl ${className}`}
      style={{ perspective: 1400 }}
    >
      <motion.div
        animate={{ rotateY: targetRotateY }}
        transition={{
          duration: hovered && !flipped ? 0.45 : 0.85,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="relative h-full w-full"
        style={{ transformStyle: "preserve-3d" }}
      >
        {/* Front Face — iOS Liquid Glass */}
        <div
          className="absolute inset-0 rounded-3xl ios-glass p-5 flex flex-col justify-between overflow-hidden"
          style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}
        >
          {front}

          {/* Subtle physical corner-peel hint (no text) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-8 w-8 rounded-tl-2xl bg-gradient-to-tl from-[#D4B483]/30 via-[#D4B483]/10 to-transparent transition-all duration-300 group-hover:h-10 group-hover:w-10 group-hover:from-[#D4B483]/45"
          />
        </div>

        {/* Back Face — Midnight Navy Frosted Glass */}
        <div
          className="absolute inset-0 rounded-3xl ios-glass-dark p-5 text-white flex flex-col justify-between overflow-hidden"
          style={{
            transform: "rotateY(180deg)",
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
          }}
        >
          {back}

          {/* Matching subtle corner-peel hint on back */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-8 w-8 rounded-tl-2xl bg-gradient-to-tl from-[#E6DEC8]/25 via-[#E6DEC8]/10 to-transparent transition-all duration-300 group-hover:h-10 group-hover:w-10 group-hover:from-[#E6DEC8]/40"
          />
        </div>
      </motion.div>
    </motion.div>
  );
}
