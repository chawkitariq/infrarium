// The app reading accounts through the real aws and cf programs, which talk to stand-ins on this computer: moto for AWS, a few lines below for Cloudflare.
// Claude's moves are written in advance. AWS=<aws> CF=<cf>  TOFU=<tofu> RC=<its settings> MOTO=<bin of a Python environment with moto> CHROMIUM=... node app/real-e2e.ts
import assert from "node:assert/strict";
import { execFileSync, spawn, exec } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { chromium as Chromium } from "playwright";

const { AWS, CF, MOTO, TOFU, RC } = process.env as Record<string, string>;
const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: typeof Chromium };
const home = mkdtempSync(join(tmpdir(), "infrarium-real-")), bin = join(home, "bin"), shots = join(import.meta.dirname, "../out/shots"), log = join(home, "asked"), dark = process.env.THEME === "dark", phone = process.env.PHONE === "1", tag = `vrai-${phone ? "tel" : "pc"}${dark ? "-nuit" : ""}`;
for (const d of [bin, join(home, ".aws"), shots]) mkdirSync(d, { recursive: true });
const awsAt = "http://127.0.0.1:5123", cfAt = "http://127.0.0.1:5124", hex = (c: string) => c.repeat(32);

const moto = spawn(join(MOTO!, "moto_server"), ["-p", "5123"], { stdio: "ignore" });
for (let i = 0; i < 100 && !(await fetch(awsAt).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 200));
const lb = execFileSync(join(MOTO!, "python3"), [join(import.meta.dirname, "real-seed.py"), awsAt]).toString().trim();
const lists: Record<string, unknown[]> = {
  "/accounts": [{ id: hex("a"), name: "Quelqu-un-au-nom-long@exemple.fr's Account" }], "/zones": [{ id: hex("b"), name: "boutique.fr", status: "active" }],
  [`/zones/${hex("b")}/dns_records`]: [{ id: "1", type: "CNAME", name: "www.boutique.fr", content: lb, proxied: true }, { id: "2", type: "TXT", name: "boutique.fr", content: "SECRET-TXT" }, { id: "3", type: "CNAME", name: "docs.boutique.fr", content: "docs-abc.pages.dev" }],
  [`/accounts/${hex("a")}/pages/projects`]: [{ name: "docs", subdomain: "docs-abc.pages.dev", deployment_configs: { production: { env_vars: { K: { value: "SECRET-ENV" } } } } }],
  [`/accounts/${hex("a")}/workers/workers`]: [{ id: "w1", name: "panier", references: { domains: [{ hostname: "panier.boutique.fr", zone_id: hex("b") }] } }],
  [`/accounts/${hex("a")}/d1/database`]: [{ uuid: hex("d"), name: "paniers" }],
};
const asked: string[] = [], stub = createServer((q, r) => {
  const path = new URL(q.url!, cfAt).pathname; asked.push(`${q.method} ${path}`);
  r.setHeader("content-type", "application/json");
  if (path.endsWith("/tunnels") || path.endsWith("/cfd_tunnel")) { r.statusCode = 403; r.end(JSON.stringify({ success: false, errors: [{ code: 10000, message: "Authentication error SECRET-REASON" }], messages: [], result: null })); return; }
  if (path.includes("/versions/")) { r.end(JSON.stringify({ success: true, errors: [], messages: [], result: { id: "v1", bindings: [{ type: "d1", name: "DB", id: hex("d") }, { type: "plain_text", name: "K", text: "SECRET-BOUND" }] } })); return; }
  const list = lists[path] ?? [];
  r.end(JSON.stringify({ success: true, errors: [], messages: [], result: path.endsWith("/r2/buckets") ? { buckets: [{ name: "sauvegardes" }] } : list, result_info: { page: 1, per_page: 1000, count: list.length, total_count: list.length, total_pages: 1 } }));
}).listen(5124, "127.0.0.1");

const contact = [{ name: "sources/contact/index.mjs", text: "export const handler = async () => ({ statusCode: 200 });\n" }, { name: "contact.tf", text: `
data "archive_file" "contact" {
  type        = "zip"
  source_dir  = "\${path.module}/sources/contact"
  output_path = "\${path.module}/.paquets/contact.zip"
}
resource "aws_iam_role" "contact" {
  name               = "contact"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_lambda_function" "contact" {
  function_name    = "contact"
  role             = aws_iam_role.contact.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.contact.output_path
  source_code_hash = data.archive_file.contact.output_base64sha256
  environment {
    variables = { TABLE = aws_dynamodb_table.messages.name }
  }
}
resource "aws_dynamodb_table" "messages" {
  name         = "messages"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"
  attribute {
    name = "id"
    type = "S"
  }
}
resource "aws_apigatewayv2_api" "contact" {
  name          = "contact"
  protocol_type = "HTTP"
}
resource "aws_apigatewayv2_integration" "contact" {
  api_id                 = aws_apigatewayv2_api.contact.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.contact.invoke_arn
  payload_format_version = "2.0"
}
resource "aws_apigatewayv2_route" "contact" {
  api_id    = aws_apigatewayv2_api.contact.id
  route_key = "POST /"
  target    = "integrations/\${aws_apigatewayv2_integration.contact.id}"
}
` }];
const script = (name: string, text: string) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); };
// The root of another account, and a sign-in that has ended, which moto does not know.
script("aws", `#!/bin/sh\necho "aws $*" >> ${log}\ncase "$*" in\n  "login --profile ancien") exit 0;;\n  *"--profile ancien"*) echo "Error when retrieving token from sso: Token has expired SECRET-REASON" >&2; exit 255;;\n  *"--query Code.Location"*) echo '"https://awslambda-eu-west-3-tasks.s3.eu-west-3.amazonaws.com/a?X-Amz-Security-Token=IQoJ%2F&X-Amz-Credential=ASIAQWERTYUIOPASDFGH%2F2&X-Amz-Signature=whole"'; exit 0;;\n  *"get-caller-identity"*"--profile moi"*) echo '{"Account":"222222222222","Arn":"arn:aws:iam::222222222222:root"}'; exit 0;;\nesac\n${process.env.SLOW ? `sleep ${process.env.SLOW}\n` : ""}exec ${AWS} "$@"\n`);
script("tofu", `#!/bin/sh\necho "tofu $2" >> ${log}\nexec ${TOFU} "$@"\n`);
script("curl", `#!/bin/sh\necho "curl $*" >> ${log}\ncase "$*" in *Security-Token=IQoJ*ASIAQWERTYUIOPASDFGH*Signature=whole*) ;; *) echo "curl: (22) The requested URL returned error: 403" >&2; exit 22;; esac\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && echo zip > "$2"; shift; done\n`);
script("cf", `#!/bin/sh\necho "cf $*" >> ${log}\n[ -n "$CLOUDFLARE_API_TOKEN" ] && exit 9\n[ "$1 $2" = "auth list" ] && { echo '[{"name":"default","boundDirectories":[]}]'; exit 0; }\nn=$#; for a in "$@"; do shift; [ "$a" = --profile ] && { skip=1; continue; }; [ -n "$skip" ] && { skip=; continue; }; set -- "$@" "$a"; done\nCLOUDFLARE_API_TOKEN=test CLOUDFLARE_API_BASE_URL=${cfAt} exec ${CF} "$@"\n`);
writeFileSync(join(home, ".aws/config"), `[profile entreprise]\nregion = eu-west-3\nendpoint_url = ${awsAt}\n[profile moi]\nregion = eu-west-3\nendpoint_url = ${awsAt}\n[profile ancien]\nregion = eu-west-3\n`);
writeFileSync(join(home, ".aws/credentials"), "[entreprise]\naws_access_key_id = AKIASECRETSECRET0001\naws_secret_access_key = SECRET-KEY\n[moi]\naws_access_key_id = AKIASECRETSECRET0002\naws_secret_access_key = SECRET-KEY\n");
const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, CLOUDFLARE_API_TOKEN: "wrong", AWS_ACCESS_KEY_ID: "AKIAWRONG", TF_CLI_CONFIG_FILE: RC };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1240, height: 780 }, locale: "fr-FR", colorScheme: dark ? "dark" : "light" }), tab = await context.newPage(), wrong: string[] = [];
  tab.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
  tab.on("pageerror", (e) => wrong.push(e.message));
  // The computer, as the installed app would reach it.
  await context.exposeFunction("pcExec", (command: string, o: { cwd?: string; timeout?: number }) => new Promise((done) => exec(command, { ...o, env, maxBuffer: 1 << 26 }, (e, stdout, stderr) => done({ stdout, stderr, code: e ? (e.code ?? null) : 0, truncated: false }))));
  await context.exposeFunction("pcSpawn", (command: string, args: string[], o: object) => new Promise((done) => { const p = spawn(command, args, { ...o, env }); let out = "", err = ""; p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (err += c)); p.on("close", (code) => done([out, err, code])); }));
  await context.exposeFunction("pcRead", (p: string) => readFileSync(p, "utf8"));
  await context.exposeFunction("pcWrite", (how: string, p: string, t: string) => { assert(p.startsWith(join(home, "Infrarium")), `written elsewhere: ${p}`); if (how === "mkdir") mkdirSync(p, { recursive: true }); else if (how === "rm") rmSync(p, { force: true }); else (how === "write" ? writeFileSync : appendFileSync)(p, t); });
  await context.exposeFunction("pcList", (p: string) => readdirSync(p, { withFileTypes: true }).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() })));
  await context.exposeFunction("pcExists", (p: string) => existsSync(p));
  await context.addInitScript(`
    const wait = (n) => new Promise((r) => setTimeout(r, n));
    window.prompts = []; window.results = [];
    let allowed = sessionStorage.allowed ?? "prompt";
    const answers = [
      async (call) => { const seen = await call("computer_look"); const ids = [...seen.matchAll(/^(aws|cloudflare), sign-in "([^"]+)": opens account (\\w+)/gm)].filter((m, i, all) => all.findIndex((x) => x[3] === m[3]) === i);
        await Promise.all(ids.map((m) => call("account_read", { provider: m[1], account: m[3] }))); return "Je lis tes comptes, je reviens quand c’est fini."; },
      async (call) => "Tout est lu. Tes comptes sont là.",
      async (call, prompt) => { const id = /(t\\d+) server "boutique-1"/.exec(prompt)[1], db = /(t\\d+) database "commandes"/.exec(prompt)[1]; await call("thing_measure", { id }); await call("world_find", { words: "commandes" }); await call("world_show", { ids: [id, db], title: "Deux points à regarder", text: "Un accès ouvert à tous, et une base sans sauvegarde." }); return "Ta boutique tourne à Paris. Le serveur boutique-1 se laisse joindre de partout, et la base commandes n’a pas de sauvegarde. Sa page : https://eu-west-3.console.aws.amazon.com/ec2/home?region=eu-west-3#Instances . Pour t’y connecter : \`ssh boutique@exemple\`"; },
      async (call, prompt) => { const f = /(t\\d+) function "hello-world"/.exec(prompt)[1], a = /(t\\d+) api "hello-world"/.exec(prompt)[1]; await call("change_propose", { request: "supprime hello-world", understood: "Retirer un essai qui ne sert plus.", must_stay_true: "La boutique ne bouge pas.", assumed: "Personne n’utilise son adresse.", delete: [f, a] }); return "Voici ce qui partirait. Appuie sur le bouton si c’est bon."; },
      async () => "C’est supprimé, et vérifié. Une copie du code est sur ton PC.",
      async (call) => { await call("sign_in_offer", { provider: "aws", name: "ancien" }); return "Appuie sur le bouton pour te reconnecter."; },
      async () => "Te voilà connecté.",
      async (call) => { await call("code_read", { account: "123456789012" }); await call("code_propose", { account: "123456789012", request: "crée un formulaire de contact", understood: "Recevoir des messages depuis ton site, sans serveur à garder.", must_stay_true: "La boutique ne bouge pas.", assumed: "Quelques dizaines de messages par mois.", costs: [], cost_note: "payé à l’usage", files: ${JSON.stringify(contact)} }); return "Une adresse, une fonction et une table, à Paris. L’adresse sera ouverte à tous, comme il faut pour un formulaire."; },
      async () => "C’est en place, et vérifié.",
    ];
    const sample = async (input, o) => { window.prompts.push(input.at(-1).content); await wait(300); const text = await (answers.shift() ?? (async () => "Oui."))(async (n, i = {}) => { const r = await o.tools.find((t) => t.name === n).execute(i, { signal: new AbortController().signal }); window.results.push(String(r)); return String(r); }, input.at(-1).content); o.onText({ text, delta: text }); return { text, truncated: false, modelTierApplied: "complex" }; };
    const desktop = {
      install: { state: async () => "installed" }, window: { setOptions: async () => ({}) }, app: { dock: { setIcon: async () => ({}) } },
      permissions: { state: async () => allowed, request: async () => ((allowed = sessionStorage.allowed = "granted"), { "full-access": allowed }), manage: async () => {} },
      os: { info: async () => ({ platform: "linux", homedir: ${JSON.stringify(home)}, tmpdir: "/tmp", cpus: 8 }) },
      fs: { readFile: (p) => window.pcRead(p), exists: (p) => window.pcExists(p), readdir: (p) => window.pcList(p), rm: (p) => window.pcWrite("rm", p, ""), mkdir: (p) => window.pcWrite("mkdir", p, ""), writeFile: (p, t) => window.pcWrite("write", p, t), appendFile: (p, t) => window.pcWrite("append", p, t) },
      childProcess: { exec: (c, o) => window.pcExec(c, o ?? {}), spawn: (c, a, o) => { const on = {}, out = [], err = []; window.pcSpawn(c, a, o ?? {}).then(([x, y, code]) => { out.forEach((f) => f(x)); err.forEach((f) => f(y)); on.close?.(code); }); return { stdout: { on: (_, f) => out.push(f) }, stderr: { on: (_, f) => err.push(f) }, on: (n, f) => { on[n] = f; }, kill: async () => {} }; } },
    };
    window.claude = { use: async (name) => (name === "sample" ? sample : name === "desktop" ? desktop : null) };`);
  await tab.goto(`file://${join(import.meta.dirname, "../out/app/index.html")}`);
  const heading = (t: string) => tab.getByRole("heading", { name: t }).waitFor({ timeout: 240_000 }), press = (t: string) => tab.getByRole("button", { name: t, exact: true }).click(), shot = async (n: string) => { await tab.waitForTimeout(1800); await tab.screenshot({ path: join(shots, `${tag}-${n}.png`) }); };
  await heading("Tes vrais comptes");
  await shot("1");
  assert.equal(existsSync(log), false, "a command ran before the person allowed it");
  await press("Donner l’accès à ce PC");
  const start = Date.now();
  await press("Lire mes comptes");
  await tab.getByText(/Lecture en cours/).first().waitFor({ timeout: 60_000 });
  await shot("2");
  await tab.getByText(/Je lis tes comptes|Tout est lu/).first().waitFor({ timeout: 400_000 });
  await tab.waitForFunction(() => !document.querySelector(".turn .doing") && !document.body.innerText.includes("Lecture en cours"), undefined, { timeout: 400_000 });
  console.log(`read in ${Math.round((Date.now() - start) / 1000)} s, ${readFileSync(log, "utf8").trim().split("\n").length} commands`);
  await shot("3");
  await tab.getByRole("textbox").fill("Qu’est-ce qui mérite d’être regardé ?");
  await tab.keyboard.press("Enter");
  await heading("Deux points à regarder");
  await tab.getByText("n’a pas de sauvegarde").first().waitFor();
  await shot("4");
  // What Claude wrote is of use: the link opens, the command is copied, the name shows the thing.
  const said = tab.locator(".turn").last(), link = said.getByRole("link");
  assert.equal(await link.getAttribute("href"), "https://eu-west-3.console.aws.amazon.com/ec2/home?region=eu-west-3#Instances");
  await context.route("https://*.amazon.com/**", (r) => r.fulfill({ body: "console" }));
  const [opened] = await Promise.all([context.waitForEvent("page"), link.click()]); assert.match(opened.url(), /console\.aws/); await opened.close();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await said.getByRole("button", { name: /ssh boutique/ }).click(); assert.equal(await tab.evaluate(() => navigator.clipboard.readText()), "ssh boutique@exemple");
  await said.getByRole("button", { name: "boutique-1", exact: true }).click(); await heading("boutique-1");
  await shot("4b");
  const reads = /^aws \S+ (get|list|describe|head)-|^cf (auth list|(accounts|zones|dns records|workers|pages|r2 buckets|d1|kv namespaces|queues|tunnels) list|workers versions get)/;
  // Deleting: said in words, seen in the world, done by the button alone.
  const changes = () => readFileSync(log, "utf8").trim().split("\n").filter((l) => !reads.test(l));
  await tab.getByRole("textbox").fill("Supprime hello-world");
  await tab.keyboard.press("Enter");
  await heading("« supprime hello-world »");
  await tab.getByText("Appuie sur le bouton si c’est bon").waitFor();
  await shot("5");
  const box = (await tab.getByRole("button", { name: "Supprimer ces 2 éléments" }).boundingBox())!, panel = (await tab.locator(".say").boundingBox())!;
  assert(box.y >= panel.y && box.y + box.height <= panel.y + panel.height, "the button must be seen without scrolling");
  assert.deepEqual(changes(), [], "it changed something before the button");
  await press("Supprimer ces 2 éléments");
  await tab.getByText("Une copie du code est sur ton PC").waitFor({ timeout: 120_000 });
  await shot("6");
  assert.equal(await tab.locator(".tag:not(.place)", { hasText: "hello-world" }).count(), 0, "it is still in the world");
  assert.deepEqual(changes().map((l) => l.split(" ").slice(0, 3).join(" ")), ["aws apigatewayv2 delete-api", "curl -sSf --max-time", "aws lambda delete-function"]);
  const kept = readdirSync(join(home, "Infrarium"), { recursive: true }).map(String); console.log(kept.join(" | "));
  assert(["api.json", "fonction.json", "code.zip", "historique.jsonl"].every((f) => kept.some((k) => k.endsWith(f))), "a copy is missing");
  assert(!/SECRET/.test(kept.filter((k) => /json/.test(k)).map((k) => readFileSync(join(home, "Infrarium", k), "utf8")).join()), "a secret was written");
  await press("Fermer");
  await tab.getByRole("textbox").fill("Reconnecte l’ancien profil");
  await tab.keyboard.press("Enter");
  await heading("Te connecter à AWS");
  await shot("7");
  await press("Ouvrir la connexion");
  await tab.getByText("Te voilà connecté").waitFor({ timeout: 20_000 });
  assert.equal(changes().at(-1), "aws login --profile ancien");
  // Creating through code: OpenTofu looks, the world shows, the button applies.
  await tab.getByRole("textbox").fill("Crée un formulaire de contact");
  await tab.keyboard.press("Enter");
  await heading("« crée un formulaire de contact »");
  await tab.getByText("comme il faut pour un formulaire").waitFor();
  await shot("8");
  assert.deepEqual(changes().slice(-3), ["tofu init", "tofu plan", "tofu show"], "it applied something before the button");
  await press("Appliquer ces 6 changements");
  await tab.getByText("C’est en place, et vérifié").waitFor({ timeout: 180_000 });
  await tab.getByText("Vérifié : la réalité correspond au code.").waitFor();
  assert.deepEqual(changes().slice(-3), ["tofu apply", "tofu plan", "tofu show"]);
  await tab.waitForFunction(() => !document.body.innerText.includes("Lecture en cours"), undefined, { timeout: 200_000 });
  await tab.waitForTimeout(15_000);
  await shot("9");
  await press("Fermer");
  const all = JSON.stringify(await tab.evaluate(() => [(window as unknown as { prompts: string[] }).prompts, (window as unknown as { results: string[] }).results, { ...localStorage }, document.body.innerText]));
  writeFileSync(join(home, "seen.json"), JSON.stringify(JSON.parse(all), null, 1));
  console.log(home);
  assert(!/SECRET|AKIA/.test(all), "a secret came through");
  assert(asked.every((a) => a.startsWith("GET ")), "Cloudflare was asked to change something");
  // Closed and opened again: the world is still there, with its age.
  writeFileSync(log, "");
  await tab.reload();
  await tab.getByText("Vrais comptes").waitFor({ timeout: 20_000 });
  await tab.getByRole("button", { name: "Relire" }).first().waitFor();
  assert.equal(readFileSync(log, "utf8"), "", "it read again by itself");
  await press("Boutique inventée");
  await heading("Une boutique inventée");
  assert((await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "the page is wider than the window");
  assert.deepEqual(wrong, []);
  console.log("ok", tag);
} finally { await browser.close(); moto.kill(); stub.close(); stub.closeAllConnections(); }
