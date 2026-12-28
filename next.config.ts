import type { NextConfig } from "next";

const config: NextConfig = {
  turbopack: { root: __dirname },
  serverExternalPackages: ["@napi-rs/canvas", "sharp"],
  outputFileTracingIncludes: { "/": ["./data/recorded/*.json"] },
};

export default config;
