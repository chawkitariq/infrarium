// The real accounts: what was read, how it is drawn, and the readings under way. Nothing here can change an account.
import type { WLink, WPlace, WThing } from "./design/world/layout";
import * as aws from "./aws";
import * as cloudflare from "./cloudflare";
import type { Change } from "./change";
import type { Stopped } from "./code";
import type { Cost } from "./cost";
import { item, LOOKS, nothing, type Alert, type Item, type Reading, type What } from "./items";
import { check, data, judge, lineOf, outcome, type Command, type Ran } from "./run";
import { clean, Trouble, type Pc, type Program } from "./pc";
import type { Provider, Words } from "./words";

export interface Account { provider: Provider; id: string; name: string; /** The sign-in that reads it, and whether it may do everything */ key: string; root: boolean; /** Every sign-in that opened it when the computer was last looked at */ keys?: string[]; reading: Reading; /** Settings made through code, that are not drawn */ settings?: number; readAt?: number; trouble?: string }
export interface Accounts { accounts: Account[]; shown?: { ids: string[]; title: string; text: string; /** Asked by the person: its own sheet opens */ open?: true }; change?: Change; history?: { at: number; deleted?: string; what?: string; region?: string; state?: string }[]; /** Seen gone after a deletion. A list of the provider can still name them for a while */ gone?: { id: string; at: number }[]; /** A sign-in that Claude offers to start */ door?: { provider: Provider | "tofu" | "github"; key: string; state: "offered" | "open" | "failed"; /** To type on the page of GitHub */ code?: string };
  /** A command that waits for the person, and what ran lately */ command?: Command; runs?: Ran[]; stopped?: Stopped;
  /** What Claude suggests, drawn before any code, and what it learned of an application */ sketch?: Sketch; learned?: { about: string; text: string; at: number }[] }
export interface Sketch { title: string; where: string; things: { name: string; kind: What; why: string }[]; links: [string, string][]; cost: Cost | string; assumed: string }
export interface Key { provider: Provider; key: string; opens: aws.Opened[]; trouble?: string }

export const idOf = (a: Account, i: Item) => `${a.provider}/${a.id}/${i.region}/${i.what}/${i.id}`;
/** Doors that are dangerous when anyone may knock. */
const DOORS = [22, 3389, 3306, 5432, 1433, 6379, 27017, 9200];

export interface Seen { id: string; item: Item; account: Account; place: string; alerts: Alert[]; to: { id: string; how: "sends" | "reaches" }[]; from: string[] }
export interface Drawn { places: WPlace[]; things: WThing[]; links: WLink[]; seen: Map<string, Seen> }
export const INTERNET = "internet", SKETCH = "sketch";

/** All the accounts, drawn: each is a place. Links cross accounts and providers. */
export function draw(mine: Account[], W: Words, change?: Change, sketch?: Sketch): Drawn {
  const seen = new Map<string, Seen>(), names = new Map<string, string>(), places: WPlace[] = [];
  for (const a of mine) {
    const top = `${a.provider}/${a.id}`, nets = new Map<string, Set<string>>();
    if (!a.reading.items.length && !a.readAt) continue;
    places.push({ id: top, name: `${W.providers[a.provider]} · ${a.name}`, parent: "" });
    for (const i of a.reading.items) if (i.region && i.net) nets.set(i.region, (nets.get(i.region) ?? new Set()).add(i.net));
    for (const r of new Set(a.reading.items.map((i) => i.region).filter(Boolean))) {
      places.push({ id: `${top}/${r}`, name: W.regions[r] ?? r, parent: top });
      // One network says nothing: only several are worth a level.
      const several = [...(nets.get(r) ?? [])];
      if (several.length > 1) for (const n of several) places.push({ id: `${top}/${r}/${n}`, name: a.reading.nets.find((x) => x.id === n)?.name || W.network(n), parent: `${top}/${r}` });
    }
    for (const i of a.reading.items) {
      const id = idOf(a, i), place = !i.region ? top : i.net && nets.get(i.region)!.size > 1 ? `${top}/${i.region}/${i.net}` : `${top}/${i.region}`;
      const rules = i.groups.flatMap((g) => a.reading.rules[g] ?? []), alerts = i.alerts.filter((x): x is Alert => x !== "open") as Alert[];
      // Reachable from anywhere: it has a public address, and its firewall lets everyone in by a door that should be kept.
      if ((i.alerts.includes("open") || i.facts.address) && rules.some((r) => r.world && DOORS.some((d) => r.low <= d && d <= r.high))) alerts.unshift("open");
      seen.set(id, { id, item: i, account: a, place, alerts, to: [], from: [] });
      // Private addresses are only unique inside one network.
      for (const n of i.aka) if (n !== i.id) names.set(`${a.id}/${i.region}/${n}`, id);
      for (const n of i.aka) if (n !== i.id && !/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(n)) names.set(n, id);
      names.set(`${a.id}/${i.region}/${i.id}`, id);
    }
  }
  const link = (from: Seen, to: string | undefined, how: "sends" | "reaches") => {
    const other = to && to !== from.id ? seen.get(to) : undefined;
    if (!other || from.to.some((x) => x.id === to) || other.to.some((x) => x.id === from.id)) return;
    from.to.push({ id: other.id, how }); other.from.push(from.id);
  };
  for (const s of seen.values()) for (const u of s.item.uses) link(s, names.get(`${s.account.id}/${s.item.region}/${u}`) ?? names.get(u) ?? [...seen.values()].find((x) => x.account === s.account && x.place === s.place && x.item.aka.includes(u))?.id, "sends");
  // Who may reach a database, from the rules of its firewall. It says that the door is open, not that someone passes.
  for (const d of seen.values()) if (d.item.what === "database" || d.item.what === "cache") {
    const from = new Set(d.item.groups.flatMap((g) => (d.account.reading.rules[g] ?? []).flatMap((r) => r.from)));
    if (from.size) for (const s of seen.values()) if (s.account === d.account && s.item.region === d.item.region && s.item.groups.some((g) => from.has(g))) link(s, d.id, "reaches");
  }
  const live = !!change && (change.state === "proposed" || change.state === "running"), coded = change?.coded && (live || (change.state === "done" && mine.some((a) => a.id === change.account && (a.readAt ?? 0) < (change.yesAt ?? 0)))) ? change : undefined;
  // What the code would make is drawn where it would be.
  for (const a of coded?.acts ?? []) if (!seen.has(a.id)) {
    const account = mine.find((x) => x.id === a.account), top = `aws/${a.account}`, place = a.region ? `${top}/${a.region}` : top;
    if (!account) continue;
    if (!places.some((p) => p.id === top)) places.push({ id: top, name: `${W.providers.aws} · ${account.name}`, parent: "" });
    if (a.region && !places.some((p) => p.id === place)) places.push({ id: place, name: W.regions[a.region] ?? a.region, parent: top });
    seen.set(a.id, { id: a.id, item: item(a.id, a.what, a.name, a.region), account, place, alerts: [], to: [], from: [] });
  }
  const planned = new Set((coded?.acts ?? []).filter((x) => x.op === "add").map((x) => x.id));
  for (const [f, t] of coded?.coded?.links ?? []) { const s = seen.get(f); if (s) link(s, t, "sends"); }
  const mark = new Map(live ? change.acts.map((a) => [a.id, a.op === "add" ? ("add" as const) : a.op === "edit" || a.op === "replace" ? ("edit" as const) : a.op === "adopt" ? undefined : ("remove" as const)] as const) : []);
  const going = new Set(change && (change.state === "proposed" || change.state === "running") ? change.acts.filter((a) => mark.get(a.id) === "remove").map((a) => a.id) : []);
  const things = [...seen.values()].map((s): WThing => ({ id: s.id, name: s.item.name, kind: LOOKS[s.item.what], place: s.place, tone: s.alerts.length ? "warn" : undefined, ...(mark.get(s.id) && { change: mark.get(s.id)!, sure: "calculated" as const }) }));
  const links: WLink[] = [...seen.values()].flatMap((s) => s.to.map((t) => ({ from: s.id, to: t.id, tone: going.has(s.id) || going.has(t.id) ? ("cut" as const) : seen.get(t.id)!.alerts.includes("open") ? ("warn" as const) : live && (planned.has(s.id) || planned.has(t.id)) ? ("plan" as const) : undefined })));
  const net = new Set((coded?.coded?.links ?? []).filter(([f]) => f === INTERNET).map(([, t]) => t)), doors = [...seen.values()].filter((s) => s.item.what === "domain" || s.alerts.includes("open") || net.has(s.id));
  if (doors.length) { things.unshift({ id: INTERNET, name: "Internet", kind: "internet", place: "" }); links.push(...doors.map((d): WLink => ({ from: INTERNET, to: d.id, tone: d.alerts.includes("open") ? "warn" : net.has(d.id) ? "plan" : undefined }))); }
  // A suggestion stands apart from what exists.
  if (sketch) {
    const at = (n: string) => (seen.has(n) ? n : `${SKETCH}/${n}`), called = new Set(sketch.links.map(([, t]) => t));
    places.push({ id: SKETCH, name: `${W.idea} · ${sketch.where}`, parent: "" });
    things.push(...sketch.things.map((t): WThing => ({ id: at(t.name), name: t.name, kind: LOOKS[t.kind], place: SKETCH, change: "add", sure: "estimated" })));
    links.push(...sketch.links.filter(([f, t]) => [f, t].every((n) => seen.has(n) || sketch.things.some((x) => x.name === n))).map(([f, t]): WLink => ({ from: at(f), to: at(t), tone: "plan" })));
    const front = sketch.things.filter((t) => ["domain", "cdn", "entry", "api", "site"].includes(t.kind) && !called.has(t.name));
    if (front.length) { if (!things.some((t) => t.id === INTERNET)) things.unshift({ id: INTERNET, name: "Internet", kind: "internet", place: "" }); links.push(...front.map((t): WLink => ({ from: INTERNET, to: at(t.name), tone: "plan" }))); }
  }
  return { places, things, links, seen };
}

/** What could not be read this time, and was there before, is kept: a silence is not a removal. */
export function keep(old: Reading, now: Reading): Reading {
  const lost = new Set(now.lacks.map((l) => `${l.topic} ${l.region}`)), have = new Set(now.items.map((i) => `${i.what} ${i.region} ${i.id}`));
  const more = old.items.filter((i) => (lost.has(`${i.what} ${i.region}`) || (["files", "domain", "cdn"].includes(i.what) && lost.has(`${i.what} `)) || (i.region && lost.has("regions "))) && !have.has(`${i.what} ${i.region} ${i.id}`));
  return { ...now, items: [...now.items, ...more], rules: { ...(lost.size ? old.rules : {}), ...now.rules }, nets: [...now.nets, ...old.nets.filter((n) => lost.size && !now.nets.some((x) => x.id === n.id))] };
}

/** How long what was seen gone stays out, whatever a list still says. After that the list is right: it was made again. */
export const GONE = 10 * 60_000;

const said = (e: unknown) => (e instanceof Trouble ? e.message : new Trouble("failed").message);
interface Job { account: Account; stop: AbortController; done: Promise<void>; over: boolean }

/** The readings go on by themselves, longer than one answer of Claude may last. */
export class Real {
  state: Accounts = { accounts: [] };
  jobs = new Map<string, Job>(); keys?: Key[]; tools?: Record<Program, boolean>; others?: string[]; github?: string;
  /** Work on code that goes on alone, and what came of it. */
  work?: { over: boolean; said: string; done: Promise<void>; awaited: boolean };
  /** Readings that Claude asked for and that outlived its answer. */
  awaited = new Set<string>();
  private regions = new Map<string, string>();
  /** Something needed the computer, and it was closed. */
  wanted = false;
  constructor(private computer: () => Promise<Pc | undefined>, private tell: () => void, readonly pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {}

  async pc(): Promise<Pc> { const pc = await this.computer().catch(() => undefined); if (!pc) { this.wanted = true; throw new Error("the app has NO ACCESS to the computer yet. The person gives it with the button \"Donner l'accès à ce PC\", just above where they write: say so in one sentence and stop. You are called back when it is done. Never ask them to copy files or run commands instead"); } return pc; }

  /** What is installed, and which accounts each sign-in opens. */
  async look(): Promise<Key[]> {
    const pc = await this.pc();
    const [a, c, t] = await Promise.all([pc.has("aws"), pc.has("cf"), pc.has("tofu")]);
    this.tools = { aws: a, cf: c, tofu: t };
    this.others = await pc.found(["gh", "git", "az", "gcloud", "docker", "kubectl", "ssh", "node", "npm", "python", "winget", "wsl"]).catch(() => []);
    this.github = this.others.includes("gh") ? await pc.github().catch(() => undefined) : undefined;
    this.regions = a ? await pc.profiles() : new Map();
    const names = c ? await cloudflare.profiles(pc).catch(() => []) : [];
    const one = async (provider: Provider, key: string, open: () => Promise<aws.Opened[]>): Promise<Key> => { try { return { provider, key, opens: await open() }; } catch (e) { return { provider, key, opens: [], trouble: said(e) }; } };
    this.keys = await Promise.all([...[...this.regions.keys()].map((k) => one("aws", k, async () => [await aws.open(pc, k)])), ...names.map((k) => one("cloudflare", k, () => cloudflare.open(pc, k)))]);
    // A sign-in that has ended says nothing of the account it opens: what was known of it stays.
    const ended = this.keys.filter((k) => k.trouble).map((k) => `${k.provider}/${k.key}`);
    for (const a of this.state.accounts) a.keys = [...new Set([...this.keys.filter((k) => k.provider === a.provider && k.opens.some((o) => o.id === a.id)).map((k) => k.key), ...(a.keys ?? [a.key]).filter((k) => ended.includes(`${a.provider}/${k}`))])];
    this.tell();
    return this.keys;
  }

  /** Starts a reading, or finds the one under way. After a change, only the regions it touched. The key that may do less is used first. */
  async read(provider: Provider, id: string, only?: string[]): Promise<Job> {
    const at = `${provider}/${id}`, running = this.jobs.get(at), known = this.state.accounts.find((a) => a.provider === provider && a.id === id);
    if (running && !running.over) return running;
    if (this.state.change?.state === "running") throw new Error("a change is under way: read it again afterwards");
    // A proposal is about what was seen before.
    if (this.state.change?.state === "proposed" && (this.state.change.acts.some((a) => a.provider === provider && a.account === id) || (provider === "aws" && this.state.change.account === id))) this.state.change = { ...this.state.change, state: "dropped" };
    const open = () => (this.keys ?? []).flatMap((k) => (k.provider === provider ? k.opens.filter((o) => o.id === id).map((o) => ({ key: k.key, ...o })) : [])).sort((a, b) => Number(a.root) - Number(b.root));
    if (!open().length) await this.look();
    const best = open()[0];
    if (!best) throw new Error("no sign-in of this computer opens this account now");
    const pc = await this.pc(), again = this.jobs.get(at);
    if (again && !again.over) return again;
    const before = known?.reading ?? nothing(), account: Account = known ?? { provider, id, name: best.name, key: best.key, root: best.root, reading: nothing() };
    Object.assign(account, { key: best.key, root: best.root, name: best.name, trouble: undefined });
    if (!known) this.state.accounts = [...this.state.accounts, account];
    account.keys = [...new Set([...open().map((o) => o.key), ...(known?.keys ?? [])])];
    const stop = new AbortController(), on = (r: Reading) => { account.reading = known?.readAt ? { ...before, done: r.done, total: r.total } : keep(before, r); this.settle(account); this.tell(); };
    const work = async () => {
      // A sign-in can be moved to another account at any time.
      const now = provider === "aws" ? [await aws.open(pc, best.key)] : await cloudflare.open(pc, best.key);
      if (!now.some((o) => o.id === id)) throw new Trouble("signin");
      const got = provider === "aws" ? await aws.read(pc, best.key, this.regions.get(best.key) ?? "", on, stop.signal, undefined, only) : await cloudflare.read(pc, best.key, id, on, stop.signal);
      const part = provider === "aws" && only, away = (i: { region: string; what?: string }) => !only!.includes(i.region) && !["files", "domain", "cdn"].includes(i.what ?? "");
      account.reading = part ? { ...before, ...((k) => ({ items: [...before.items.filter(away), ...k.items], nets: [...before.nets.filter(away), ...k.nets], rules: { ...before.rules, ...k.rules }, lacks: [...before.lacks.filter((l) => !only!.includes(l.region) && l.region), ...k.lacks] }))(keep({ ...before, items: before.items.filter((i) => !away(i)), nets: before.nets.filter((n) => !away(n)) }, got)) } : keep(before, got); account.readAt = Date.now();
    };
    const job: Job = { account, stop, over: false, done: work().catch((e) => { if (stop.signal.aborted) return; account.reading = account.readAt ? before : account.reading; account.trouble = said(e); }).then(() => { this.settle(account); job.over = true; this.tell(); }) };
    this.jobs.set(at, job);
    this.tell();
    return job;
  }
  /** Started by a button. The person signs in on the page of the provider. */
  async signIn(): Promise<boolean> {
    const door = this.state.door;
    if (!door || door.state === "open") return false;
    this.state.door = { ...door, state: "open" }; this.tell();
    const pc = await this.pc(), ok = await (door.provider === "tofu" ? pc.install() : door.provider === "github" ? pc.githubLogin((code) => { if (this.state.door?.provider === "github" && this.state.door.code !== code) { this.state.door = { ...this.state.door, code }; this.tell(); } }) : pc.login(door.provider === "aws" ? "aws" : "cf", door.key)).catch(() => false);
    if (door.provider === "tofu" && this.tools) this.tools.tofu = ok;
    if (this.state.door?.key !== door.key || this.state.door.provider !== door.provider) return false; // closed meanwhile
    if (door.provider === "github" && ok) this.github = await pc.github().catch(() => undefined);
    this.state.door = ok ? undefined : { ...door, state: "failed" };
    if (ok) this.keys = undefined;
    this.tell();
    return ok;
  }
  /** A command that Claude chose. One known to only read runs now; any other is shown, and waits. */
  async command(program: unknown, args: unknown, why: string, effect: string): Promise<string> {
    const c = check(program, args), j = judge(c.program, c.args), pc = await this.pc();
    if (j.how === "never") throw new Error(`refused: ${j.why}. Find another way, or ask the person to do it themselves`);
    if (!(await pc.found([c.program])).length) throw new Error(`${c.program} is not installed on this computer. You may offer to install it: winget, with this same tool`);
    if (this.state.command?.state === "running") throw new Error("a command is under way");
    if (j.how === "read") {
      const extra = c.program === "aws" ? ["--no-cli-pager", "--no-cli-auto-prompt", ...(c.args.some((a) => /^--output(=|$)/.test(a)) || c.args[0] === "s3" ? [] : ["--output", "json"])] : [];
      const a = await pc.run(c.program, [...c.args, ...extra], 90_000), out = outcome(a);
      this.ran(c, a.ok, out);
      return data(`${c.program} answered`, out);
    }
    this.state.command = { ...c, seq: (this.state.command?.seq ?? 0) + 1, why, effect, removes: j.removes, state: "proposed", proposedAt: Date.now() }; this.state.shown = undefined; this.tell();
    return "This may change something, so NOTHING RAN. The person sees the exact command and a button. Say in one sentence what it is for, and stop: you are called back with its result.";
  }
  private ran(c: { program: string; args: string[] }, ok: boolean, out: string) { this.state.runs = [...(this.state.runs ?? []), { line: clean(lineOf(c.program, c.args)).slice(0, 300), at: Date.now(), ok, out: out.slice(0, 1200) }].slice(-6); this.tell(); }
  /** Called by the button of the person, for the command on the screen, once. */
  async launch(seq: number): Promise<string> {
    const c = this.state.command;
    if (!c || c.seq !== seq || c.state !== "proposed") throw new Error("this command is no longer the one on the screen");
    if (Date.now() - c.proposedAt > 30 * 60_000) { this.state.command = { ...c, state: "dropped" }; this.tell(); throw new Error("old"); }
    if (this.state.change?.state === "running") throw new Error("a change is under way");
    const now = (this.state.command = { ...c, state: "running" }); this.tell();
    const line = clean(lineOf(c.program, c.args)), end = (state: Command["state"], out: string) => { this.state.command = { ...now, state, out: out.slice(0, 3000) }; };
    let out: string;
    try {
      const pc = await this.pc();
      await pc.add(["historique.jsonl"], JSON.stringify({ at: new Date().toISOString(), yes: "button", command: line, why: c.why })); // without a trace, nothing is done
      const a = await pc.run(c.program, c.args, 20 * 60_000);
      out = outcome(a); end(a.ok ? "done" : "failed", out); this.ran(c, a.ok, out);
      await pc.add(["historique.jsonl"], JSON.stringify({ at: new Date().toISOString(), command: line, ok: a.ok, code: a.code })).catch(() => undefined);
    } catch (e) { out = e instanceof Trouble ? e.full : "failed"; end("failed", out); }
    this.keys = undefined; this.tell(); // it may have changed the sign-ins
    // What it changed in an account is read there, never guessed.
    const key = c.args[c.args.indexOf("--profile") + 1], of = c.program === "aws" ? "aws" : c.program === "cf" ? "cloudflare" : undefined;
    for (const a of this.state.accounts) if (a.provider === of && a.readAt && (!c.args.includes("--profile") || (a.keys ?? [a.key]).includes(key!))) await this.read(a.provider, a.id).catch(() => undefined);
    return data(`the person pressed the button and "${line}" ran. ${this.state.command!.state === "done" ? "It ended well" : "It FAILED"}. Its output`, out, 12_000);
  }
  /** The person pressed its name in the conversation. */
  point(name: string, W: Words) {
    const l = [...draw(this.state.accounts, W, this.state.change).seen.values()].filter((s) => s.item.name === name).slice(0, 4);
    if (!l.length) return;
    this.state.shown = { ids: l.map((s) => s.id), title: name, text: [...new Set(l.map((s) => W.what[s.item.what]))].join(", "), ...(l.length === 1 && { open: true as const }) }; this.tell();
  }
  /** What was seen gone leaves the world at once, and no reading brings it back. */
  settle(a: Account, id?: string) {
    const now = Date.now();
    if (id) this.state.gone = [...(this.state.gone ?? []), { id, at: now }];
    this.state.gone = (this.state.gone ?? []).filter((g) => now - g.at < GONE);
    const out = new Set(this.state.gone.map((g) => g.id));
    if (a.reading.items.some((i) => out.has(idOf(a, i)))) a.reading = { ...a.reading, items: a.reading.items.filter((i) => !out.has(idOf(a, i))) };
  }
  region(key: string) { return this.regions.get(key) ?? ""; }
  get busy() { return [...this.jobs.values()].filter((j) => !j.over); }
  forget() { if (this.state.change?.state === "running" || this.state.command?.state === "running") throw new Error("a change is under way"); const { history } = this.state; for (const j of this.busy) j.stop.abort(); this.jobs.clear(); this.awaited.clear(); this.keys = undefined; this.state = { accounts: [], history }; }

  async measure(s: Seen, days: number) { if (s.account.provider !== "aws") throw new Error("only AWS is measured for now"); return aws.measure(await this.pc(), s.account.key, s.item, days); }
}
