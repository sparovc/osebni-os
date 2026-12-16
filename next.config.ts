import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Old Slovenian paths still work.
  async redirects() {
    return [
      { source: "/prijava", destination: "/login", permanent: true },
      { source: "/nastavitve", destination: "/settings", permanent: true },
    ];
  },
};

export default nextConfig;
