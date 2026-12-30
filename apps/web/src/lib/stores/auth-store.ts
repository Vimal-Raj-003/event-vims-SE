import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type UserRole = "attendee" | "organiser" | "super-admin";

export interface UserCapabilities {
  attendee: boolean;
  organiser: boolean;
  admin: boolean;
}

export interface OrganiserApplicationSummary {
  id: string;
  organisation: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | string;
  rejectionReason?: string | null;
  createdAt?: string;
  reviewedAt?: string | null;
}

export interface User {
  id: string;
  userId?: string;
  email: string;
  name: string;
  mobile?: string | null;
  adminLoginId?: string | null;
  role: UserRole;
  defaultPortal?: "ATTENDEE" | "ORGANISER" | "ADMIN" | string;
  capabilities?: UserCapabilities;
  status?: string;
  avatarUrl?: string;
  organisation?: string;
  organiserId?: string | null;
  eventId?: string | null;
  attendeeId?: string | null;
  organiserApplication?: OrganiserApplicationSummary | null;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  activeEventId: string | null;
  isAuthenticated: boolean;
  profileCompleted: boolean;

  setUser: (user: User) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  setActiveEvent: (eventId: string) => void;
  setProfileCompleted: (completed: boolean) => void;
  login: (user: User, accessToken: string, refreshToken: string, profileCompleted?: boolean) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      activeEventId: null,
      isAuthenticated: false,
      profileCompleted: false,

      setUser: (user) => set({ user }),

      setTokens: (accessToken, refreshToken) =>
        set({ accessToken, refreshToken }),

      setActiveEvent: (eventId) => set({ activeEventId: eventId }),

      setProfileCompleted: (completed) => set({ profileCompleted: completed }),

      login: (user, accessToken, refreshToken, profileCompleted) =>
        set({
          user,
          accessToken,
          refreshToken,
          isAuthenticated: true,
          profileCompleted: profileCompleted ?? true,
          ...(user.eventId ? { activeEventId: user.eventId } : {}),
        }),

      logout: () =>
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          activeEventId: null,
          isAuthenticated: false,
          profileCompleted: false,
        }),
    }),
    {
      name: "vims:auth",
      storage: createJSONStorage(() => {
        if (typeof window !== "undefined") return localStorage;
        return {
          getItem: () => null,
          setItem: () => {},
          removeItem: () => {},
        };
      }),
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        activeEventId: state.activeEventId,
        isAuthenticated: state.isAuthenticated,
        profileCompleted: state.profileCompleted,
      }),
    },
  ),
);
