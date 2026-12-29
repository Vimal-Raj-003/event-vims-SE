import { io, type Socket } from "socket.io-client";
import { getStoredTokens } from "./api-client";

let socketInstance: Socket | null = null;

function resolveSocketBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined") {
    const { hostname, protocol } = window.location;
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      // On LAN IPv4 (e.g. 192.168.1.10), Socket.IO listens on the laptop's port 4000
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
        return `${protocol}//${hostname}:4000`;
      }
      return window.location.origin;
    }
  }
  if (envUrl) {
    return envUrl.replace(/\/api\/v1\/?$/, "");
  }
  return "http://localhost:4000";
}

export function getRealtimeSocket(): Socket | null {
  if (typeof window === "undefined") return null;
  const tokens = getStoredTokens();
  if (!tokens?.accessToken) return null;

  if (socketInstance && socketInstance.connected) {
    return socketInstance;
  }

  if (socketInstance) {
    socketInstance.auth = { token: tokens.accessToken };
    socketInstance.connect();
    return socketInstance;
  }

  socketInstance = io(`${resolveSocketBaseUrl()}/realtime`, {
    auth: { token: tokens.accessToken },
    transports: ["websocket", "polling"],
    autoConnect: true,
    reconnectionAttempts: 5,
  });

  return socketInstance;
}

export function disconnectRealtimeSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
