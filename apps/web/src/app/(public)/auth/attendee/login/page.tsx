"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function AttendeeLoginRedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const redirect = searchParams.get("redirect");
    const eventId = searchParams.get("eventId");
    if (redirect) {
      router.replace(`/login?redirect=${encodeURIComponent(redirect)}`);
      return;
    }
    if (eventId) {
      router.replace(`/login?redirect=${encodeURIComponent(`/e/${eventId}`)}`);
      return;
    }
    router.replace("/login");
  }, [router, searchParams]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0D9488]/30 border-t-[#0D9488]" />
    </div>
  );
}

export default function LegacyAttendeeLoginRedirect() {
  return (
    <Suspense fallback={null}>
      <AttendeeLoginRedirectInner />
    </Suspense>
  );
}
