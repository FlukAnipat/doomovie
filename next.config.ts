import type { NextConfig } from "next";
import { getPublicEnv } from "./src/lib/env";

// Validate during dev/build startup, not only when a route is first requested.
getPublicEnv();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  allowedDevOrigins: ["192.168.137.1", "172.16.100.232"],
};

export default nextConfig;
