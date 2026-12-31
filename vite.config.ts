import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { single } from "./single.ts";

// Infrarium as one page: the world, the shop and the conversation. It loads nothing from anywhere.
export default defineConfig({
  root: import.meta.dirname, base: "./", plugins: [react(), single],
  build: { outDir: "out/app", emptyOutDir: true, assetsInlineLimit: (f) => /latin(-ext)?-wght-normal/.test(f), cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 4000, rolldownOptions: { output: { codeSplitting: false } } },
});
