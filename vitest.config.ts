import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["frontend/**/*.test.ts", "frontend/**/*.test.tsx"],
    restoreMocks: true,
    // Each test file runs in its own process, so a test may switch process.env.TZ
    // (the backup filename test does); worker threads share one time zone.
    pool: "forks",
    testTimeout: 10000,
  },
});
