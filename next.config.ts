import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next blocks cross-origin requests to dev-only assets by default. Remote dev
  // previews (e.g. the sandbox's https://<port>-<id>.e2b.app proxy) therefore
  // need to be allow-listed, otherwise page HTML loads but client chunks 403
  // and nothing hydrates. Development only; no effect on production builds.
  allowedDevOrigins: ["*.e2b.app"],
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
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
