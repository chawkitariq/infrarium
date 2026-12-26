import { defineConfig } from "vite";

// The main process and the preload script. A sandboxed preload must be CommonJS.
export default defineConfig({
  build: {
    ssr: true,
    target: "node24",
    outDir: "out/main",
    emptyOutDir: true,
    rolldownOptions: {
      input: ["main/main.ts", "main/preload.ts"],
      external: ["electron"],
      output: { format: "cjs", entryFileNames: "[name].cjs" },
    },
  },
});
