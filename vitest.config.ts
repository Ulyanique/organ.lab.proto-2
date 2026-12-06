import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/main.tsx", "src/**/*.d.ts", "src/ui/components/**", "src/app/OrganLabApp.tsx"],
      // Ratchet: thresholds only ever rise (see AGENTS.md §7). Current floor is a
      // few points under the measured numbers so honest refactors do not block.
      thresholds: { lines: 90, functions: 88, branches: 80, statements: 90 },
    },
  },
});
