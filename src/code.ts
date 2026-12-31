// Creating and changing through code. Claude writes OpenTofu, the app checks it, OpenTofu says what it would do, the person sees it,
// and their button applies exactly that. The code stays in a folder of the person, usable without this app.
import * as aws from "./aws";
import type { Act, Change } from "./change";
import type { Item, What } from "./items";
import { PAID, total, type Cost } from "./cost";
import { clean, SAFE, Trouble, type Answer, type Pc } from "./pc";
import type { Account, Real, Seen } from "./real";

export interface File { name: string; text: string }
/** What deserves a look before the button, whatever Claude says of it. */
export type Risk = "ports" | "anyone" | "files" | "database" | "admin";
export interface Coded {
  files: File[]; /** The files as they were when OpenTofu looked. */ before: File[]; dir: string[]; /** What OpenTofu would do, in a file of its own: the button applies this one and no other. */ plan: string;
  /** Settings that are not drawn as a thing. */
  more: { name: string; op: Act["op"] }[];
  links: [string, string][]; risks: { what: Risk; name: string }[]; cost: Cost | string; /** Where things go when the code does not say */ region: string;
  /** After: does reality say the same as the code? */
  same?: boolean; trouble?: string;
}

/** A creation that stopped on the way: what the code was before it, and what exists now because of it. */
export interface Stopped { account: string; at: number; key: string; before: File[]; made?: { address: string; name: string; what?: What; type: string; paid: boolean; broken?: boolean }[]; why: string }

/** The kinds that are drawn, by the name OpenTofu gives them. */
const KINDS: Record<string, What> = {
  aws_instance: "server", aws_autoscaling_group: "group", aws_ecs_service: "containers", aws_eks_cluster: "kubernetes", aws_lambda_function: "function", aws_db_instance: "database", aws_rds_cluster: "database", aws_elasticache_cluster: "cache", aws_elasticache_replication_group: "cache", aws_elasticache_serverless_cache: "cache",
  aws_dynamodb_table: "table", aws_s3_bucket: "files", aws_ebs_volume: "disk", aws_efs_file_system: "shared", aws_lb: "entry", aws_apigatewayv2_api: "api", aws_route53_zone: "domain", aws_cloudfront_distribution: "cdn", aws_sqs_queue: "queue", aws_sns_topic: "topic", aws_ecr_repository: "images", aws_nat_gateway: "nat", aws_eip: "address",
};
/** Losing one of these loses data. Code never does it: a deletion with a copy does. */
const DATA: What[] = ["database", "cache", "table", "files", "disk", "shared", "images"], WORLDWIDE: What[] = ["domain", "cdn"];
const FRONT: What[] = ["domain", "cdn", "entry", "api", "topic", "queue", "server", "group", "containers", "kubernetes", "function"];
/** Questions that code may ask of AWS. None gives a secret, and none runs anything. */
const LOOKUPS = ["aws_ami", "aws_availability_zones", "aws_caller_identity", "aws_partition", "aws_region", "aws_iam_policy_document", "aws_iam_policy", "aws_iam_role", "aws_vpc", "aws_vpcs", "aws_subnet", "aws_subnets", "aws_security_group", "aws_route_table", "aws_route53_zone", "aws_acm_certificate", "aws_s3_bucket", "aws_ec2_managed_prefix_list", "aws_cloudfront_cache_policy", "aws_cloudfront_origin_request_policy", "archive_file"];
const HIDDEN = /password|secret|token|private_key|auth_key|user_data|environment|custom_header/i, HARMLESS = /^(http_tokens|manage_master_user_password|secret_arn)$/;
const NAME = /^(?:[a-z][a-z0-9_-]{0,40}\.tf|sources\/[a-z0-9][a-z0-9_-]{0,40}\/[A-Za-z0-9][\w.-]{0,60})$/, OWN = "infrarium.tf", PLAN = /^plan-\d+$/;
const LOCAL = /^\$\{path\.module\}\/(?:sources|\.paquets)\/[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/;

/** Code without comments, with each text put aside: "§3" is the fourth. What a text computes is read as code too. */
export function bare(src: string): { code: string; /** Without what texts compute */ top: string; texts: string[] } {
  const texts: string[] = [], more: string[] = [];
  let code = "", i = 0;
  const text = (end: (at: number) => number) => { // from i to the end of a text, noting what is computed in it
    let raw = "";
    for (;;) {
      const stop = end(i);
      if (stop) { i += stop; return raw; }
      if (i >= src.length) throw new Error("a text is not closed");
      if (src.startsWith("$${", i) || src.startsWith("%%{", i)) { raw += src.slice(i, i + 3); i += 3; continue; }
      if (src.startsWith("${", i) || src.startsWith("%{", i)) {
        const from = i; let depth = 0; i++;
        for (; i < src.length; i++) { if (src[i] === '"') { i++; text((n) => (src[n] === '"' ? 1 : 0)); i--; } else if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
        i++; more.push(src.slice(from + 2, i - 1)); raw += src.slice(from, i); continue;
      }
      if (src[i] === "\\") { raw += src.slice(i, i + 2); i += 2; continue; }
      raw += src[i++];
    }
  };
  while (i < src.length) {
    if (src[i] === "#" || src.startsWith("//", i)) { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (src.startsWith("/*", i)) { const e = src.indexOf("*/", i); i = e < 0 ? src.length : e + 2; continue; }
    if (src[i] === '"') { i++; texts.push(""); const n = texts.length - 1; texts[n] = text((at) => (src[at] === '"' ? 1 : 0)); code += `"§${n}"`; continue; }
    const doc = /^<<-?([A-Za-z_]\w*)\r?\n/.exec(src.slice(i, i + 80));
    if (doc) {
      i += doc[0].length; texts.push(""); const n = texts.length - 1, last = new RegExp(`^[ \\t]*${doc[1]}(?=\\s|$)`);
      texts[n] = text((at) => (at === 0 || src[at - 1] === "\n" ? (last.exec(src.slice(at, at + 200))?.[0].length ?? 0) : 0)); code += `"§${n}"`; continue;
    }
    code += src[i++];
  }
  const top = code;
  for (const m of more) { const b = bare(m), base = texts.length; texts.push(...b.texts); code += `\n(${b.code.replace(/§(\d+)/g, (_, n: string) => `§${base + Number(n)}`)})`; }
  return { code, top, texts };
}

/** Why this code is not run. OpenTofu can read files and start programs of the computer: only code for AWS passes. */
export function refuse(f: File): string | undefined {
  if (!NAME.test(f.name) || f.name === OWN || /(^|_)override\.tf$/.test(f.name)) return `${f.name}: not a name that can be used. Use such as services.tf, or sources/<function>/<file>`;
  if (f.text.length > 60_000) return `${f.name}: too long, split it`;
  if (clean(f.text) !== f.text) return `${f.name}: it seems to hold a key or a password. Never write one`;
  if (!f.name.endsWith(".tf")) return undefined;
  let b: ReturnType<typeof bare>;
  try { b = bare(f.text); } catch { return `${f.name}: a text is not closed`; }
  const said = (m: string) => b.texts[Number(/§(\d+)/.exec(m)?.[1])] ?? "", top = b.top;
  let depth = 0;
  for (const m of top.matchAll(/([A-Za-z_][\w-]*)((?:\s+"§\d+")*)\s*\{|[{}]/g)) {
    if (m[0] === "}") { depth--; continue; }
    if (depth++ > 0 || !m[1]) continue;
    const labels = [...(m[2] ?? "").matchAll(/"§\d+"/g)].map((x) => said(x[0]));
    if (m[1] === "resource" ? !/^aws_\w+$/.test(labels[0] ?? "") : m[1] === "data" ? !LOOKUPS.includes(labels[0] ?? "") : !["locals", "output", "import", "moved"].includes(m[1])) return `${f.name}: the block ${m[1]} ${labels[0] ?? ""} is not allowed. Allowed: resource "aws_…", locals, output, import, moved, and data among ${LOOKUPS.join(", ")}. The app writes terraform and provider itself`;
  }
  if (/\b(provisioner|connection)\b[^=\n]*\{/.test(b.code)) return `${f.name}: provisioner and connection are not allowed`;
  if (/\bprovider::/.test(b.code)) return `${f.name}: functions of providers are not allowed`;
  for (const m of b.code.matchAll(/\b(file\w*|templatefile|abspath|pathexpand)\s*\(\s*("§\d+")?/g)) if (!m[2] || !LOCAL.test(said(m[2]))) return `${f.name}: ${m[1]}() only reads "\${path.module}/sources/…", written as one plain text`;
  for (const m of b.code.matchAll(/(?<![\w.])(filename|source|source_dir|source_file|output_path)\s*=\s*([^\n]*)/g)) if (!/^data\.archive_file\.\w+\.output_path\s*$/.test(m[2]!) && !(/^"§\d+"\s*$/.test(m[2]!) && LOCAL.test(said(m[2]!)))) return `${f.name}: ${m[1]} must be "\${path.module}/sources/…", "\${path.module}/.paquets/….zip" for a package, or data.archive_file.….output_path`;
  for (const m of b.code.matchAll(/(?<![\w.])(\w*(?:password|secret_string|auth_token|private_key))\s*=\s*"§\d+"/g)) if (said(m[0])) return `${f.name}: ${m[1]} would write a secret in the code. Let AWS make and keep it, for example manage_master_user_password = true`;
  return undefined;
}

const own = (a: Account, region: string) => `# Written by Infrarium. This folder works without it: tofu init, tofu plan.
terraform {
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
}

provider "aws" {
  region              = "${region}"
  allowed_account_ids = ["${a.id}"]
}
`;
export const dirOf = (a: Account) => ["code", `aws-${a.id}`];
const usual = (r: Real, a: Account) => { const n = new Map<string, number>(); for (const i of a.reading.items) if (i.region) n.set(i.region, (n.get(i.region) ?? 0) + 1); return r.region(a.key) || [...n].sort((x, y) => y[1] - x[1])[0]?.[0] || "eu-west-3"; };

/** The code of the person, without what the app or OpenTofu writes. */
export async function files(pc: Pc, dir: string[]): Promise<File[]> {
  const out: File[] = [], take = async (name: string) => { const text = await pc.read([...dir, ...name.split("/")]); if (text !== undefined) out.push({ name, text }); };
  for (const n of await pc.list(dir)) {
    if (n === "sources/") for (const d of await pc.list([...dir, "sources"])) { if (d.endsWith("/")) for (const f of await pc.list([...dir, "sources", d.slice(0, -1)])) { const name = `sources/${d}${f}`; if (NAME.test(name)) await take(name); } }
    if (NAME.test(n) && n !== OWN) await take(n);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
const put = async (pc: Pc, dir: string[], from: File[], to: File[]) => {
  for (const f of from) if (!to.some((x) => x.name === f.name)) await pc.erase([...dir, ...f.name.split("/")]);
  for (const f of to) if (from.find((x) => x.name === f.name)?.text !== f.text) await pc.write([...dir, ...f.name.split("/")], f.text);
};
const alike = (a: File[], b: File[]) => a.length === b.length && a.every((f, i) => f.name === b[i]!.name && f.text === b[i]!.text);

/** The errors of OpenTofu, for Claude to correct its code. Keys are hidden, and OpenTofu already hides what it knows to be secret. */
export const errors = (a: Answer) => clean(`${a.err}\n${a.out}`).replace(/[│╷╵]/g, "").split(/\n(?=\s*Error: )/).filter((x) => /^\s*Error: /.test(x)).map((x) => x.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, 900)).join("\n").slice(0, 5000) || "it stopped without saying why";
const signedOut = (t: string) => /No valid credential sources|token has expired|refresh cached credentials|InvalidClientTokenId|ExpiredToken/i.test(t);
async function run(pc: Pc, dir: string[], key: string, args: string[], limit: number): Promise<Answer> {
  const a = await pc.tofu(dir, args, key, limit);
  if (!a.ok && signedOut(a.err + a.out)) throw new Trouble("signin");
  return a;
}
const TEN = 600_000;
async function ready(r: Real, a: Account, key: string, dir: string[]) {
  const pc = await r.pc();
  if (!(await pc.has("tofu"))) throw new Error("OpenTofu is not installed: offer it with install_offer");
  if ((await aws.open(pc, key)).id !== a.id) throw new Error("this sign-in opens another account");
  if ((await pc.read([...dir, OWN])) === undefined) await pc.write([...dir, OWN], own(a, usual(r, a)));
  return pc;
}

interface Planned { address: string; mode: string; type: string; name: string; change: { actions: string[]; before: Record<string, unknown> | null; after: Record<string, unknown> | null; after_unknown?: Record<string, unknown>; before_sensitive?: unknown; after_sensitive?: unknown; importing?: object } }
interface Expr { references?: string[]; [k: string]: unknown }
export interface Shown { resource_changes?: Planned[]; configuration?: { root_module?: { resources?: { address: string; mode: string; expressions?: Record<string, Expr | Expr[]> }[] } } }

const plain = (v: unknown): string | undefined => (typeof v === "number" || typeof v === "boolean" ? String(v) : typeof v === "string" && v.length <= 80 ? v : undefined);
const hides = (v: unknown): boolean => v === true || (!!v && typeof v === "object" && Object.values(v).some(hides));
/** What changes in one resource, without a value that may be a secret. */
function fields(p: Planned): string[] {
  const { before: b, after: a, after_unknown: u = {} } = p.change, out: string[] = [], sens = (s: unknown, k: string) => s === true || hides((s as Record<string, unknown> | undefined)?.[k]);
  for (const k of new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])) {
    if (JSON.stringify(b?.[k]) === JSON.stringify(a?.[k]) || k === "tags_all" || k.endsWith("sha256") || k === "last_modified" || (u[k] === true && !b?.[k])) continue;
    const x = plain(b?.[k]), y = plain(a?.[k]), secret = sens(p.change.before_sensitive, k) || sens(p.change.after_sensitive, k) || (HIDDEN.test(k) && !HARMLESS.test(k));
    out.push(secret || u[k] === true || (x === undefined && b?.[k] != null) || y === undefined ? k : clean(x === undefined || x === "" ? `${k} ${y}` : `${k} ${x} → ${y}`));
  }
  return out.slice(0, 12);
}
const some = (v: unknown, f: (o: Record<string, unknown>) => boolean): boolean => (Array.isArray(v) ? v.some((x) => some(x, f)) : !!v && typeof v === "object" && (f(v as Record<string, unknown>) || Object.values(v).some((x) => some(x, f))));
function risk(p: Planned): Risk | undefined {
  const a = p.change.after ?? {}, all = JSON.stringify(a), world = /"(0\.0\.0\.0\/0|::\/0)"/, policy = () => { try { return JSON.parse(String(a.policy ?? "null")) as unknown; } catch { return null; } }, star = (v: unknown) => v === "*" || (Array.isArray(v) && v.includes("*")), is = (v: unknown) => v === "NONE" || v === null || v === undefined;
  if (p.type === "aws_security_group" && world.test(JSON.stringify(a.ingress ?? ""))) return "ports";
  if ((p.type === "aws_vpc_security_group_ingress_rule" || (p.type === "aws_security_group_rule" && a.type === "ingress")) && world.test(all)) return "ports";
  if ((p.type === "aws_apigatewayv2_route" && is(a.authorization_type)) || (p.type === "aws_lambda_function_url" && is(a.authorization_type)) || (p.type === "aws_lambda_permission" && a.principal === "*")) return "anyone";
  if (p.type === "aws_apigatewayv2_api" && a.target) return "anyone";
  if (p.type === "aws_s3_bucket_public_access_block" && [a.block_public_acls, a.block_public_policy, a.ignore_public_acls, a.restrict_public_buckets].some((x) => x === false)) return "files";
  if (/_policy$/.test(p.type) && some(policy(), (o) => o.Effect === "Allow" && (star(o.Principal) || star((o.Principal as Record<string, unknown> | undefined)?.AWS)))) return "anyone";
  if (/^aws_(db_instance|rds_cluster_instance)$/.test(p.type) && a.publicly_accessible === true) return "database";
  if (/AdministratorAccess|IAMFullAccess/.test(String(a.policy_arn ?? "")) || (/^aws_iam_/.test(p.type) && some(policy(), (o) => o.Effect === "Allow" && star(o.Action) && star(o.Resource)))) return "admin";
  return undefined;
}

/** What AWS would refuse in the middle, when a part already exists: OpenTofu does not check the characters of these texts. */
export function wrongTexts(shown: Shown): string[] {
  const out: string[] = [], bad = (at: string, k: string, v: string, may: RegExp, how: string) => { const no = [...new Set([...v].filter((c) => !may.test(c)))]; if (no.length) out.push(`${at}, ${k}: "${v.slice(0, 80)}" holds ${no.map((c) => `"${c}"`).join(" ")}. ${how}`); };
  for (const p of shown.resource_changes ?? []) {
    if (p.mode !== "managed" || !p.change.actions.some((x) => x === "create" || x === "update")) continue;
    const look = (v: unknown, was: unknown, k: string, deep = 0): void => {
      if (deep > 8 || v === was) return;
      if (typeof v === "string") { if (/(^|_)(description|comment)$/.test(k)) bad(p.address, k, v, p.type === "aws_dlm_lifecycle_policy" ? /[A-Za-z0-9 _-]/ : /[A-Za-z0-9 ._:/()-]/, `Allowed: letters without accents, digits, spaces${p.type === "aws_dlm_lifecycle_policy" ? " and - _" : " and . _ : / ( ) -"}`); return; }
      if (Array.isArray(v)) { v.forEach((x, i) => look(x, (was as unknown[] | undefined)?.[i], k, deep + 1)); return; }
      if (v && typeof v === "object") for (const [n, x] of Object.entries(v)) {
        if (/^(tags|tags_to_add|variable_tags|volume_tags)$/.test(n) && x && typeof x === "object" && !Array.isArray(x)) { for (const [t, y] of Object.entries(x)) if (typeof y === "string" && (was as Record<string, Record<string, unknown>> | null | undefined)?.[n]?.[t] !== y) { bad(p.address, `tag ${t}`, t + y, /[\p{L}\p{N} _.:/=+@-]/u, "Allowed in a tag: letters, digits, spaces and _ . : / = + - @. No comma, no apostrophe"); if (y.length > 250) out.push(`${p.address}, tag ${t}: too long`); } }
        else look(x, (was as Record<string, unknown> | null | undefined)?.[n], n, deep + 1);
      }
    };
    look(p.change.after, p.change.before, "");
  }
  return [...new Set(out)];
}

/** From what OpenTofu says it would do, to what is shown. `fresh`: made by a creation that has just stopped, so they hold nothing yet. */
export function acts(shown: Shown, a: Account, region: string, fresh = new Set<string>()): Pick<Coded, "more" | "links" | "risks" | "region"> & { acts: Act[] } {
  const out: Act[] = [], more: Coded["more"] = [], risks: Coded["risks"] = [], at = new Map<string, { id: string; what: What }>();
  for (const p of shown.resource_changes ?? []) {
    if (p.mode !== "managed") continue;
    const did = p.change.actions, what = KINDS[p.type], v = { ...p.change.before, ...p.change.after } as Record<string, unknown>, tags = v.tags as Record<string, unknown> | null | undefined;
    const op: Act["op"] | undefined = did.includes("delete") ? (did.includes("create") ? "replace" : "remove") : did.includes("create") ? "add" : did.includes("update") ? "edit" : p.change.importing ? "adopt" : undefined;
    const name = clean([v.function_name, v.identifier, v.cluster_identifier, v.cluster_id, v.bucket, tags?.Name, v.name, p.name].find((x): x is string => typeof x === "string" && !!x) ?? p.name).slice(0, 120), known = [v.id, v.arn, v.name, v.function_name, v.bucket, v.identifier, v.url].filter((x): x is string => typeof x === "string"), where = what && WORLDWIDE.includes(what) ? "" : typeof v.region === "string" ? v.region : region;
    const thing: Item | undefined = what && p.change.before ? a.reading.items.find((i) => i.what === what && (!where || i.region === where) && [i.id, ...i.aka].some((x) => known.includes(x))) : undefined;
    const id = thing ? `${a.provider}/${a.id}/${thing.region}/${thing.what}/${thing.id}` : `new/${p.address}`;
    if (what) at.set(p.address, { id, what });
    if (!op) continue;
    if (what && DATA.includes(what) && !fresh.has(p.address) && (op === "remove" || op === "replace")) throw new Error(`${name} holds data, and this code would ${op === "replace" ? "destroy it and make an empty one" : "destroy it"}. That never goes through code. To delete it, use change_propose, which keeps a copy, then take it out of the code. To keep it, change the code`);
    const danger = did.includes("create") || did.includes("update") ? risk(p) : undefined;
    if (danger) risks.push({ what: danger, name: what ? name : p.name });
    if (!what) { more.push({ name: `${p.type.replace(/^aws_/, "")} ${name}`, op }); continue; }
    out.push({ id, name, what, region: where, provider: "aws", account: a.id, op, keeps: op === "remove" ? ["code"] : [], loses: [], from: [], fields: op === "edit" || op === "replace" ? fields(p) : [], state: "todo" });
  }
  // Two things are linked when one names the other, or when a setting between them names both.
  const names = new Map<string, Set<string>>(), refs = (v: unknown, into: Set<string>) => { if (Array.isArray(v)) v.forEach((x) => refs(x, into)); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "references" && Array.isArray(x)) for (const n of x as string[]) { const m = /^(aws_\w+\.\w+)/.exec(n); if (m) into.add(m[1]!); } else refs(x, into); } };
  for (const c of shown.configuration?.root_module?.resources ?? []) if (c.mode === "managed") { const s = new Set<string>(); refs(c.expressions, s); names.set(c.address, s); }
  const links = new Map<string, [string, string]>(), join = (x: string, y: string) => { const [p, q] = [at.get(x), at.get(y)]; if (!p || !q || p.id === q.id) return; const r = (w: What) => (FRONT.includes(w) ? FRONT.indexOf(w) : 99), [f, t] = r(p.what) <= r(q.what) ? [p, q] : [q, p]; links.set(`${f.id} ${t.id}`, [f.id, t.id]); };
  for (const [address, s] of names) { if (at.has(address)) for (const n of s) join(address, n); else { const l = [...s].filter((n) => at.has(n)); l.forEach((x, i) => l.slice(i + 1).forEach((y) => join(x, y))); } }
  return { acts: out, more, risks, region, links: [...links.values()] };
}

/** One look at a time in the folder of an account: it is put back as it was, whatever happens. */
async function trying<T>(r: Real, a: Account, key: string, change: (now: File[]) => File[], look: (pc: Pc, dir: string[]) => Promise<T>): Promise<{ got: T; now: File[]; next: File[] }> {
  const dir = dirOf(a), pc = await ready(r, a, key, dir), now = await files(pc, dir), next = change(now).sort((x, y) => x.name.localeCompare(y.name));
  if (next.length > 60) throw new Error("too many files");
  try {
    await put(pc, dir, now, next);
    const i = await run(pc, dir, key, ["init", "-input=false", "-no-color"], TEN);
    if (!i.ok) throw new Error(`OpenTofu could not get ready. ${errors(i)}`);
    return { got: await look(pc, dir), now, next };
  } finally { await put(pc, dir, next, now); }
}

export async function proposeCode(r: Real, a: Account, given: File[], said: Pick<Change, "request" | "understood" | "stays" | "assumed"> & { cost: Cost }, signIn?: string, reach: [string, string][] = []): Promise<Change> {
  if (r.state.change?.state === "running") throw new Error("a change is under way: wait for its end");
  if (a.provider !== "aws") throw new Error("only AWS is changed through code for now. OpenTofu cannot use the sign-in of cf: Cloudflare would need a token of its own");
  if (r.jobs.get(`${a.provider}/${a.id}`)?.over === false) throw new Error("this account is being read: wait for the end");
  for (const f of given) { const no = f.text ? refuse(f) : NAME.test(f.name) ? undefined : `${f.name}: no such name`; if (no) throw new Error(no); }
  const key = signIn || a.key, { cost, ...rest } = said, plan = `plan-${Date.now()}`, clear = async (pc: Pc, dir: string[], but?: string) => { for (const n of await pc.list(dir)) if (PLAN.test(n) && n !== but) await pc.erase([...dir, n]); };
  const { got, now, next } = await trying(r, a, key, (was) => [...was.filter((f) => !given.some((g) => g.name === f.name)), ...given.filter((g) => g.text)], async (pc, dir) => {
   try {
    const p = await run(pc, dir, key, ["plan", "-input=false", "-no-color", "-lock-timeout=20s", `-out=${plan}`], TEN);
    if (!p.ok) throw new Error(`OpenTofu refuses this code. Correct it and propose again. ${errors(p)}`);
    const s = await run(pc, dir, key, ["show", "-json", plan], 120_000);
    if (!s.ok) throw new Trouble("failed");
    const shown = JSON.parse(s.out) as Shown, wrong = wrongTexts(shown);
    if (wrong.length) throw new Error(`AWS would refuse these texts in the middle of the creation. Correct them all and propose again:\n${wrong.slice(0, 40).join("\n")}`);
    const paid = (shown.resource_changes ?? []).filter((p) => p.mode === "managed" && p.change.actions.includes("create") && PAID.test(p.type));
    if (paid.length && !total(cost)) throw new Error(`these are paid even when nobody uses them, so the cost cannot be 0: ${paid.map((p) => p.address).join(", ")}. Give an amount for each in costs`);
    const seen = acts(shown, a, /region\s*=\s*"([\w-]+)"/.exec((await pc.read([...dir, OWN])) ?? "")?.[1] ?? usual(r, a), new Set(r.state.stopped?.account === a.id ? r.state.stopped.made?.map((m) => m.address) : []));
    for (const [f, t] of reach) { const x = seen.acts.find((y) => y.name === t && y.op !== "remove"); if (!x) throw new Error(`reached_from: "${t}" is not the name of a thing that this code makes or changes. Known: ${seen.acts.map((y) => y.name).join(", ")}`); seen.links.push([f, x.id]); }
    if (!seen.acts.length && !seen.more.length) throw new Error("this code changes nothing: reality is already so");
    await clear(pc, dir, plan);
    return seen;
   } catch (e) { await pc.erase([...dir, plan]).catch(() => undefined); throw e; } // what is refused can never be applied
  });
  const t = Date.now(), { acts: list, ...others } = got;
  return { seq: (r.state.change?.seq ?? 0) + 1, ...rest, key, root: a.key === key && a.root, acts: list, state: "proposed", proposedAt: t, folder: dirOf(a).join("/"), account: a.id, coded: { ...others, files: next, before: now, dir: dirOf(a), plan, cost } };
}

/** Called by approve, after the button. */
export async function applyCode(r: Real, c: Change, a: Account, tell: () => void): Promise<void> {
  const pc = await r.pc(), d = c.coded!, stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
  if (!alike(await files(pc, d.dir), d.before)) throw new Trouble("gone"); // edited by hand since
  for (const f of d.before) await pc.write([...d.dir, "versions", stamp, ...f.name.split("/")], f.text);
  await put(pc, d.dir, d.before, d.files);
  for (const x of c.acts) x.state = "now"; tell();
  const p = await run(pc, d.dir, c.key, ["apply", "-input=false", "-no-color", "-lock-timeout=20s", d.plan], 45 * 60_000).finally(() => pc.erase([...d.dir, d.plan]).catch(() => undefined));
  if (!p.ok) {
    d.trouble = errors(p);
    const old = r.state.stopped?.account === a.id ? r.state.stopped : undefined;
    r.state.stopped = { account: a.id, at: Date.now(), key: c.key, before: old?.before ?? d.before, why: d.trouble };
    await standing(r, a).catch(() => undefined);
    for (const x of c.acts) x.state = x.op === "add" ? (r.state.stopped.made?.some((m) => `new/${m.address}` === x.id && !m.broken) ? "done" : "todo") : "failed";
    throw new Trouble("failed");
  }
  if (r.state.stopped?.account === a.id) r.state.stopped = undefined;
  // Done is only what a new look confirms.
  const again = await run(pc, d.dir, c.key, ["plan", "-input=false", "-no-color", "-detailed-exitcode", "-lock-timeout=20s"], TEN).catch(() => undefined);
  d.same = again?.code === 0;
  for (const x of c.acts) { x.state = "done"; if (x.op === "remove" && d.same) r.settle(a, x.id); }
  await standing(r, a).catch(() => undefined);
}

/** What exists through the code of an account, in the words of OpenTofu's own memory. Only reads. */
export async function standing(r: Real, a: Account): Promise<{ address: string; name: string; what?: What; type: string; paid: boolean; broken?: boolean }[]> {
  const s = r.state.stopped?.account === a.id ? r.state.stopped : undefined, dir = dirOf(a), pc = await ready(r, a, s?.key ?? a.key, dir), now = await run(pc, dir, s?.key ?? a.key, ["show", "-json"], 120_000);
  if (!now.ok) throw new Error(`OpenTofu could not say what exists. ${errors(now)}`);
  const all = (JSON.parse(now.out) as { values?: { root_module?: { resources?: { address: string; mode: string; type: string; name: string; tainted?: boolean; values?: Record<string, unknown> }[] } } }).values?.root_module?.resources ?? [];
  const list = all.filter((x) => x.mode === "managed").map((x) => { const v = x.values ?? {}, t = v.tags as Record<string, unknown> | null | undefined; return { address: x.address, name: clean([v.function_name, v.identifier, v.bucket, t?.Name, v.name, x.name].find((n): n is string => typeof n === "string" && !!n) ?? x.name).slice(0, 120), what: KINDS[x.type], type: x.type, paid: PAID.test(x.type), ...(x.tainted && { broken: true }) }; });
  if (s) { const had = new Set(s.before.flatMap((f) => [...f.text.matchAll(/^\s*resource\s+"(\w+)"\s+"([\w-]+)"/gm)].map((m) => `${m[1]}.${m[2]}`))); r.state.stopped = { ...s, made: list.filter((x) => !had.has(x.address.replace(/\[.*$/, ""))) }; }
  a.settings = list.filter((x) => !x.what).length;
  return list;
}

/** Takes away what a stopped creation made: the code goes back to what it was before, and OpenTofu says what that removes. */
export async function proposeUndo(r: Real, a: Account, said: Parameters<typeof proposeCode>[3]): Promise<Change> {
  await standing(r, a);
  const s = r.state.stopped;
  if (!s || s.account !== a.id) throw new Error("no creation stopped on this account");
  if (!s.made?.length) { const pc = await r.pc(), now = await files(pc, dirOf(a)); await put(pc, dirOf(a), now, s.before); r.state.stopped = undefined; throw new Error("nothing was created: there is nothing to undo, and nothing to pay. The code is back to what it was"); }
  const now = await files(await r.pc(), dirOf(a));
  return proposeCode(r, a, [...s.before, ...now.filter((f) => !s.before.some((b) => b.name === f.name)).map((f) => ({ name: f.name, text: "" }))], said, s.key);
}

/** Code for what exists: OpenTofu writes it from what it reads, without what may be a secret. */
const IDS: Partial<Record<What, string>> = { function: "aws_lambda_function", api: "aws_apigatewayv2_api", server: "aws_instance", group: "aws_autoscaling_group", disk: "aws_ebs_volume", address: "aws_eip", nat: "aws_nat_gateway", database: "aws_db_instance", cache: "aws_elasticache_cluster", table: "aws_dynamodb_table", files: "aws_s3_bucket", shared: "aws_efs_file_system", queue: "aws_sqs_queue", topic: "aws_sns_topic", entry: "aws_lb", images: "aws_ecr_repository", kubernetes: "aws_eks_cluster", domain: "aws_route53_zone", cdn: "aws_cloudfront_distribution" };
export function mask(text: string): string {
  const out: string[] = []; let skip = 0, type = "", parent = "", kept = new Set<string>();
  for (const l of text.split(/\r?\n/)) {
    const open = (l.match(/[{[(]/g)?.length ?? 0) - (l.match(/[}\])]/g)?.length ?? 0), deep = /^\s*/.exec(l)![0];
    if (skip) { skip = Math.max(0, skip + open); continue; }
    const head = /^resource "(\w+)"/.exec(l)?.[1];
    if (head) { type = head; kept = new Set(); }
    if (l === "}" && type) {
      // Its code is not in what OpenTofu reads: it stays the one that runs.
      if (type === "aws_lambda_function" && !out.slice(out.findLastIndex((x) => x.startsWith("resource "))).some((x) => /^\s*(image_uri|s3_bucket)\s*=/.test(x))) { out.push('  filename = "${path.module}/sources/reste-dans-aws.zip"'); kept.add("filename"); }
      const data = DATA.includes(KINDS[type]!);
      if (kept.size || data) out.push("  lifecycle {", ...(kept.size ? [`    ignore_changes = [${[...kept].join(", ")}]`] : []), ...(data ? ["    prevent_destroy = true"] : []), "  }");
      out.push(l); type = ""; continue;
    }
    const name = /^\s*"?([\w-]+)"?\s*(?:=|\{)/.exec(l)?.[1] ?? "";
    if (deep.length === 2 && name) parent = name;
    if (HIDDEN.test(name) && !HARMLESS.test(name) && !/= *(null|""|\{\}|\[\])\s*$/.test(l)) { out.push(`${deep}# ${name} is kept out: it may hold a secret. Its value stays as it is in AWS`); kept.add(parent || name); skip = Math.max(0, open); continue; }
    if (/^\s*#/.test(l) || /^\s*(tags_all|code_sha256|source_code_hash|skip_destroy)\s*=/.test(l) || /=\s*(null|""|\[\]|\{\})\s*$/.test(l) || /recovery_period_in_days\s*=\s*0$/.test(l)) continue;
    out.push(l);
  }
  return clean(out.join("\n")).replace(/\n{3,}/g, "\n\n").trim();
}
export async function existing(r: Real, a: Account, list: Seen[]): Promise<string> {
  if (a.provider !== "aws") throw new Error("only AWS for now");
  const home = /./.test(a.id) ? usual(r, a) : "", used = new Set<string>(), blocks = list.map((s) => {
    const type = IDS[s.item.what];
    if (!type || !SAFE.test(s.item.id)) throw new Error(`${s.item.name}: this kind cannot be put in code by the app yet`);
    let label = s.item.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(?=\d)/, "r_") || s.item.what; while (used.has(type + label)) label += "_2"; used.add(type + label);
    return { type, label, block: (region: string) => `import {\n  to = ${type}.${label}\n  id = "${s.item.id}${s.item.region && s.item.region !== region ? `@${s.item.region}` : ""}"\n}` };
  });
  const { got } = await trying(r, a, a.key, (now) => now, async (pc, dir) => {
    const region = /region\s*=\s*"([\w-]+)"/.exec((await pc.read([...dir, OWN])) ?? "")?.[1] ?? home, text = blocks.map((b) => b.block(region)).join("\n"), tmp = [[...dir, "essai-import.tf"], [...dir, "essai-genere.tf"]];
    try {
      await pc.erase(tmp[1]!); await pc.write(tmp[0]!, text);
      const p = await run(pc, dir, a.key, ["plan", "-input=false", "-no-color", "-lock-timeout=20s", "-generate-config-out=essai-genere.tf"], TEN), made = await pc.read(tmp[1]!);
      if (!made) throw new Error(`OpenTofu could not read it. ${errors(p)}`);
      return `${text}\n\n${mask(made)}`;
    } finally { for (const t of tmp) await pc.erase(t); }
  });
  return got;
}
