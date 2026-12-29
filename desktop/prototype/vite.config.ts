import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** One file that opens anywhere: scripts, styles and the Latin part of the font inside the page. */
const single: Plugin = {
  name: "single", enforce: "post",
  generateBundle(_, bundle) {
    for (const [name, page] of Object.entries(bundle)) {
      if (page.type !== "asset" || !name.endsWith(".html")) continue;
      let html = String(page.source);
      html = html.replace(/<script type="module"[^>]*src="\.?\/?([^"]+)"[^>]*><\/script>/, (_m, f: string) => { const c = bundle[f]!; delete bundle[f]; return `<!--code-->${"code" in c ? "" : ""}` + `\u0000${"code" in c ? c.code.replaceAll("</script", "<\\/script") : ""}\u0000`; });
      html = html.replace(/<link rel="stylesheet"[^>]*href="\.?\/?([^"]+)"[^>]*>/g, (_m, f: string) => { const c = bundle[f]!; delete bundle[f]; return `<style>${"source" in c ? String(c.source).replace(/@font-face\s*{[^}]*?(cyrillic|greek|vietnamese|inter-extra)[^}]*}/g, "") : ""}</style>`; });
      const [a, code, b] = html.split("\u0000");
      page.source = a!.replace("<!--code-->", "") + b!.replace("</body>", () => `<script type="module">${code}</script></body>`);
    }
  },
};
export default defineConfig({
  root: import.meta.dirname, base: "./", plugins: [react(), single],
  build: { outDir: "../out/prototype", emptyOutDir: false, assetsInlineLimit: (f) => /latin(-ext)?-wght-normal/.test(f), cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 4000, rolldownOptions: { input: `${import.meta.dirname}/${process.env.PAGE ?? "index"}.html` } },
});
