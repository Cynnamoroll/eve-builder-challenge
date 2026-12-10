import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { wgslTurbopackRule } from "@vgpu/wgsl/next";

const showcaseRoot = path.dirname(fileURLToPath(import.meta.url));

// Strictly static-output-only public showcase.
// Isolated turbopack root, no withEve, no API routes, no server actions, no rewrites/proxies.
const nextConfig: NextConfig = {
  output: "export",
  images: {
    unoptimized: true,
  },
  reactStrictMode: true,
  turbopack: {
    root: showcaseRoot,
    rules: {
      "*.wgsl": wgslTurbopackRule({ minify: true }),
    },
  },
  webpack(config) {
    config.module ??= {};
    config.module.rules ??= [];
    config.module.rules.push({
      test: /\.wgsl$/,
      loader: "@vgpu/wgsl/loader-webpack",
      options: { minify: true },
    });
    return config;
  },
};

export default nextConfig;
