import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,

  /**
   * Standalone output for Azure App Service deployment (Req 15.2).
   * Produces a self-contained .next/standalone/ directory with a
   * minimal server.js that doesn't require the full node_modules.
   * Compatible with both Vercel (ignores this setting) and Azure.
   */
  output: "standalone",

  /**
   * Security, cross-origin isolation, and cache headers.
   *
   * SharedArrayBuffer (used by FrameRingBuffer for zero-copy frame transfer
   * between USB Worker and main thread) requires a cross-origin isolated
   * context: COOP + COEP headers must be set on every response.
   *
   * HTTPS (Secure Context) is required by the WebUSB API. Vercel serves
   * HTTPS by default; HSTS is set in vercel.json for the CDN layer.
   * Azure App Service enforces HTTPS via web.config and --https-only flag.
   *
   * Requirements: 15.2, 15.5, 15.6, 15.7
   */
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // Cross-origin isolation for SharedArrayBuffer
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin",
          },
          {
            key: "Cross-Origin-Embedder-Policy",
            value: "require-corp",
          },
          // Req 15.7: HTTPS enforcement via HSTS
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          // Security headers
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "usb=(self)",
          },
          // Content Security Policy
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:",
              "worker-src 'self' blob:",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob:",
              "font-src 'self' data: https://fonts.gstatic.com",
              "connect-src 'self' wss://localhost:8443 https://*.azurewebsites.net https://*.blob.core.windows.net https://*.service.signalr.net",
              "frame-ancestors 'none'",
            ].join("; "),
          },
        ],
      },
      // Req 15.5: Cache headers for hashed static assets (immutable)
      {
        source: "/_next/static/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      // Req 15.5: Cache headers for static files (JS, CSS, fonts)
      {
        source: "/(.+\\.(?:js|css|woff2|ttf|otf|eot)$)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      // Req 15.5: Cache headers for images (shorter TTL with revalidation)
      {
        source: "/(.+\\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif)$)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
