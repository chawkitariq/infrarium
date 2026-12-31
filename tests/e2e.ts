// The app in a browser, with a Claude whose moves are written in advance: it shows the screen and the tools, not how well the real Claude understands.
// npm run build:app && node app/e2e.ts
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { chromium as Chromium } from "playwright";

const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: typeof Chromium };
const { move } = (await import(new URL("./move.ts", import.meta.url).href)) as typeof import("./move");
const shots = join(import.meta.dirname, "../out/shots"), phone = process.env.PHONE === "1", dark = process.env.THEME === "dark", tag = `${phone ? "tel" : "pc"}${dark ? "-nuit" : ""}`;
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1240, height: 780 }, locale: "fr-FR", colorScheme: dark ? "dark" : "light" }), tab = await context.newPage(), wrong: string[] = [];
  tab.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
  tab.on("pageerror", (e) => wrong.push(e.message));
  await context.addInitScript(`const move = ${JSON.stringify(move)};
    const wait = (n) => new Promise((r) => setTimeout(r, n));
    const answers = [
      async (call) => { await call("world_show", { ids: ["paris-orders"], title: "La base sature le week-end soir", text: "Elle reçoit deux fois ce qu’elle peut prendre." }); return "Le week-end soir, trois fois plus de clients arrivent et la base des commandes ne suit plus : une page prend 2,5 secondes. Je peux l’agrandir pour environ 40 $ de plus par mois."; },
      async (call) => { await call("plan_propose", move); return "Je te propose de déménager petit à petit, sans coupure. Rien ne bouge avant ton accord."; },
      async (call) => { await call("plan_next"); return "Tout le monde est servi depuis Francfort, sans erreur. Je supprime Paris ?"; },
      async (call) => { await call("plan_next"); await call("plan_close", { title: "C’est fini", text: "Aucune erreur pendant le voyage." }); return "C’est fait : ta boutique tourne à Francfort."; },
    ];
    window.prompts = [];
    window.claude = { use: async (name) => name !== "sample" ? { install: { state: async () => "available", request: async () => "installed" } } : async (input, o) => {
      window.prompts.push(input); await wait(500);
      const text = await answers.shift()(async (n, i = {}) => { const r = o.tools.find((t) => t.name === n).execute(i); await wait(250); return r; });
      for (let i = 20; i < text.length; i += 20) { o.onText({ text: text.slice(0, i), delta: "" }); await wait(20); }
      o.onText({ text, delta: "" });
      return { text, truncated: false, modelTierApplied: "complex" };
    } };`);
  await tab.goto(`file://${join(import.meta.dirname, "../out/app/index.html")}`);
  const heading = (t: string) => tab.getByRole("heading", { name: t }).waitFor({ timeout: 25_000 }), press = (t: string) => tab.getByRole("button", { name: t, exact: true }).click(), shot = async (n: string) => { await tab.waitForTimeout(1500); await tab.screenshot({ path: join(shots, `${tag}-${n}.png`) }); };
  await heading("Une boutique inventée");
  await tab.getByRole("button", { name: "Installer l’app" }).waitFor();
  await shot("1");
  await press("Pourquoi ma boutique est lente le week-end soir ?");
  await heading("La base sature");
  await tab.getByText("40 $ de plus").waitFor();
  await shot("2");
  await tab.getByRole("textbox").fill("Déplace ma boutique de Paris à Francfort");
  await tab.keyboard.press("Enter");
  await tab.getByText("Rien ne bouge avant").waitFor({ timeout: 25_000 });
  await shot("3");
  await press("Vas-y");
  await heading("La moitié passe");
  await shot("4");
  await heading("Supprimer Paris ?");
  await shot("5");
  await press("Supprimer Paris");
  await heading("C’est fini");
  await shot("6");
  // The person closes the app and comes back.
  await tab.reload();
  await tab.getByText("ta boutique tourne à Francfort").waitFor({ timeout: 25_000 });
  await press("Tout recommencer");
  await tab.locator(".btn.danger").click();
  await heading("Une boutique inventée");
  assert.equal(await tab.locator(".turn").count(), 0);
  await shot("7");
  const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(wide <= 0, "the page is wider than the window");
  assert.deepEqual(wrong, []);
  console.log("ok", tag);
} finally { await browser.close(); }
