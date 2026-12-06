import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

/**
 * Vite configuration.
 *
 * `base: "./"` keeps the single-file build portable (opened from disk or served
 * from any sub-path), while the alias mirrors the tsconfig paths.
 */
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  build: {
    target: "es2022",
    cssMinify: "lightningcss",
    sourcemap: false,
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: false,
    // The preview proxy terminates TLS; allow any host header in dev.
    allowedHosts: true,
    hmr: { clientPort: 443 },
    // Keep the dev server from reloading on artefacts written by tooling.
    watch: { ignored: ["**/coverage/**", "**/dist/**", "**/.changeset/**"] },
  },
});
