import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";

function isDemoSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem("vims:tokens");
    return !!raw && raw.includes("demo-access-token");
  } catch {
    return false;
  }
}

function getDemoProfile() {
  const fallback = {
    id: "demo-attendee-1",
    firstName: "Deeksha",
    lastName: "Prakash",
    email: "deeksha.prakash@vims.events",
    phone: "+91 98401 23456",
    designation: "Product Design Lead",
    company: "VIMS Enterprise Solutions",
    industry: "Software",
    city: "Bengaluru",
    occupation: "Design",
    businessType: "B2B SaaS",
    profilePhotoUrl: null,
    companyLogoUrl: null,
    services: ["UI/UX Design", "Design Systems", "Event Tech", "Mobile Apps"],
    event: { id: "demo-event-2026", name: "TechSummit Bengaluru 2026" },
    profileCompleted: true,
  };
  if (typeof window === "undefined") return fallback;
  try {
    const saved = localStorage.getItem("vims:demo_profile");
    if (!saved) return fallback;
    return { ...fallback, ...JSON.parse(saved) };
  } catch {
    return fallback;
  }
}

export function useProfileStatus() {
  return useQuery({
    queryKey: ["profile-status"],
    queryFn: async () => {
      if (isDemoSession()) {
        return {
          profileCompleted: true,
          profileViewCount: 42,
          cardShareCount: 18,
          qrScanCount: 27,
        };
      }
      const { data } = await apiClient.get("/attendees/me/profile-status");
      return data;
    },
    staleTime: 30_000,
  });
}

export function useSaveWizardStep() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { step: number; data: Record<string, unknown> }) => {
      if (isDemoSession()) return { ok: true };
      const { data } = await apiClient.patch("/attendees/me/wizard-step", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile-status"] });
    },
  });
}

export function useAttendeeProfile() {
  return useQuery({
    queryKey: ["attendee-profile"],
    queryFn: async () => {
      if (isDemoSession()) return getDemoProfile();
      const { data } = await apiClient.get("/attendees/me");
      return data;
    },
    staleTime: 30_000,
  });
}

export function useBusinessCard() {
  return useQuery({
    queryKey: ["business-card"],
    queryFn: async () => {
      if (isDemoSession()) return getDemoProfile();
      const { data } = await apiClient.get("/attendees/me/card");
      return data;
    },
    staleTime: 60_000,
  });
}

export function useTrackCardShare() {
  return useMutation({
    mutationFn: async (method: string) => {
      if (isDemoSession()) return { ok: true };
      const { data } = await apiClient.post("/attendees/me/card/shared", { method });
      return data;
    },
  });
}

export function useTrackProfileView() {
  return useMutation({
    mutationFn: async ({ attendeeId, source }: { attendeeId: string; source: string }) => {
      if (isDemoSession()) return { ok: true };
      const { data } = await apiClient.post(`/attendees/${attendeeId}/view`, { source });
      return data;
    },
  });
}

export function usePublicProfile(attendeeId: string | null) {
  return useQuery({
    queryKey: ["public-profile", attendeeId],
    queryFn: async () => {
      if (isDemoSession()) return getDemoProfile();
      const { data } = await apiClient.get(`/attendees/${attendeeId}/profile`);
      return data;
    },
    enabled: !!attendeeId,
    staleTime: 30_000,
  });
}

export function useSuggestions(eventId: string | null) {
  return useQuery({
    queryKey: ["suggestions", eventId],
    queryFn: async () => {
      if (isDemoSession()) {
        return {
          data: [
            {
              id: "demo-sug-1",
              score: 94,
              reasons: ["Shared industry: Software", "Same city: Bengaluru"],
              attendee: {
                id: "demo-att-2",
                firstName: "Arjun",
                lastName: "Mehta",
                designation: "VP of Engineering",
                company: "CloudScale India",
                industry: "Software",
                city: "Bengaluru",
                role: "Speaker",
              },
            },
            {
              id: "demo-sug-2",
              score: 89,
              reasons: ["Looking for Product Design partners"],
              attendee: {
                id: "demo-att-3",
                firstName: "Priya",
                lastName: "Nair",
                designation: "Co-Founder",
                company: "FinBridge Labs",
                industry: "FinTech",
                city: "Bengaluru",
                role: "Founder",
              },
            },
          ],
        };
      }
      const { data } = await apiClient.get(`/events/${eventId}/suggestions`);
      return data;
    },
    enabled: !!eventId,
    staleTime: 60_000,
  });
}

export function useAnalytics() {
  return useQuery({
    queryKey: ["analytics"],
    queryFn: async () => {
      if (isDemoSession()) {
        return {
          connections: { total: 14, thisWeek: 6, pending: 3 },
          profileViews: { total: 42, thisWeek: 19, recentViewers: [] },
          cardShares: { total: 18, thisWeek: 9, byMethod: { qr: 12, link: 6 } },
          qrScans: { total: 27, thisWeek: 15 },
          networkingScore: 86,
          engagementTrend: "up" as const,
        };
      }
      const { data } = await apiClient.get("/attendees/me/analytics");
      return data;
    },
    staleTime: 30_000,
  });
}

export function useActivities(eventId: string | null, page = 1) {
  return useQuery({
    queryKey: ["activities", eventId, page],
    queryFn: async () => {
      if (isDemoSession()) return { data: [], total: 0 };
      const { data } = await apiClient.get(`/events/${eventId}/activities?page=${page}&pageSize=20`);
      return data;
    },
    enabled: !!eventId,
    staleTime: 15_000,
  });
}
