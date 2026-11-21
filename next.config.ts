import type { NextConfig } from "next";

const isStaticExport = process.env.NEXT_STATIC_EXPORT === "true";
const backendHost = process.env.BACKEND_HOST || "127.0.0.1";
const backendPort = process.env.BACKEND_PORT || "8001";

const nextConfig: NextConfig = {
  ...(isStaticExport ? { output: "export", trailingSlash: true } : {}),
  images: { unoptimized: true },
  outputFileTracingExcludes: {
    "*": [
      ".venv/**",
      "data/**",
      "api/**",
      "adapters/**",
      "application/**",
      "config/**",
      "domain/**",
      "infra/**",
      "ports/**",
      "scripts/**",
      "tests/**",
    ],
  },
  ...(!isStaticExport
    ? {
        async rewrites() {
          return [
            {
              source: "/api/v1/:path*",
              destination: `http://${backendHost}:${backendPort}/api/v1/:path*`,
            },
            {
              source: "/health",
              destination: `http://${backendHost}:${backendPort}/health`,
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
