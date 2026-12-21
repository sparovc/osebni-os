import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Which build this is, in the page and on the server: an open page compares the two to spot a new version.
  env: { BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now().toString(36)}` },
  // Old Slovenian paths still work.
  async redirects() {
    return [
      { source: "/prijava", destination: "/login", permanent: true },
      { source: "/nastavitve", destination: "/settings", permanent: true },
    ];
  },
};

export default nextConfig;
