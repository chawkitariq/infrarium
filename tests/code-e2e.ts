// Creating and changing through code, with the real OpenTofu and its real provider for AWS, against a local emulator. No screen, no account.
// AWS=<aws> TOFU=<tofu> RC=<settings of OpenTofu, with a local copy of the providers> MOTO=<bin with moto> node app/live.js app/code-e2e.ts
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, promises as fs, readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openPc } from "../src/pc";
import { accounts } from "../src/rooms";
import { approve } from "../src/change";
import { wordsIn } from "../src/words";

const { AWS, TOFU, RC, MOTO } = process.env as Record<string, string>, home = mkdtempSync(join(tmpdir(), "infrarium-code-")), at = "http://127.0.0.1:5125", bin = join(home, "bin");
for (const d of [bin, join(home, ".aws")]) mkdirSync(d); symlinkSync(AWS!, join(bin, "aws")); symlinkSync(TOFU!, join(bin, "tofu"));
writeFileSync(join(home, ".aws/config"), `[profile atelier]\nregion = eu-west-3\nendpoint_url = ${at}\n`);
writeFileSync(join(home, ".aws/credentials"), "[atelier]\naws_access_key_id = AKIAIOSFODNN7EXAMPLE\naws_secret_access_key = SECRET-KEY\n");
const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, TF_CLI_CONFIG_FILE: RC, AWS_ACCESS_KEY_ID: "AKIAWRONG", AWS_SECRET_ACCESS_KEY: "wrong" };
const moto = spawn(join(MOTO!, "moto_server"), ["-p", "5125"], { stdio: "ignore" });
for (let i = 0; i < 100 && !(await fetch(at).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 200));
execFileSync(join(MOTO!, "python3"), [join(import.meta.dirname, "real-seed.py"), at]);
const go = (c: string, a: string[], o: object) => { const p = spawn(c, a, { ...o, env }); return { stdout: { on: (_: string, f: (x: string) => void) => p.stdout!.on("data", (x) => f(String(x))) }, stderr: { on: (_: string, f: (x: string) => void) => p.stderr!.on("data", (x) => f(String(x))) }, on: (n: string, f: (x: number) => void) => p.on(n, f as () => void), kill: async () => p.kill() }; };
const desk = {
  os: { info: async () => ({ platform: "linux", homedir: home, tmpdir: home, cpus: 4 }) }, childProcess: { spawn: go, exec: (c: string, o: object) => new Promise((done) => { const p = go(c, [], { ...o, shell: true }); let stdout = ""; p.stdout.on("", (x) => (stdout += x)); p.on("close", (code) => done({ stdout, stderr: "", code, truncated: false })); }) },
  fs: { readFile: (p: string) => fs.readFile(p, "utf8"), writeFile: fs.writeFile, appendFile: fs.appendFile, rm: fs.rm, mkdir: fs.mkdir, exists: async (p: string) => existsSync(p), readdir: async (p: string) => (await fs.readdir(p, { withFileTypes: true })).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() })) },
} as unknown as Desktop;
try {
  const pc = await openPc(desk), { real, room } = accounts(async () => pc, wordsIn("fr"), () => {});
  const key = async (name: string, i: object) => String(await room.tools().find((t) => t.name === name)!.run(i as Record<string, unknown>)), said = { account: "123456789012", request: "x", understood: "x", must_stay_true: "x", assumed: "x", costs: [], cost_note: "usage" }, clock = (n: string, t: number) => console.log(n, `${Math.round((Date.now() - t) / 1000)} s`);
  let t = Date.now();
  await key("computer_look", {}); await (await real.read("aws", "123456789012")).done; clock("read", t);
  const button = async () => { const c = await approve(real, real.state.change!.seq, () => {}); console.log(room.describe().split("\n").filter((l) => /Change through|^ {2}(\d|and|TO|Check|App|Trouble)/.test(l)).join("\n")); const t = Date.now(); for (let i = 0; i < 100 && !real.busy.length; i++) await new Promise((r) => setTimeout(r, 50)); await Promise.all(real.busy.map((j) => j.done)); clock("read again", t); return c; };
  // 1. A new function behind an address.
  const files = [{ name: "sources/bonjour/index.mjs", text: "export const handler = async () => ({ statusCode: 200, body: 'bonjour' });\n" }, { name: "services.tf", text: `
locals { tags = { Raison = "essai" } }
data "archive_file" "bonjour" {
  type        = "zip"
  source_dir  = "\${path.module}/sources/bonjour"
  output_path = "\${path.module}/.paquets/bonjour.zip"
}
resource "aws_iam_role" "bonjour" {
  name               = "bonjour"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
}
resource "aws_lambda_function" "bonjour" {
  function_name    = "bonjour"
  role             = aws_iam_role.bonjour.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.bonjour.output_path
  source_code_hash = data.archive_file.bonjour.output_base64sha256
  tags             = local.tags
}
resource "aws_apigatewayv2_api" "bonjour" {
  name          = "bonjour"
  protocol_type = "HTTP"
}
resource "aws_apigatewayv2_integration" "bonjour" {
  api_id                 = aws_apigatewayv2_api.bonjour.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.bonjour.invoke_arn
  payload_format_version = "2.0"
}
resource "aws_apigatewayv2_route" "bonjour" {
  api_id    = aws_apigatewayv2_api.bonjour.id
  route_key = "GET /"
  target    = "integrations/\${aws_apigatewayv2_integration.bonjour.id}"
}
resource "aws_sqs_queue" "suite" { name = "suite" }
` }];
  t = Date.now(); console.log(await key("code_propose", { ...said, files })); clock("proposed", t);
  assert.equal(existsSync(join(home, "Infrarium/code/aws-123456789012/services.tf")), false, "the folder holds code that nobody approved");
  assert.match(room.describe(), /can be called by anyone/);
  assert.equal((await button()).state, "done"); assert.equal(real.state.change!.coded!.same, true);
  assert.match(room.describe(), /api "bonjour".*sends to/);
  // 2. A change, and a refused loss of data.
  const now = (await key("code_read", { account: "123456789012" }));
  assert.match(now, /aws_lambda_function/); assert.match(now, /infrarium|services/);
  await key("code_propose", { ...said, files: [{ name: "services.tf", text: files[1]!.text.replace('handler          = "index.handler"', 'handler          = "index.handler"\n  memory_size      = 256') }] });
  assert.deepEqual(real.state.change!.acts.map((a) => [a.op, a.name, a.fields]), [["edit", "bonjour", ["memory_size 128 → 256"]]]);
  await button(); assert.equal(real.state.change!.coded!.same, true);
  // 3. What exists goes into code, with a change at once. Its secret stays where it is.
  const id = (w: string) => new RegExp(`(t\\d+) ${w}`).exec(room.describe())![1]!, made = await key("code_existing", { ids: [id('function "hello-world"'), id('table "paniers"')] });
  console.log(made); assert(!/SECRET/.test(made));
  const tf = made.replace("timeout ", "description = \"essai\"\n  timeout ");
  console.log(await key("code_propose", { ...said, files: [{ name: "existant.tf", text: tf }] }));
  await button(); console.log(real.state.change!.coded!.same, real.state.change!.coded!.trouble);
  // 4. Code never destroys data, and what was refused never takes the place of what the person sees.
  await key("code_propose", { ...said, files: [{ name: "autre.tf", text: 'resource "aws_sqs_queue" "autre" {\n  name = "autre"\n}\n' }] });
  await assert.rejects(key("code_propose", { ...said, files: [{ name: "existant.tf", text: "" }] }), /holds data/);
  await assert.rejects(key("code_propose", { ...said, files: [{ name: "x.tf", text: 'resource "aws_sqs_queue" "x" {\n  nam = "a"\n}' }] }), /Unsupported argument/);
  await button(); assert.equal(real.state.change!.state, "done"); assert.match(room.describe(), /table "paniers"/); assert.match(room.describe(), /queue "autre"/);
  const at2 = readFileSync(join(home, "Infrarium/code/aws-123456789012/existant.tf"), "utf8"); assert.equal(at2, tf);
  // 5. A text that AWS refuses is caught before the button, and a cost of 0 where something is always paid too.
  const disk = (more: string) => [{ name: "arret.tf", text: `resource "aws_ebs_volume" "donnees" {\n  availability_zone = "eu-west-3a"\n  size = 8\n  tags = { Name = "site-donnees", Raison = "${more}" }\n}\nresource "aws_sqs_queue" "file" { name = "file-arret" }\nresource "aws_iam_role_policy_attachment" "casse" {\n  role       = "role-qui-n-existe-pas"\n  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"\n  depends_on = [aws_ebs_volume.donnees, aws_sqs_queue.file]\n}\n` }], paid = { ...said, costs: [{ name: "disque", month: 0.8 }], reached_from: [[id('table "paniers"'), "site-donnees"]] };
  await assert.rejects(key("code_propose", { ...paid, files: disk("données, à garder") }), /tag Raison.*","/);
  await assert.rejects(key("code_propose", { ...paid, costs: [], files: disk("données à garder") }), /cannot be 0/);
  // 6. A creation that stops: what it made is known, exactly, and can be undone, an empty disk included. Nothing else goes.
  await key("code_propose", { ...paid, files: disk("données à garder") });
  assert(real.state.change!.coded!.links.some(([f, t]) => f.includes("/table/") && t === "new/aws_ebs_volume.donnees"));
  assert.equal((await button()).state, "failed");
  assert.deepEqual(real.state.stopped!.made!.map((m) => [m.name, m.paid]).sort(), [["file-arret", false], ["site-donnees", true]]);
  assert.match(room.describe(), /STOPPED CREATION.*It MADE these 2.*PAID from now on, even unused: site-donnees/);
  // As the version before this one left it.
  const kept = JSON.parse(JSON.stringify(real.state)); delete kept.stopped; kept.change.state = "dropped"; room.load(kept);
  assert.match(room.describe(), /NOT KNOWN/); console.log(await key("code_state", { account: "123456789012" })); assert.equal(real.state.stopped!.made!.length, 2);
  await key("code_undo", { account: "123456789012", request: "annule", understood: "x", must_stay_true: "x", assumed: "x" });
  assert.deepEqual(real.state.change!.acts.map((a) => [a.op, a.name]).sort(), [["remove", "file-arret"], ["remove", "site-donnees"]]);
  assert.equal((await button()).state, "done"); assert.equal(real.state.stopped, undefined); assert.match(room.describe(), /queue "autre"/); assert(!real.state.accounts[0]!.reading.items.some((i) => i.name === "file-arret"));
  assert(!/SECRET/.test(JSON.stringify(real.state)), "a secret came through");
  console.log(execFileSync("find", [join(home, "Infrarium"), "-not", "-path", "*/.terraform/*", "-type", "f"]).toString()); console.log("ok");
} finally { moto.kill(); }
