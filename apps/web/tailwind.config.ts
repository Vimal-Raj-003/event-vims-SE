import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "#0E1F3D",
          foreground: "#F7F4EE",
          50: "#F1F4F9",
          100: "#DCE4F2",
          200: "#B8C8E5",
          300: "#89A4D4",
          400: "#5479BD",
          500: "#1B3B7A",
          600: "#142D5C",
          700: "#0E1F3D",
          800: "#0A1628",
          900: "#07101E",
        },
        secondary: {
          DEFAULT: "#E6DEC8",
          foreground: "#0A1628",
          50: "#FAF8F3",
          100: "#F7F4EE",
          200: "#EFE9DC",
          300: "#E6DEC8",
          400: "#D8CCB0",
          500: "#C8B99B",
          600: "#AE9A76",
          700: "#9A6B3F",
          800: "#6F4C2C",
          900: "#4A311B",
        },
        vims: {
          midnight: "#0A1628",
          navy: "#0E1F3D",
          royal: "#1B3B7A",
          cream: "#F7F4EE",
          linen: "#EFE9DC",
          sand: "#E6DEC8",
          "sand-deep": "#C8B99B",
          bronze: "#9A6B3F",
          "bronze-light": "#C69B6D",
          rose: "#BE123C",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        success: {
          DEFAULT: "#0F766E",
          foreground: "#FFFFFF",
        },
        warning: {
          DEFAULT: "#B45309",
          foreground: "#FFFFFF",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-jakarta)", "system-ui", "sans-serif"],
        serif: ["var(--font-fraunces)", "Georgia", "serif"],
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in-right": {
          from: { transform: "translateX(100%)" },
          to: { transform: "translateX(0)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 0.5s ease-out forwards",
        "slide-in-right": "slide-in-right 0.3s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
