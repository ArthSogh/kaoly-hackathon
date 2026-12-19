import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The knowledge graph (kg/build_graph.py) ships as a gzipped SQLite file read by /api/kg/*.
  outputFileTracingIncludes: { "/api/kg/*": ["./kg/graph/graph.sqlite.gz"] },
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
