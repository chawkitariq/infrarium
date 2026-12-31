// The app using programs that Claude chose, on this computer: gh is a stand-in, everything else is the real page. Claude's moves are written in advance. CHROMIUM=... node app/run-e2e.ts (PHONE=1, THEME=dark)
import assert from "node:assert/strict";
import { spawn, exec } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { chromium as Chromium } from "playwright";

const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: typeof Chromium };
const home = mkdtempSync(join(tmpdir(), "infrarium-run-")), bin = join(home, "bin"), shots = join(import.meta.dirname, "../out/shots"), log = join(home, "asked"), dark = process.env.THEME === "dark", phone = process.env.PHONE === "1", tag = `outils-${phone ? "tel" : "pc"}${dark ? "-nuit" : ""}`;
for (const d of [bin, shots]) mkdirSync(d, { recursive: true });
const pack = JSON.stringify({ name: "carnet", dependencies: { next: "15", pg: "8", "@aws-sdk/client-s3": "3" } });
writeFileSync(join(bin, "gh"), `#!/bin/sh
echo "gh $*" >> ${log}
case "$*" in
  "api user --jq .login") [ -f ${home}/signed ] && echo lea || { echo "gh auth login" >&2; exit 4; };;
  "auth login "*) echo "! First copy your one-time code: AB12-CD34" >&2; echo "Open this URL to continue in your web browser: https://github.com/login/device" >&2; sleep 4; touch ${home}/signed;;
  "repo list "*) echo '[{"nameWithOwner":"lea/carnet"}]';;
  "api repos/lea/carnet -H"*) echo '{"description":"Carnet de recettes","language":"TypeScript","private":true,"default_branch":"main"}';;
  "api repos/lea/carnet/git/trees"*) echo '{"tree":[{"path":"package.json","type":"blob","size":90},{"path":".env","type":"blob","size":9},{"path":"src/photos.ts","type":"blob","size":9}]}';;
  *contents/package.json*) echo '${pack}';;
  *contents/src/photos.ts*) echo 'const key = "SECRET"; const S3_SECRET_KEY = "SECRET-IN-CODE"; upload("photos");';;
  "repo delete"*) echo "deleted token=SECRET-OUT";;
  *) echo "unexpected $*" >&2; exit 1;;
esac
`); chmodSync(join(bin, "gh"), 0o755);
const env = { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin` }, browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1240, height: 780 }, locale: "fr-FR", colorScheme: dark ? "dark" : "light" }), tab = await context.newPage(), wrong: string[] = [];
  tab.on("console", (m) => m.type() === "error" && wrong.push(m.text())); tab.on("pageerror", (e) => wrong.push(e.message));
  await context.exposeFunction("pcExec", (c: string, o: object) => new Promise((done) => exec(c, { ...o, env }, (e, stdout, stderr) => done({ stdout: String(stdout), stderr: String(stderr), code: e ? (e.code ?? null) : 0, truncated: false }))));
  await context.exposeFunction("pcSpawn", (id: number, c: string, a: string[], o: object) => { const p = spawn(c, a, { ...o, env }), say = (w: string, x: unknown) => void tab.evaluate(([i, k, v]) => (window as unknown as { heard: (...x: unknown[]) => void }).heard(i, k, v), [id, w, x] as const).catch(() => undefined); p.stdout.on("data", (x) => say("out", String(x))); p.stderr.on("data", (x) => say("err", String(x))); p.on("close", (x) => say("close", x)); });
  await context.exposeFunction("pcFs", (how: string, p: string, t: string) => { if (how === "exists") return existsSync(p); if (how === "read") return readFileSync(p, "utf8"); if (how === "list") return existsSync(p) ? readdirSync(p, { withFileTypes: true }).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() })) : []; assert(p.startsWith(join(home, "Infrarium")), p); if (how === "mkdir") mkdirSync(p, { recursive: true }); else (how === "write" ? writeFileSync : appendFileSync)(p, t); });
  await context.addInitScript(`
    window.prompts = []; window.results = []; const kids = {}; let n = 0; window.heard = (i, k, v) => (kids[i]?.[k] ?? []).forEach((f) => f(v));
    const answers = [
      async (call) => { const seen = await call("computer_look"); if (!seen.includes("NOT signed in")) throw new Error(seen); await call("sign_in_offer", { provider: "github", name: "github" }); return "Il me faut ton GitHub. Appuie sur le bouton."; },
      async (call) => { await call("command_run", { program: "gh", args: ["repo", "list", "--limit", "100", "--json", "nameWithOwner"], why: "Trouver ton dépôt", effect: "rien" }); await call("repo_read", { repo: "lea/carnet" }); await call("repo_read", { repo: "lea/carnet", files: ["src/photos.ts", ".env"] });
        await call("infra_suggest", { title: "Ton carnet de recettes, à Paris", where: "AWS Paris", things: [{ name: "carnet.fr", kind: "domain", why: "l’adresse de ton site" }, { name: "site", kind: "function", why: "l’application Next.js, payée à l’usage" }, { name: "recettes", kind: "database", why: "les recettes, en PostgreSQL" }, { name: "photos", kind: "files", why: "les photos envoyées par tes visiteurs" }], links: [["carnet.fr", "site"], ["site", "recettes"], ["site", "photos"]], costs: [{ name: "base de données", month: 15 }, { name: "photos", month: 2.5 }], cost_note: "selon le nombre de photos", assumed: "Quelques centaines de visites par jour.", about: "lea/carnet", learned: "Next.js 15, PostgreSQL, photos sur S3" });
        return "Ton carnet a besoin de trois choses : l’application, une base PostgreSQL et un espace pour les photos. Combien de visiteurs attends-tu ?"; },
      async (call) => { await call("command_run", { program: "gh", args: ["repo", "delete", "lea/essai", "--yes"], why: "Supprimer le dépôt lea/essai, comme tu l’as demandé.", effect: "Le dépôt et tout son historique disparaissent de GitHub, sans retour possible." }); return "Vérifie la commande, puis appuie sur le bouton."; },
      async () => "C’est supprimé.",
    ];
    if (localStorage.part === "2") { window.allowed = "prompt"; answers.splice(0, 9,
      async (call) => { try { await call("computer_look"); } catch (e) { window.results.push(e.message); } return "Donne d’abord l’accès à ce PC."; }, async () => "Merci, je continue.",
      ...Array.from({ length: 10 }, () => async () => "Lance ceci : \`gh repo list\`\\n\\npuis cela : \`gh auth status\`\\n\\net enfin : \`gh repo view\`")); }
    const sample = async (input, o) => { const said = input.at(-1).content; window.prompts.push(said); await new Promise((r) => setTimeout(r, 200)); const text = await answers.shift()(async (n, i = {}) => { const r = String(await o.tools.find((t) => t.name === n).execute(i, { signal: new AbortController().signal })); window.results.push(r); return r; }, said); o.onText({ text, delta: text }); return { text, truncated: false, modelTierApplied: "complex" }; };
    const desktop = { install: { state: async () => "installed" }, window: { setOptions: async () => ({}) }, app: { dock: { setIcon: async () => ({}) } }, permissions: { state: async () => window.allowed ?? "granted", request: async () => ((window.allowed = "granted"), {}), manage: async () => {} },
      os: { info: async () => ({ platform: "linux", homedir: ${JSON.stringify(home)}, tmpdir: "/var/tmp", cpus: 4 }) },
      fs: { readFile: (p) => pcFs("read", p), exists: (p) => pcFs("exists", p), readdir: (p) => pcFs("list", p), mkdir: (p) => pcFs("mkdir", p), writeFile: (p, t) => pcFs("write", p, t), appendFile: (p, t) => pcFs("append", p, t) },
      childProcess: { exec: (c, o) => pcExec(c, o ?? {}), spawn: (c, a, o) => { const i = ++n, k = (kids[i] = { out: [], err: [], close: [], error: [] }); setTimeout(() => pcSpawn(i, c, a, o ?? {})); return { stdout: { on: (_, f) => k.out.push(f) }, stderr: { on: (_, f) => k.err.push(f) }, on: (e, f) => k[e].push(f), kill: async () => {} }; } } };
    window.claude = { use: async (name) => (name === "sample" ? sample : name === "desktop" ? desktop : null) };`);
  await tab.goto(`file://${join(import.meta.dirname, "../out/app/index.html")}`);
  const heading = (t: string) => tab.getByRole("heading", { name: t }).waitFor({ timeout: 30_000 }), press = (t: string) => tab.getByRole("button", { name: t, exact: true }).click(), shot = async (n: string) => { await tab.waitForTimeout(1500); await tab.screenshot({ path: join(shots, `${tag}-${n}.png`) }); }, say = async (t: string) => { await tab.getByRole("textbox").fill(t); await tab.keyboard.press("Enter"); };
  await heading("Tes vrais comptes");
  await say("Étudie mon dépôt carnet et propose-moi une infrastructure");
  await heading("Te connecter à GitHub");
  await tab.getByText("Appuie sur le bouton").waitFor();
  await press("Ouvrir la connexion"); await tab.getByText("AB12-CD34").waitFor(); await shot("1");
  assert.equal(await tab.getByRole("link", { name: "Ouvrir la page de GitHub" }).getAttribute("href"), "https://github.com/login/device");
  await heading("Ton carnet de recettes, à Paris"); await tab.getByText("Combien de visiteurs").waitFor(); await shot("2");
  await say("Supprime aussi le dépôt lea/essai"); await heading("Lancer cette commande ?"); await tab.getByText("Vérifie la commande").waitFor();
  await tab.getByText("gh repo delete lea/essai --yes").waitFor(); await tab.getByText("peut supprimer").waitFor(); await shot("3");
  assert(!readFileSync(log, "utf8").includes("repo delete"), "it ran before the button");
  const box = (await tab.getByRole("button", { name: "Lancer la commande" }).boundingBox())!, panel = (await tab.locator(".say").boundingBox())!; assert(box.y >= panel.y && box.y + box.height <= panel.y + panel.height + 1, "the button must be seen without scrolling");
  await press("Lancer la commande"); await tab.getByText("C’est supprimé.").waitFor(); await heading("Commande terminée"); await shot("4");
  assert.equal(readFileSync(log, "utf8").split("\n").filter((l) => l.includes("repo delete")).length, 1);
  assert(/"yes":"button"/.test(readFileSync(join(home, "Infrarium/historique.jsonl"), "utf8")));
  await press("Fermer"); await heading("Ton carnet de recettes, à Paris"); await press("Retirer la proposition"); await heading("Tes vrais comptes");
  // Without access, the button is where the person writes, and Claude goes on by itself.
  const first = JSON.stringify(await tab.evaluate(() => [(window as unknown as { prompts: string[] }).prompts, (window as unknown as { results: string[] }).results]));
  await tab.evaluate(() => { localStorage.setItem("part", "2"); }); await tab.reload(); await tab.getByText("n’a pas accès à ce PC").waitFor();
  await say("Lis mon dépôt"); await tab.getByText("Donne d’abord").waitFor(); await shot("5");
  await tab.locator(".gate button").click(); await tab.getByText("Merci, je continue.").waitFor(); assert.equal(await tab.locator(".gate").count(), 0);
  for (let i = 0; i < 10; i++) { await say(`encore ${i}`); await tab.waitForFunction((n) => document.querySelectorAll(".turn .copy").length >= n * 3 && !document.querySelector(".turn .doing"), i + 1); }
  // However long the conversation, the page itself never scrolls.
  const size = await tab.evaluate(() => { scrollTo(0, 9999); document.documentElement.scrollTop = 9999; return [document.documentElement.scrollHeight - innerHeight, scrollY, document.body.scrollHeight - innerHeight]; });
  assert.deepEqual(size, [0, 0, 0], "the page is longer than the window"); await shot("6");
  const all = first + JSON.stringify(await tab.evaluate(() => [(window as unknown as { prompts: string[] }).prompts, (window as unknown as { results: string[] }).results, { ...localStorage }]));
  assert(!/SECRET-|AB12/.test(all), "a secret came through"); assert(all.includes("Kept from you"));
  assert((await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "the page is wider than the window");
  assert.deepEqual(wrong, []); console.log("ok", tag);
} finally { await browser.close(); }
