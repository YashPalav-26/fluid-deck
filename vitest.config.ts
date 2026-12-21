import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Domain/database suites (node) + DOM tests (jsdom via per-file pragma) since M5.
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/web/src/**/*.test.ts",
      "apps/web/src/**/*.test.tsx",
      "apps/web/bench/**/*.test.ts",
      "apps/extension/src/**/*.test.ts",
    ],
    environment: "node",
  },
});
