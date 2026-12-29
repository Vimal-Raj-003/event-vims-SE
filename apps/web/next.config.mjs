/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    proxyTimeout: 120000,
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.cloudflarestorage.com", pathname: "/**" },
      { protocol: "https", hostname: "pub-*.r2.dev", pathname: "/**" },
      { protocol: "https", hostname: "lh3.googleusercontent.com", pathname: "/**" },
      { protocol: "https", hostname: "drive.google.com", pathname: "/**" },
      { protocol: "http",  hostname: "localhost", port: "4000", pathname: "/**" },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
          { key: "X-DNS-Prefetch-Control", value: "on" },
          ...(process.env.NODE_ENV === "production"
            ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
            : []),
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: blob: https: http://localhost:4000",
              "media-src 'self' blob:",
              "worker-src 'self' blob: https://cdn.jsdelivr.net",
              "frame-src 'self' https://maps.google.com https://www.google.com",
              `connect-src 'self' https://api.se.vimsenterprise.com wss://api.se.vimsenterprise.com https://cdn.jsdelivr.net data: blob:${
                process.env.NODE_ENV !== "production"
                  ? " http://localhost:4000 http://127.0.0.1:4000"
                  : ""
              }`,
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
  async rewrites() {
    if (process.env.NODE_ENV === "production") return [];
    return [
      { source: "/api/v1/:path*", destination: "http://127.0.0.1:4000/api/v1/:path*" },
      { source: "/uploads/:path*", destination: "http://127.0.0.1:4000/uploads/:path*" },
    ];
  },
};

export default nextConfig;
