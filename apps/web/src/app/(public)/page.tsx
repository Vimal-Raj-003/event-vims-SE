import Hero from "@/components/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { ProofMoments } from "@/components/landing/ProofMoments";
import { WhatYouGet } from "@/components/landing/WhatYouGet";
import { PlatformShowcase } from "@/components/landing/PlatformShowcase";
import { PricingSimple } from "@/components/landing/PricingSimple";
import { FinalCTA } from "@/components/landing/FinalCTA";
import { InstallAppBanner } from "@/components/InstallAppBanner";

export default function LandingPage() {
  return (
    <div className="overflow-x-hidden">
      <Hero />
      <HowItWorks />
      <ProofMoments />
      <WhatYouGet />
      <PlatformShowcase />
      <PricingSimple />
      {/* Smooth Cream -> Dark Navy-Cream Mix transition into Final CTA */}
      <div
        className="py-12 sm:py-16"
        style={{
          background:
            "linear-gradient(180deg, #E7E4DC 0%, #B8BDC8 42%, #3A4E6E 78%, #0E1F3D 100%)",
        }}
      >
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <InstallAppBanner />
        </div>
      </div>
      <FinalCTA />
    </div>
  );
}
