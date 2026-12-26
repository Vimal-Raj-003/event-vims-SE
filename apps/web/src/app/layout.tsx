import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Fraunces } from "next/font/google";
import { Providers } from "@/lib/query-client";
import { ThemeProvider } from "@/components/theme-provider";
import { InitialSplashLoader } from "@/components/InitialSplashLoader";
import { AmbientBackground } from "@/components/AmbientBackground";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "VIMS Events — Smart Networking for Every Event",
    template: "%s | VIMS Events",
  },
  description:
    "Create unforgettable networking experiences. VIMS Events connects attendees through smart digital business cards, live directories, and intelligent matching at conferences, meetups, and corporate events.",
  keywords: [
    "event networking",
    "digital business cards",
    "conference networking",
    "attendee directory",
    "event management",
    "QR code networking",
    "VIMS",
  ],
  authors: [{ name: "VIMS Events", url: "https://vims.events" }],
  creator: "VIMS Events",
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    locale: "en_GB",
    url: "https://vims.events",
    siteName: "VIMS Events",
    title: "VIMS Events — Smart Networking for Every Event",
    description:
      "Create unforgettable networking experiences with smart digital business cards and live attendee directories.",
    images: [
      {
        url: "/images/og-banner.png",
        width: 1200,
        height: 630,
        alt: "VIMS Events: Smart Networking Platform",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "VIMS Events — Smart Networking for Every Event",
    description:
      "Create unforgettable networking experiences with smart digital business cards and live attendee directories.",
    images: ["/images/og-banner.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1 },
  },
};

export const viewport: Viewport = {
  themeColor: "#0E1F3D",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${fraunces.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-background text-foreground font-sans antialiased">
        <ThemeProvider>
          <AmbientBackground />
          <InitialSplashLoader />
          <Providers>{children}</Providers>
        </ThemeProvider>
      </body>
    </html>
  );
}
