"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LegacyOrganiserSignupRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/organiser/apply");
  }, [router]);
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0D9488]/30 border-t-[#0D9488]" />
    </div>
  );
}
