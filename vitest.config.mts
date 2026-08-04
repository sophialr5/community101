import "dotenv/config";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    // Tests hit the real dev Neon database against seeded fixtures (prisma/seed.ts) —
    // no mocking layer, consistent with the project's "compose it yourself" stack choice.
    // Run sequentially: shared fixtures aren't isolated per-test.
    fileParallelism: false,
  },
});
