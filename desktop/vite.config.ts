import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "out/renderer",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000, // read from disk, not from a network
    modulePreload: { polyfill: false },
    rolldownOptions: { input: ["index.html", "perf.html"] },
  },
  test: { include: ["{src,scripts}/**/*.test.ts"] },
});
