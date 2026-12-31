// Reads a Cloudflare account with cf, its own command, and one of the sign-ins that it keeps. Nothing is changed there.
import { facts, item, nothing, type Reading } from "./items";
import { lanes, parse, SAFE, Trouble, wait, type Answer, type Pc, type Why } from "./pc";

/** All that is ever asked, with how many answers fit on a page. */
export const QUESTIONS: Record<string, number> = { "accounts list": 50, "zones list": 50, "dns records list": 500, "workers list": 100, "pages list": 10, "r2 buckets list": 1000, "d1 list": 1000, "kv namespaces list": 100, "queues list": 100, "tunnels list": 100 };
const NAME = /^\w[\w.-]{0,100}$/, ID = /^[0-9a-f]{32}$/, OFF = /"code":\s*10042\b|[Pp]lease enable R2/; // not switched on is not a failure

function why(a: Answer): Why {
  const said = a.err + a.out, has = (...some: string[]) => some.some((x) => said.includes(x));
  if (has("Not logged in", "No authentication token", "auth login", "auth create", '"status":401', "Invalid access token") || /profile .{0,150}not found|(token|session|login)\b.{0,40}expired/i.test(said)) return "signin";
  if (has('"status":403', "Authentication error", "permission", "not entitled")) return "denied";
  if (has("fetch failed", "ENOTFOUND", "ECONNREFUSED", "ETIMEDOUT", "network")) return "unreachable";
  return "failed";
}

/** The names of its sign-ins. It answers without any network. */
export async function profiles(pc: Pc): Promise<string[]> {
  const a = await pc.cf(["auth", "list"]);
  if (!a.ok) return [];
  return [...new Set((parse<{ name: string }[] | null>(a.out) ?? []).map((p) => p.name).filter((n) => NAME.test(n)))].sort();
}

/** Every page of a list. */
async function ask<T>(pc: Pc, profile: string, account: string, question: string, args: string[] = []): Promise<T[]> {
  const size = QUESTIONS[question];
  if (!size || !NAME.test(profile) || !args.every((a) => SAFE.test(a))) throw new Trouble("failed");
  const out: T[] = [];
  let cursor = "";
  for (let page = 1; page <= 200; page++) {
    const a = await pc.cf([...question.split(" "), ...args, "--per-page", String(size), "--profile", profile, ...(cursor ? ["--cursor", cursor] : page > 1 ? ["--page", String(page)] : [])], account);
    if (!a.ok && OFF.test(a.err + a.out)) return [];
    if (!a.ok) throw new Trouble(why(a));
    const got = parse<T[] | { buckets?: T[] } | null>(a.out), some = Array.isArray(got) ? got : (got?.buckets ?? []), pages = Number(/"total_pages":\s*(\d+)/.exec(a.err)?.[1] ?? 0);
    out.push(...some);
    cursor = /"cursor":\s*"([\w=+/.-]+)"/.exec(a.err)?.[1] ?? "";
    if (!some.length || (!cursor && (pages ? page >= pages : some.length < size))) return out;
  }
  throw new Trouble("failed");
}

/** What the code of a function is bound to. The answer also holds its settings: only the names of other resources are taken. Without an answer there is no link. */
async function bound(pc: Pc, profile: string, account: string, name: string): Promise<string[]> {
  if (!SAFE.test(name) || name.startsWith("-")) return [];
  const a = await pc.cf(["workers", "versions", "get", "latest", "--worker", name, "--profile", profile], account);
  let got: { bindings?: Record<string, unknown>[] } | null = null;
  try { got = a.ok ? parse(a.out) : null; } catch { return []; }
  const key: Record<string, string[]> = { d1: ["id", "database_id"], kv_namespace: ["namespace_id"], r2_bucket: ["bucket_name"], queue: ["queue_name"], service: ["service"] };
  const named: Record<string, string> = { r2_bucket: "files:", queue: "queue:", service: "function:" };
  return [...new Set((Array.isArray(got?.bindings) ? got.bindings : []).flatMap((b) => (key[String(b.type)] ?? []).map((k) => b[k]).filter((x): x is string => typeof x === "string" && NAME.test(x)).map((x) => (named[String(b.type)] ?? "") + x)))];
}

/** Which accounts a sign-in opens. */
export const open = async (pc: Pc, profile: string) => (await ask<{ id: string; name: string }>(pc, profile, "", "accounts list")).filter((a) => ID.test(a.id)).map((a) => ({ id: a.id, name: a.name, root: false }));

export async function read(pc: Pc, profile: string, account: string, on: (r: Reading) => void, signal: AbortSignal, pause = 2000): Promise<Reading> {
  if (!ID.test(account)) throw new Trouble("failed");
  const out = nothing(), lane = lanes(Math.min(pc.wide, 6));
  let over: Trouble | undefined, answered = 0;
  const get = async <T>(topic: string, question: string, args: string[] = []): Promise<T[]> => {
    for (let again = false; ; again = true) {
      if (over || signal.aborted) return [];
      try { const got = await lane(() => ask<T>(pc, profile, account, question, args)); answered++; return got; } catch (e) {
        const t = e instanceof Trouble ? e : new Trouble("failed");
        if (!again && ["failed", "unreachable", "time"].includes(t.why)) { await wait(pause); continue; }
        if (t.why === "signin") over = t;
        out.lacks.push({ topic, region: "", why: t.message });
        return [];
      }
    }
  };
  const parts: (() => Promise<unknown>)[] = [
    async () => Promise.all((await get<{ id: string; name: string; status?: string; paused?: boolean }>("domain", "zones list", ["--account-id", account])).filter((z) => ID.test(z.id)).map(async (z) => {
      const names = await get<{ type: string; name: string; content?: string }>("domain", "dns records list", ["--zone", z.id]);
      // The others hold texts, some of them secret, and lead nowhere.
      const lead = names.filter((d) => ["A", "AAAA", "CNAME"].includes(d.type));
      out.items.push(item(z.id, "domain", z.name, "", { aka: [z.name], uses: [...new Set(lead.map((d) => (d.content ?? "").toLowerCase().replace(/\.$/, "")))].filter(Boolean), facts: facts({ names: lead.length }), alerts: z.paused ? ["paused"] : [] }));
    })),
    async () => { for (const w of await get<{ name: string; references?: { domains?: { hostname: string; zone_id: string }[] } }>("function", "workers list")) out.items.push(item(w.name, "function", w.name, "", { aka: (w.references?.domains ?? []).flatMap((d) => [d.hostname, `zone:${d.zone_id}`]).concat(`function:${w.name}`), uses: await lane(() => bound(pc, profile, account, w.name)) })); },
    async () => { for (const p of await get<{ name: string; subdomain?: string }>("site", "pages list")) out.items.push(item(p.name, "site", p.name, "", { aka: [p.subdomain ?? ""] })); },
    async () => { for (const b of await get<{ name: string }>("files", "r2 buckets list")) out.items.push(item(b.name, "files", b.name, "", { aka: [`files:${b.name}`] })); },
    async () => { for (const d of await get<{ uuid: string; name: string }>("database", "d1 list")) out.items.push(item(d.uuid, "database", d.name, "", { facts: facts({ engine: "D1" }) })); },
    async () => { for (const k of await get<{ id: string; title: string }>("keyvalue", "kv namespaces list")) out.items.push(item(k.id, "keyvalue", k.title, "")); },
    async () => { for (const q of await get<{ queue_id: string; queue_name: string }>("queue", "queues list")) out.items.push(item(q.queue_id, "queue", q.queue_name, "", { aka: [`queue:${q.queue_name}`] })); },
    async () => { for (const t of await get<{ id: string; name: string }>("tunnel", "tunnels list", ["--is-deleted=false"])) out.items.push(item(t.id, "tunnel", t.name, "", { aka: [`${t.id}.cfargotunnel.com`] })); },
  ];
  out.total = parts.length;
  await Promise.all(parts.map(async (p) => { await p(); out.done++; if (!signal.aborted) on(structuredClone(out)); }));
  // A function answers on the names of its own domains.
  for (const f of out.items) for (const a of f.aka) if (a.startsWith("zone:")) out.items.find((z) => z.what === "domain" && z.id === a.slice(5))?.uses.push(f.id);
  if (signal.aborted) throw new Trouble("time");
  if (over) throw over;
  if (!answered && out.lacks.length) throw new Trouble("failed");
  return out;
}
