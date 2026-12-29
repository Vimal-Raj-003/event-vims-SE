"use client";

import { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  toggle: () => {},
});

function applyThemeToDom(next: Theme) {
  const root = document.documentElement;
  if (next === "dark") {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    // Sync React state with the theme already applied synchronously in <head> before first paint
    const domDark = document.documentElement.classList.contains("dark");
    let resolved: Theme = domDark ? "dark" : "light";
    try {
      const stored = localStorage.getItem("vims-theme") as Theme | null;
      if (stored === "dark" || stored === "light") {
        resolved = stored;
      } else {
        resolved = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      }
    } catch {
      // ignore storage errors
    }
    setTheme(resolved);
    applyThemeToDom(resolved);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = (e: MediaQueryListEvent) => {
      try {
        if (localStorage.getItem("vims-theme")) return;
      } catch {
        // ignore
      }
      const next: Theme = e.matches ? "dark" : "light";
      setTheme(next);
      applyThemeToDom(next);
    };
    media.addEventListener?.("change", onSystemChange);
    return () => media.removeEventListener?.("change", onSystemChange);
  }, []);

  function toggle() {
    setTheme((prev) => {
      const next: Theme = prev === "light" ? "dark" : "light";
      applyThemeToDom(next);
      try {
        localStorage.setItem("vims-theme", next);
      } catch {
        // ignore
      }
      return next;
    });
  }

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
