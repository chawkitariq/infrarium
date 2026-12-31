import { describe, expect, it } from "vitest";
import * as aws from "../src/aws";
import { item, nothing } from "../src/items";
import { clean, headings, openPc, SAFE, type Answer, type Pc } from "../src/pc";
import { draw, GONE, keep, type Account } from "../src/real";
import { accounts } from "../src/rooms";
import { Talk } from "../src/talk";
import { approve } from "../src/change";
import { acts, mask, refuse } from "../src/code";
import { pieces } from "../src/Rich";
import { ACTIONS, DETAILS } from "../src/remove";
import { langOf, wordsIn } from "../src/words";

const W = wordsIn("fr"), ok = (v: unknown): Answer => ({ out: JSON.stringify(v), err: "", ok: true }), no = (err: string): Answer => ({ out: "", err, ok: false });
/** A computer with two keys to one account and the root of another. */
function fake(more: (line: string) => Answer | undefined | Promise<Answer | undefined> = () => undefined) {
  const asked: string[] = [];
  const files: Record<string, string> = {};
  const pc: Pc = {
    run: async (p, a) => (p === "aws" ? pc.aws(a) : no("missing")), found: async (l) => l.filter((x) => x === "gh" || x === "aws" || x === "winget"), github: async () => undefined, githubLogin: async () => true,
    read: async (p) => files[p.join("/")], write: async (p, t) => { files[p.join("/")] = t; }, erase: async (p) => { delete files[p.join("/")]; }, list: async () => [], tofu: async () => no("missing"), install: async () => true, show: async () => {}, login: async () => true, save: async (p, t) => { files[p.join("/")] = t; return p.join("/"); }, add: async (p, l) => { files[p.join("/")] = (files[p.join("/")] ?? "") + l + "\n"; }, place: async (p) => p.join("/"), download: async (_, to) => { files[to] = "zip"; },
    wide: 4, has: async (t) => t === "aws", cf: async () => no("missing"), profiles: async () => new Map([["chef", "eu-west-3"], ["lea", "eu-west-3"], ["moi", "eu-west-3"]]),
    aws: async (args) => {
      const line = args.join(" "), profile = args[args.indexOf("--profile") + 1]; asked.push(line);
      const x = await more(line);
      if (x) return x;
      if (line.startsWith("sts")) return ok(profile === "moi" ? { Account: "222222222222", Arn: "arn:aws:iam::222222222222:root" } : { Account: "111111111111", Arn: `arn:aws:iam::111111111111:${profile === "chef" ? "root" : "user/lea"}` });
      if (line.startsWith("ec2 describe-regions")) return ok(["eu-west-3", "us-east-1"]);
      if (line.startsWith("ec2 describe-network-interfaces")) return ok(line.includes("eu-west-3") ? 3 : 0);
      if (line.startsWith("ec2 describe-instances")) return ok([{ ID: "i-1", Size: "t3.small", Net: "vpc-1", Groups: ["sg-1"], IP: "52.1.1.1", State: "running", Name: "web sk-abcdefghijklmnop" }]);
      if (line.startsWith("ec2 describe-security-groups")) return ok([{ ID: "sg-1", Net: "vpc-1", In: [{ From: 22, To: 22, V4: ["0.0.0.0/0"], V6: [], Groups: [] }] }, { ID: "sg-2", Net: "vpc-1", In: [{ From: 5432, To: 5432, V4: [], V6: [], Groups: ["sg-1"] }] }]);
      if (line.startsWith("rds")) return ok([{ ID: "db", ARN: "arn:db", Engine: "postgres", Version: "16", Size: "s", Storage: 20, Copy: false, Public: true, Backups: 0, Net: "vpc-1", Groups: ["sg-2"], DNS: "db.x", State: "available" }]);
      return ok([]);
    },
  };
  return { pc, asked, files };
}
const account = (over: Partial<Account>): Account => ({ provider: "aws", id: "1", name: "a", key: "k", root: false, reading: nothing(), readAt: 1, ...over });

describe("the door to the computer", () => {
  it("only knows questions that read", () => {
    for (const q of Object.keys(aws.QUESTIONS)) expect(q).toMatch(/^[\w-]+ (get|list|describe)-/);
    expect(Object.keys(aws.QUESTIONS).join(" ")).not.toMatch(/secret|parameter|password|token|get-object|configuration|user-data/);
    for (const bad of ["a b", "a&b", 'a"b', "a%b%", "a|b", "`a`", "$(a)", "a;b", "a\nb", ""]) expect(SAFE.test(bad), bad).toBe(false);
  });
  it("keeps names and regions from the files of AWS, never a key", () => {
    const m = new Map<string, string>();
    headings("[default]\nregion=eu-west-3\n[profile 'mon équipe']\r\nregion = us-east-1\r\n[sso-session x]\nsso_region = y\n", true, m);
    headings("[lea]\naws_secret_access_key = abc\n", false, m);
    expect([...m]).toEqual([["default", "eu-west-3"], ["mon équipe", "us-east-1"], ["lea", ""]]);
  });
  it("hides what looks like a key", () => {
    expect(clean("db AKIAABCDEFGHIJKLMNOP x")).toBe("db [masqué] x");
    expect(clean("https://bob:hunter2@host/x token=abc123")).toBe("https://[masqué]@host/x token=[masqué]");
    expect(clean("arn:aws:elasticloadbalancing:eu-west-3:111111111111:loadbalancer/app/front/50dc6c495c0c9188")).toMatch(/50dc6c495c0c9188$/);
  });
  it("finds the tools of Windows, and never lets a name reach the shell", async () => {
    const lines: string[] = [], spawned: [string, string[]][] = [];
    const d = { os: { info: async () => ({ platform: "win32", homedir: "C:\\Users\\Léa B", tmpdir: "C:\\Temp", cpus: 8 }) }, fs: { exists: async (p: string) => !p.includes("moved"), readFile: async () => "" },
      childProcess: { exec: async (c: string) => { lines.push(c); return { stdout: c === "where aws" ? "C:\\moved\\aws.exe\r\n" : c === "where cf" ? "C:\\Users\\Léa B\\npm\\cf\r\nC:\\Users\\Léa B\\npm\\cf.cmd\r\n" : "[]", stderr: "", code: 0, truncated: false }; },
        spawn: (c: string, a: string[]) => { spawned.push([c, a]); return { stdout: { on: () => {} }, stderr: { on: () => {} }, on: (e: string, f: (n: number) => void) => { if (e === "close") setTimeout(() => f(0)); }, kill: async () => {} }; } } } as unknown as Desktop;
    const pc = await openPc(d);
    await pc.aws(["sts", "get-caller-identity", "--query", "a|b && 'c'"]);
    expect(spawned[0]![0]).toBe("C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe");
    expect(spawned[0]![1]).toContain("a|b && 'c'");
    await pc.cf(["zones", "list"], "a".repeat(32));
    expect(lines.at(-1)).toBe(`set "CLOUDFLARE_API_TOKEN=" & set "CLOUDFLARE_ACCOUNT_ID=${"a".repeat(32)}" & set "NO_COLOR=1" & set "CI=true" & "C:\\Users\\Léa B\\npm\\cf.cmd" zones list`);
    await expect(pc.cf(["zones", "list", "x&calc"])).rejects.toThrow();
  });
});

describe("the real accounts", () => {
  const room = (pc: Pc, sample: () => Promise<Sample | null> = async () => null) => { const r = accounts(async () => pc, W, () => talk.tell()), talk = new Talk(sample, undefined, r.room); return { ...r, talk }; };
  it("reads with the key that may do less, and draws who reaches whom", async () => {
    const { pc, asked } = fake(), { real } = room(pc);
    await (await real.read("aws", "111111111111")).done;
    expect(real.state.accounts[0]).toMatchObject({ key: "lea", root: false, keys: ["lea", "chef"], trouble: undefined });
    expect(asked.some((l) => l.startsWith("rds") && l.includes("us-east-1"))).toBe(false);
    const d = draw(real.state.accounts, W), [web, db] = ["server", "database"].map((w) => [...d.seen.values()].find((s) => s.item.what === w)!);
    expect(web!.item.name).toBe("web [masqué]");
    expect([web!.alerts, db!.alerts]).toEqual([["open"], ["nobackup"]]); // its firewall lets nobody in from outside
    expect(web!.to).toEqual([{ id: db!.id, how: "reaches" }]);
  });
  it("says what it could not read, and keeps what it knew", async () => {
    let refuse = false;
    const { pc } = fake((l) => (refuse && /^(rds|ec2 describe-instances)/.test(l) ? no("An error occurred (AccessDenied) SECRET") : undefined)), { real, room: r } = room(pc);
    await (await real.read("aws", "222222222222")).done;
    refuse = true;
    await (await real.read("aws", "222222222222")).done;
    expect(real.state.accounts[0]!.reading.items.map((i) => i.what)).toEqual(expect.arrayContaining(["server", "database"]));
    expect(r.describe()).toMatch(/Not read, so unknown:\n {2}- .*this sign-in may not read it/);
    expect(r.describe()).toContain("ROOT");
    expect(r.describe()).not.toContain("SECRET");
  });
  it("does not take a removal for a silence, nor a silence for a removal", () => {
    const old = { ...nothing(), items: [item("a", "server", "a", "eu"), item("b", "files", "b", "eu")] };
    expect(keep(old, nothing()).items).toEqual([]);
    expect(keep(old, { ...nothing(), lacks: [{ topic: "server", region: "eu", why: "" }] }).items.map((i) => i.id)).toEqual(["a"]);
  });
  it("stops at a sign-in that ended, without erasing the world", async () => {
    let ended = false;
    const { pc } = fake(() => (ended ? no("Error when retrieving token from sso: Token has expired") : undefined)), { real } = room(pc);
    await (await real.read("aws", "222222222222")).done;
    ended = true;
    await (await real.read("aws", "222222222222")).done;
    expect(real.state.accounts[0]).toMatchObject({ trouble: "the sign-in has ended or was refused", reading: { items: { length: 2 } } });
  });
  it("carries a reading longer than one answer of Claude, and calls it back once", async () => {
    let open = () => {}; const gate = new Promise<void>((r) => { open = r; }), prompts: string[] = [];
    const { pc } = fake(async (l) => { if (l.startsWith("rds")) await gate; return undefined; });
    const sample = async (): Promise<Sample> => async (input, o) => {
      prompts.push(input.at(-1)!.content);
      if (prompts.length > 1) return { text: "Voilà.", truncated: false };
      const c = new AbortController(); setTimeout(() => c.abort(), 50); // as when an answer has lasted too long
      const said = await o!.tools!.find((t) => t.name === "account_read")!.execute({ provider: "aws", account: "222222222222" }, { signal: c.signal });
      expect(said).toMatch(/being read, .*goes on alone/);
      setTimeout(open, 50);
      return { text: "Je lis.", truncated: false };
    };
    const { talk } = room(pc, sample);
    await talk.send("Montre-moi tout");
    expect(talk.turns.map((t) => t.text)).toEqual(["Montre-moi tout", "Je lis.", "Voilà."]);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toMatch(/database "db"[\s\S]*Message automatique/);
  });
  it("stays readable for Claude with a very large account", () => {
    const { real, room: r } = room(fake().pc);
    real.state = { accounts: [account({ reading: { ...nothing(), items: Array.from({ length: 5000 }, (_, n) => item(`f${n}`, "function", `fonction-${n}`, "eu-west-3")) } })] };
    expect(r.describe().length).toBeLessThan(80_000);
    expect(r.describe()).toMatch(/more things are not listed/);
    for (const t of r.tools()) { expect(t.description.length).toBeLessThan(1024); expect(JSON.stringify(t.inputSchema).length).toBeLessThan(4096); }
  });
});

/** As AWS gives it: parts of it look like keys, and it only works whole. */
const SIGNED = "https://awslambda-eu-west-3-tasks.s3.eu-west-3.amazonaws.com/snapshots/1/hello?versionId=a&X-Amz-Security-Token=IQoJb3JpZ2luX2VjEXAMPLE%2F%2F&X-Amz-Credential=ASIAQWERTYUIOPASDFGH%2F20261230%2Feu-west-3&X-Amz-Signature=abc";
describe("deleting", () => {
  /** A small account with an API that calls a function. `trouble` answers in its place when it wants to. */
  const small = async (trouble: (l: string) => Answer | undefined = () => undefined) => {
    const there = new Set(["function", "api"]), done: string[] = [], gone = no("An error occurred (ResourceNotFoundException) when calling: not found");
    const f = fake((l) => {
      const t = trouble(l); if (t) return t;
      if (/^\S+ (delete|create|terminate|release)-/.test(l)) { done.push(l); there.delete(l.includes("lambda") ? "function" : "api"); return ok(null); }
      if (l.startsWith("lambda list-functions")) return ok(there.has("function") && l.includes("eu-west-3") ? [{ ARN: "arn:aws:lambda:eu-west-3:111111111111:function:hello", Name: "hello", Memory: 128 }] : []);
      if (l.includes("--query Code.Location")) return ok(SIGNED);
      if (l.startsWith("lambda get-function ")) return there.has("function") ? ok({ Configuration: { FunctionName: "hello", PackageType: "Zip", VariableNames: ["KEY"] } }) : gone;
      if (l.startsWith("lambda get-policy")) return gone;
      if (l.startsWith("apigatewayv2 get-apis")) return ok(there.has("api") && l.includes("eu-west-3") ? [{ ID: "abc", Name: "hello", Address: "https://abc.execute-api" }] : []);
      if (l.startsWith("apigatewayv2 get-integrations")) return ok(l.includes("IntegrationId:") ? [{ IntegrationId: "1" }] : ["arn:aws:lambda:eu-west-3:111111111111:function:hello"]);
      if (l.startsWith("apigatewayv2 get-routes")) return ok(l.includes("RouteKey:") ? [{ RouteKey: "ANY /" }] : ["NONE"]);
      if (l.startsWith("apigatewayv2 get-api ")) return there.has("api") ? ok({ Name: "hello" }) : gone;
      return undefined;
    });
    const r = accounts(async () => f.pc, W, () => {}), { real } = r;
    (real as unknown as { pause: unknown }).pause = async () => {};
    await (await real.read("aws", "111111111111")).done;
    const tool = async (name: string, i: Record<string, unknown> = {}) => String(await r.room.tools().find((t) => t.name === name)!.run(i)), id = (what: string) => new RegExp(`(t\\d+) ${what} `).exec(r.room.describe())![1]!;
    const offer = (...what: string[]) => tool("change_propose", { request: "supprime hello", understood: "un essai", must_stay_true: "le reste", assumed: "plus utile", delete: what.map(id) });
    return { ...f, real, room: r.room, tool, offer, done, id };
  };
  it("sees that an API is open to anyone, and what it calls", async () => {
    const { room } = await small();
    expect(room.describe()).toMatch(/api "hello", access public 1\/1.*sends to t\d+/);
  });
  it("changes nothing until the button, then keeps a copy, removes and checks, the caller first", async () => {
    const { real, offer, done, files, asked } = await small();
    expect(await offer("function", "api")).toContain("Nothing was done");
    expect(done).toEqual([]);
    asked.length = 0;
    const c = await approve(real, real.state.change!.seq, () => {});
    expect(c).toMatchObject({ state: "done", acts: [{ what: "api", state: "done" }, { what: "function", state: "done" }] });
    expect(done.map((l) => l.split(" ").slice(0, 2).join(" "))).toEqual(["apigatewayv2 delete-api", "lambda delete-function"]);
    expect(Object.keys(files).filter((f) => f !== "historique.jsonl").map((f) => f.split("/").at(-1))).toEqual(["api.json", "fonction.json", "code.zip"]);
    expect(files["historique.jsonl"]!.split("\n")[0]).toContain('"yes":"button"');
    expect(asked.findIndex((l) => l.startsWith("lambda get-function "))).toBeLessThan(asked.findIndex((l) => l.startsWith("lambda delete")));
    expect(real.state.accounts[0]!.reading.items.some((i) => i.what === "function" || i.what === "api")).toBe(false);
    await expect(approve(real, c.seq, () => {})).rejects.toThrow(); // never twice
    expect(done).toHaveLength(2);
  });
  it("uses the signed address of the code as it is, and keeps it nowhere", async () => {
    const { real, offer, pc, files, room } = await small(), got: string[] = []; pc.download = async (u) => { got.push(u); };
    await offer("function"); expect((await approve(real, real.state.change!.seq, () => {})).state).toBe("done");
    expect(got).toEqual([SIGNED]); expect(JSON.stringify([real.state, files, room.describe()])).not.toMatch(/X-Amz|ASIA/);
  });
  it("takes what is gone out of the world at once, even when a list still names it or a reading was under way", async () => {
    const late = ok([{ ID: "abc", Name: "hello", Address: "https://abc.execute-api" }]);
    let lag = false, hold: Promise<void> | undefined;
    const { real, offer, id, tool } = await small((l) => (lag && l.startsWith("apigatewayv2 get-apis") && l.includes("eu-west-3") ? late : undefined));
    const has = (w: string) => draw(real.state.accounts, W, real.state.change).things.some((t) => t.id.includes(`/${w}/`));
    expect(has("api")).toBe(true); expect(id("api")).toBeTruthy();
    await offer("api"); lag = true;
    const seen: boolean[] = []; await approve(real, real.state.change!.seq, () => { if (real.state.change!.acts[0]!.state === "done") seen.push(has("api")); });
    expect(seen.length).toBeGreaterThan(0); expect(seen).not.toContain(true);
    await (await real.read("aws", "111111111111")).done; expect(has("api")).toBe(false);
    hold = (await real.read("aws", "111111111111", ["eu-west-3"])).done; expect(has("api")).toBe(false); await hold; expect(has("api")).toBe(false);
    // Long after, the list is right: somebody made it again.
    real.state.gone![0]!.at -= GONE; await (await real.read("aws", "111111111111")).done; expect(has("api")).toBe(true);
    expect(await tool("computer_look")).toBeTruthy();
  });
  it("says at which step it failed, in the words of AWS, without a secret", async () => {
    const { real, offer, room, files } = await small((l) => (l.startsWith("lambda delete-function") ? no("An error occurred (ResourceConflictException) when calling the DeleteFunction operation: The function is in use. token=SECRET https://x.fr/a?X-Amz-Signature=SECRET") : undefined));
    await offer("function"); await approve(real, real.state.change!.seq, () => {});
    expect(room.describe()).toMatch(/FAILED when asking for the removal.*ResourceConflictException.*The function is in use/);
    expect(files["historique.jsonl"]).toContain("ResourceConflictException"); expect(JSON.stringify([real.state, files, room.describe()])).not.toContain("SECRET");
  });
  it("two clicks run it once", async () => {
    const { real, offer, done } = await small(); await offer("api");
    const n = real.state.change!.seq, got = await Promise.allSettled([approve(real, n, () => {}), approve(real, n, () => {})]);
    expect(got.map((g) => g.status)).toEqual(["fulfilled", "rejected"]); expect(done).toHaveLength(1);
  });
  it("removes nothing when the copy fails, and stops there", async () => {
    const { real, offer, done, pc } = await small(); await offer("api", "function");
    pc.save = async () => { throw new Error("disk full"); };
    expect(await approve(real, real.state.change!.seq, () => {})).toMatchObject({ state: "failed", acts: [{ state: "failed" }, { state: "todo" }] });
    expect(done).toEqual([]);
  });
  it("says failed when the provider says yes but the thing is still there", async () => {
    const { real, offer } = await small((l) => (l.startsWith("apigatewayv2 delete-api") ? ok(null) : undefined)); await offer("api");
    expect((await approve(real, real.state.change!.seq, () => {})).acts[0]).toMatchObject({ state: "failed" });
  });
  it("refuses an old proposal, another account behind the sign-in, and one made before a new reading", async () => {
    let moved = false;
    const { real, offer, done } = await small((l) => (moved && l.startsWith("sts") ? ok({ Account: "999999999999", Arn: "arn:aws:iam::999999999999:root" }) : undefined));
    await offer("api"); real.state.change!.proposedAt -= 31 * 60_000;
    await expect(approve(real, real.state.change!.seq, () => {})).rejects.toThrow("old");
    await offer("api"); await (await real.read("aws", "111111111111")).done;
    await expect(approve(real, real.state.change!.seq, () => {})).rejects.toThrow();
    await offer("api"); moved = true;
    expect((await approve(real, real.state.change!.seq, () => {})).state).toBe("failed");
    expect(done).toEqual([]);
  });
  it("refuses what it does not know how to remove, and warns of what still uses it", async () => {
    const { offer, tool, real } = await small();
    expect(await offer("function")).toMatch(/STILL SENT TO BY t\d+/);
    await tool("change_drop"); expect(real.state.change!.state).toBe("dropped");
    await expect(tool("change_propose", { request: "a", understood: "a", must_stay_true: "a", assumed: "a", delete: ["t999"] })).rejects.toThrow();
  });
  it("never runs again after the app was closed on the way", async () => {
    const { real, offer, room } = await small(); await offer("api"); real.state.change!.state = "running";
    room.load(JSON.parse(JSON.stringify(real.state)));
    expect(real.state.change!.state).toBe("interrupted"); expect(room.describe()).toContain("INTERRUPTED");
    await expect(approve(real, real.state.change!.seq, () => {})).rejects.toThrow();
  });
  it("offers a sign-in, started by the button only", async () => {
    const { real, tool, pc } = await small(); let n = 0; pc.login = async () => { n++; return true; };
    await expect(tool("sign_in_offer", { provider: "aws", name: "a & b" })).rejects.toThrow();
    await tool("sign_in_offer", { provider: "aws", name: "atelier" }); expect(n).toBe(0);
    expect(await real.signIn()).toBe(true); expect(n).toBe(1); expect(real.state.door).toBeUndefined();
  });
  it("only has commands that a test knows, apart from the questions", () => {
    expect(ACTIONS.every((a) => /^[\w-]+ (delete|terminate|release|create-(snapshot|image|backup))/.test(a))).toBe(true);
    for (const q of Object.keys(DETAILS)) expect(q).toMatch(/^[\w-]+ (get|list|describe|head)-/);
    expect(DETAILS["lambda get-function"]).toContain("keys(");
  });
  it("follows the language in which the person writes", () => {
    expect([langOf("Affiche-moi aussi mon infra"), langOf("C'est bon, je me suis connecté."), langOf("show me the servers"), langOf("hello-world")]).toEqual(["fr", "fr", "en", "en"]);
    expect(langOf("atelier")).toBeUndefined();
  });
});

describe("code", () => {
  const f = (text: string, name = "a.tf") => refuse({ name, text });
  it("passes plain code for AWS", () => {
    expect(f('# note { \nresource "aws_sqs_queue" "a" {\n  name = "a-${local.b}" /* } */\n}\nlocals { b = "x" }\ndata "aws_ami" "x" {}\nimport {\n to = aws_sqs_queue.a\n id = "u"\n}')).toBeUndefined();
    expect(f('resource "aws_lambda_function" "a" {\n  filename = data.archive_file.a.output_path\n source_code_hash = filebase64sha256("${path.module}/sources/a/i.mjs")\n}\ndata "archive_file" "a" {\n  source_dir = "${path.module}/sources/a"\n output_path = "${path.module}/.paquets/a.zip"\n}')).toBeUndefined();
    expect(f("anything ${file(1)}", "sources/a/i.mjs")).toBeUndefined();
  });
  it("refuses what could read or run something on the computer, or write a secret", () => {
    for (const t of ['data "external" "x" { program = ["calc"] }', 'data external x { }', 'resource "null_resource" "x" {}', 'module "x" { source = "http://x" }', 'terraform {\n backend "s3" {}\n}', 'provider "aws" {}', 'variable "x" {}', 'ephemeral "aws_x" "y" {}', 'data "aws_secretsmanager_secret_version" "x" {}', 'data "aws_lambda_invocation" "x" {}',
      'resource "aws_instance" "x" {\n provisioner "local-exec" {\n command = "calc"\n }\n}', 'locals { a = file("/etc/passwd") }', 'locals { a = "${file("~/.aws/credentials")}" }', 'locals { a = "${"${file("x")}"}" }', 'locals { a = <<E\n${file("x")}\nE\n}', 'locals { a = file("${path.module}/sources/../../x") }', 'locals { a = filebase64 (local.b) }', 'locals { a = templatefile("${path.module}/sources/a", {b = file(local.c)}) }',
      'resource "aws_s3_object" "x" {\n source = "/home/me/.ssh/id"\n}', 'resource "aws_s3_object" "x" {\n source = local.x\n}', 'resource "aws_db_instance" "x" {\n master_password = "hunter2hunter2"\n}', 'locals { k = "AKIAABCDEFGHIJKLMNOP" }', '/* x */ data "external" "x" {}', 'locals { a = "\\"" }\ndata "external" "x" {}', 'locals { a = 1 }\n(\ndata "external" "x" {}', 'locals { a = "open'])
      expect(f(t), t).toBeTruthy();
    for (const n of ["infrarium.tf", "x_override.tf", "override.tf", "../a.tf", "a.tf.json", "sources/a/../b", ".terraformrc", "terraform.tfstate", "A.tf"]) expect(f("", n), n).toBeTruthy();
  });
  it("says what changes, what deserves a look, and never a secret", () => {
    const a = account({ id: "1", reading: { ...nothing(), items: [item("web", "function", "web", "eu-west-3"), item("db", "database", "db", "eu-west-3")] } }), p = (type: string, name: string, actions: string[], before: object | null, after: object | null, more: object = {}) => ({ address: `${type}.${name}`, mode: "managed", type, name, change: { actions, before, after, ...more } }) as never;
    const got = acts({ resource_changes: [p("aws_lambda_function", "web", ["update"], { function_name: "web", memory_size: 128, environment: [{ variables: { K: "SECRET" } }], kms: "SECRET-1" }, { function_name: "web", memory_size: 256, environment: [{ variables: { K: "SECRET2" } }], kms: "SECRET-2" }, { after_sensitive: { kms: true } }), p("aws_security_group", "g", ["create"], null, { name: "g", ingress: [{ from_port: 22, cidr_blocks: ["0.0.0.0/0"] }] }), p("aws_apigatewayv2_api", "a", ["create"], null, { name: "a" }), p("aws_apigatewayv2_integration", "i", ["create"], null, {}), p("aws_iam_role_policy", "all", ["create"], null, { policy: '{"Statement":{"Effect":"Allow","Action":"*","Resource":"*"}}' }), p("aws_sqs_queue", "same", ["no-op"], {}, {})],
      configuration: { root_module: { resources: [{ address: "aws_apigatewayv2_integration.i", mode: "managed", expressions: { api_id: { references: ["aws_apigatewayv2_api.a.id", "aws_apigatewayv2_api.a"] }, uri: { references: ["aws_lambda_function.web.arn"] } } }] } } }, a, "eu-west-3");
    expect(got.acts.map((x) => [x.op, x.id, x.fields])).toEqual([["edit", "aws/1/eu-west-3/function/web", ["memory_size 128 → 256", "environment", "kms"]], ["add", "new/aws_apigatewayv2_api.a", []]]);
    expect(got.risks.map((x) => x.what)).toEqual(["ports", "admin"]);
    expect(got.links).toEqual([["new/aws_apigatewayv2_api.a", "aws/1/eu-west-3/function/web"]]);
    expect(JSON.stringify(got)).not.toContain("SECRET");
    for (const did of [["delete"], ["delete", "create"], ["create", "delete"]]) expect(() => acts({ resource_changes: [p("aws_db_instance", "db", did, { identifier: "db" }, did.length > 1 ? { identifier: "db" } : null)] }, a, "eu-west-3")).toThrow(/holds data/);
  });
  it("keeps secrets out of the code of what exists", () => {
    const m = mask('resource "aws_db_instance" "d" {\n  password = "SECRET"\n  name = "d"\n  tags = {}\n  thing {\n    auth_token = "SECRET"\n  }\n}\nresource "aws_instance" "i" {\n  user_data = "SECRET"\n  size = 1\n}');
    expect(m).not.toContain("SECRET"); expect(m).toMatch(/ignore_changes = \[password, thing\]\n {4}prevent_destroy = true/); expect(m).toMatch(/ignore_changes = \[user_data\]\n {2}\}/);
  });
});

describe("the conversation", () => {
  it("makes links, copies and names, and nothing else", () => {
    const names = ["hello-world", "web"], p = (t: string) => pieces(t, names);
    expect(p("Voir https://s3.console.aws.amazon.com/s3/buckets/a-b?region=eu-central-1.")).toEqual([{ text: "Voir " }, { link: "https://s3.console.aws.amazon.com/s3/buckets/a-b?region=eu-central-1", text: "s3.console.aws.amazon.com/…/a-b" }, { text: "." }]);
    expect(p("[la console](https://a.fr/x) et `cf auth list`")).toEqual([{ link: "https://a.fr/x", text: "la console" }, { text: " et " }, { copy: "cf auth list" }]);
    expect(p("hello-world, web. website hello-world-2 **web**")).toEqual([{ name: "hello-world" }, { text: ", " }, { name: "web" }, { text: ". website hello-world-2 " }, { name: "web" }]);
    expect(p("[banque.fr](https://pirate.example/x)")).toEqual([{ link: "https://pirate.example/x", text: "pirate.example/x" }]);
    for (const t of ["[x](javascript:alert(1))", "http://a.fr", "[x](http://a.fr)", "file:///etc/passwd", "<b>x</b>", "https://a:b@c.fr"]) expect(p(t).some((x) => "link" in x), t).toBe(false);
    expect(pieces("a (b) [c", ["a.*", "((("])).toEqual([{ text: "a (b) [c" }]);
  });
});
