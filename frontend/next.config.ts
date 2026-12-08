import type { NextConfig } from "next";

/**
 * Production (Vercel): the browser calls /api/* on this site and Next.js forwards it to the
 * NestJS API on Render, so cookies stay first-party and no CORS is involved. Set
 * API_PROXY_TARGET to the Render URL and NEXT_PUBLIC_API_URL to "/api". Locally neither is set
 * and the browser calls http://localhost:4000 directly.
 */
const apiProxyTarget = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return apiProxyTarget
      ? [{ source: "/api/:path*", destination: `${apiProxyTarget}/:path*` }]
      : [];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
