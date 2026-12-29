import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

function resolveApiBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined") {
    const h = window.location.hostname;
    const isLocalEnv = !envUrl || envUrl.includes("localhost") || envUrl.includes("127.0.0.1");
    // Use same-origin Next.js proxy (/api/v1 -> 127.0.0.1:4000) in dev and when accessed
    // from a phone via HTTPS tunnel or LAN IP (avoids CORS preflight and cross-port blocks).
    if (isLocalEnv && (process.env.NODE_ENV !== "production" || (h !== "localhost" && h !== "127.0.0.1"))) {
      return "/api/v1";
    }
  }
  if (envUrl) return envUrl;
  return "http://localhost:4000/api/v1";
}

const API_BASE_URL = resolveApiBaseUrl();

interface TokenPayload {
  accessToken: string;
  refreshToken: string;
}

function getStoredTokens(): TokenPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("vims:tokens");
    return raw ? (JSON.parse(raw) as TokenPayload) : null;
  } catch {
    return null;
  }
}

function setStoredTokens(tokens: TokenPayload): void {
  localStorage.setItem("vims:tokens", JSON.stringify(tokens));
  // Sync tokens to auth store's localStorage key so Zustand persist stays in sync
  try {
    const authRaw = localStorage.getItem("vims:auth");
    if (authRaw) {
      const authState = JSON.parse(authRaw);
      authState.state = {
        ...authState.state,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      };
      localStorage.setItem("vims:auth", JSON.stringify(authState));
    }
  } catch {
    // Non-critical — auth store will re-sync on next login
  }
}

function clearStoredTokens(): void {
  localStorage.removeItem("vims:tokens");
  localStorage.removeItem("vims:user");
  localStorage.removeItem("vims:auth");
}

const ATTENDEE_ROUTE_PREFIXES = [
  "/home",
  "/connections",
  "/scan",
  "/directory",
  "/requests",
  "/card",
  "/suggestions",
  "/profile",
  "/settings",
  "/wizard",
  "/e/",
];

function getLoginPathForCurrentRole(): string {
  try {
    const authRaw = localStorage.getItem("vims:auth");
    if (authRaw) {
      const authState = JSON.parse(authRaw);
      const role = authState?.state?.user?.role;
      if (role === "super-admin") return "/auth/super-admin/login";
      if (role === "attendee") return "/auth/attendee/login";
      if (role === "organiser") return "/auth/organiser/login";
    }
  } catch {
    // Fall through to pathname check
  }

  if (typeof window !== "undefined") {
    const p = window.location.pathname;
    if (p.startsWith("/admin")) return "/auth/super-admin/login";
    if (ATTENDEE_ROUTE_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`) || p.startsWith(prefix))) {
      return "/auth/attendee/login";
    }
  }

  return "/auth/organiser/login";
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const tokens = getStoredTokens();
    if (tokens?.accessToken) {
      config.headers.Authorization = `Bearer ${tokens.accessToken}`;
    }
    return config;
  },
  (error: AxiosError) => Promise.reject(error),
);

// Single in-flight refresh promise — prevents concurrent 401s from each
// spawning their own refresh call (which would consume and revoke each other's
// refresh tokens via rotation).
let refreshPromise: Promise<TokenPayload> | null = null;

function refreshTokens(refreshToken: string): Promise<TokenPayload> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = axios
    .post<TokenPayload | { data: TokenPayload }>(`${API_BASE_URL}/auth/refresh`, { refreshToken })
    .then((res) => {
      const body = res.data as TokenPayload & { data?: TokenPayload };
      const payload = body?.data?.accessToken ? body.data : body;
      if (!payload?.accessToken || !payload?.refreshToken) {
        throw new Error("Invalid refresh response");
      }
      setStoredTokens(payload);
      return payload;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      const tokens = getStoredTokens();
      if (!tokens?.refreshToken) {
        clearStoredTokens();
        if (typeof window !== "undefined") {
          window.location.href = getLoginPathForCurrentRole();
        }
        return Promise.reject(error);
      }

      try {
        const fresh = await refreshTokens(tokens.refreshToken);
        originalRequest.headers.Authorization = `Bearer ${fresh.accessToken}`;
        return apiClient(originalRequest);
      } catch {
        clearStoredTokens();
        if (typeof window !== "undefined") {
          window.location.href = getLoginPathForCurrentRole();
        }
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  },
);

export { getStoredTokens, setStoredTokens, clearStoredTokens };
