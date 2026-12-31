// A made-up shop that behaves like a real one: visitors, limits, costs, data that can be lost. Every number is invented.
// It knows nothing of the screen nor of Claude. tests/data/shop.json holds a long walk with its expected results, and a test keeps to it.
export interface Place { id: string; name: string; parent: string }
export interface Thing { id: string; name: string; kind: string; place: string; size?: string; why?: string; data?: string; follows?: string; backup?: boolean; public?: boolean; cost: number }
export interface Link { from: string; to: string; share: number }
export interface World { places: Place[]; things: Thing[]; links: Link[] }
export interface Check { errors: number; ms: number; why: string[]; loads: Record<string, number>; visits: Record<string, number>; flows: Record<string, number> }
export interface Op { do: string; id?: string; name?: string; kind?: string; place?: string; size?: string; why?: string; from?: string; to?: string; shares?: Record<string, number> }
export interface Ask { what: "delete" | "cut" | "open" | "budget"; text: string }
export interface Step { title: string; text: string; button?: string; ops: Op[]; asks: Ask[]; cost: number; after: World }
export interface Plan { seq: number; request: string; understood: string; mustStayTrue: string; how: string; assumed: string; steps: Step[]; done: number; state: "proposed" | "running" | "finished" | "stopped"; yes: Record<number, string> }
export interface Moment { title: string; text: string; world: World; check: Check; cost: number; deleted?: boolean }
export interface Precedent { id: number; place: string; situation: string; decision: string; reason: string; result: string; corrected?: boolean }
export interface State { now: World; budget: number; plan?: Plan; past: Moment[]; precedents: Precedent[]; shown: { seq: number; ids: string[]; title: string; text: string }; seq: number }

export const VISITORS = "visitors", PEAK = 3.2;
export const WEEK: [string, number][] = [["weekday, now", 1], ["weekday evening", 1.3], ["weekend afternoon", 1.8], ["weekend evening", PEAK], ["night", 0.15]];
const USUAL = 300, FAR = 12; // visitors a minute now; links in a row, so that a loop ends

interface Kind { prices: number[]; limits?: number[]; shares?: boolean; needs?: boolean; data?: boolean }
const same = (n: number) => [n, n, n];
const KINDS: Record<string, Kind> = {
  visitors: { prices: same(0), shares: true }, domain: { prices: same(5), shares: true }, entry: { prices: same(20), shares: true }, firewall: { prices: same(15), shares: true },
  server: { prices: [35, 70, 140], limits: [500, 1200, 3000], needs: true }, container: { prices: same(45), needs: true }, model: { prices: same(60), needs: true },
  database: { prices: [55, 95, 190], limits: [500, 1200, 3000], data: true }, storage: { prices: same(10), data: true },
};
const kindOf = (k: string): Kind | undefined => (Object.hasOwn(KINDS, k) ? KINDS[k] : undefined);
const nth = (s?: string) => ["S", "M", "L"].indexOf(s ?? "");
const thing = (w: World, id?: string) => w.things.find((t) => t.id === id), place = (w: World, id?: string) => w.places.find((p) => p.id === id);
const from = (w: World, id: string) => w.links.filter((l) => l.from === id);

export function nameOf(w: World, id: string): string {
  const t = thing(w, id), p = place(w, t ? t.place : id);
  return t ? (p ? `${t.name} (${p.name})` : t.name) : p?.name ?? id;
}
export const costOf = (w: World) => w.things.reduce((sum, t) => sum + t.cost, 0);

/** What is measured from the outside, and inside each thing. */
export function check(w: World, times = 1): Check {
  const c: Check = { errors: 0, ms: 0, why: [], loads: {}, visits: {}, flows: {} };
  const walk = (id: string, v: number, depth: number) => {
    const t = thing(w, id);
    if (!t || depth > FAR || !v) return;
    c.visits[id] = (c.visits[id] ?? 0) + v;
    for (const l of from(w, id)) {
      const part = KINDS[t.kind]!.shares ? (v * l.share) / 100 : v, key = `${l.from}>${l.to}`;
      if (part > 0) { c.flows[key] = (c.flows[key] ?? 0) + part / (USUAL * times); walk(l.to, part, depth + 1); }
    }
  };
  walk(VISITORS, USUAL * times, 0);
  for (const t of w.things) { const limits = KINDS[t.kind]!.limits; if (limits) c.loads[t.id] = Math.round((100 * (c.visits[t.id] ?? 0)) / limits[nth(t.size)]!); }
  const say = (s: string) => { if (!c.why.includes(s)) c.why.push(s); };
  // bad: the part of the visitors, from 0 to 1, who get nothing.
  const attempt = (id: string, depth: number): [bad: number, ms: number] => {
    const t = thing(w, id);
    if (!t) { say(`something is linked to ${id}, which does not exist`); return [1, 0]; }
    if (depth > FAR) { say(`${nameOf(w, id)} is in a loop`); return [1, 0]; }
    const k = KINDS[t.kind]!;
    let bad = 0, ms = 0;
    if (k.shares) {
      let left = 100;
      for (const l of from(w, id)) if (l.share) { const [b, m] = attempt(l.to, depth + 1); bad += (b * l.share) / 100; ms += (m * l.share) / 100; left -= l.share; }
      if (left > 0) { bad += left / 100; say(`${left}% of the visitors of ${nameOf(w, id)} are sent nowhere`); }
      return [bad, ms + 10];
    }
    ms = 40;
    if (k.data && !t.data) { say(`${nameOf(w, id)} is empty`); return [1, ms]; }
    const load = (c.loads[id] ?? 0) / 100;
    if (load > 0.85) {
      ms += (load - 0.85) * 2200;
      say(`${nameOf(w, id)} is at ${c.loads[id]}% of what it can take`);
      if (load > 1.6) bad = Math.min(0.6, (load - 1.6) / 3);
    }
    if (k.needs) for (const l of from(w, id)) { const [b, m] = attempt(l.to, depth + 1); bad = 1 - (1 - bad) * (1 - b); ms += m; }
    return [bad, ms];
  };
  const [bad, ms] = attempt(VISITORS, 0);
  c.errors = Math.round(bad * 1000) / 10; c.ms = Math.round(ms / 10) * 10;
  return c;
}

const fail = (s: string): never => { throw new Error(s); };

function one(w: World, o: Op, asks: Ask[]): void {
  const need = (id?: string) => thing(w, id) ?? fail(`nothing has the id "${id ?? ""}"`);
  const fresh = () => {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(o.id ?? "")) fail(`"${o.id ?? ""}" cannot be an id: use lower case letters, digits and dashes`);
    if (thing(w, o.id) || place(w, o.id)) fail(`the id "${o.id}" is taken`);
    if (!o.name?.trim()) fail("a name is missing");
  };
  switch (o.do) {
    case "add_place":
      fresh();
      if (o.place && !place(w, o.place)) fail(`no place has the id "${o.place}"`);
      w.places.push({ id: o.id!, name: o.name!, parent: o.place ?? "" });
      return;
    case "add": {
      fresh();
      const k = kindOf(o.kind ?? "") ?? fail(`"${o.kind ?? ""}" is not a kind`), size = o.size || "S";
      if (o.kind === VISITORS) fail(`"${o.kind}" is not a kind`);
      if (!place(w, o.place)) fail(`no place has the id "${o.place ?? ""}"`);
      if (!o.why?.trim()) fail(`${o.name} has no reason to exist: say why`);
      if (nth(size) < 0) fail("the size is S, M or L");
      w.things.push({ id: o.id!, name: o.name!, kind: o.kind!, place: o.place!, why: o.why, cost: k.prices[nth(size)]!, ...(k.limits && { size }) });
      return;
    }
    case "remove": {
      const p = place(w, o.id);
      if (p) {
        const held = w.things.find((t) => t.place === p.id) ?? w.places.find((q) => q.parent === p.id);
        if (held) fail(`${p.name} still holds ${held.name}`);
        w.places = w.places.filter((q) => q !== p);
        return;
      }
      const t = need(o.id);
      if (t.kind === VISITORS) fail("the visitors are not yours to remove");
      if (t.data) {
        let left = t.backup ? "a backup is kept for 30 days" : "nothing else holds them: they are lost for good";
        for (const x of w.things) {
          if (x !== t && x.data === t.data) left = `${nameOf(w, x.id)} holds a copy`;
          if (x.follows === t.id) delete x.follows;
        }
        asks.push({ what: "delete", text: `the data of ${nameOf(w, t.id)} are deleted; ${left}` });
      }
      w.things = w.things.filter((x) => x !== t);
      // What sent something there still tries: only what it sent itself goes with it.
      w.links = w.links.filter((l) => !(l.from === t.id || (l.to === t.id && !l.share && KINDS[thing(w, l.from)?.kind ?? ""]?.shares)));
      return;
    }
    case "resize": {
      const t = need(o.id);
      if (!t.size || nth(o.size) < 0) fail(`${t.name} has no such size`);
      t.size = o.size; t.cost = KINDS[t.kind]!.prices[nth(o.size)]!;
      return;
    }
    case "link": {
      const a = need(o.from), b = need(o.to), k = KINDS[a.kind]!, out = from(w, a.id);
      if (a === b || b.kind === VISITORS || k.data) fail(`${a.name} does not ask anything of ${b.name}: a link goes from what asks to what answers`);
      if (!out.some((l) => l.to === b.id)) w.links.push({ from: a.id, to: b.id, share: k.shares && !out.length ? 100 : 0 }); // the first receives everybody, the next nobody yet
      return;
    }
    case "unlink": {
      const n = w.links.length;
      w.links = w.links.filter((l) => !(l.from === o.from && l.to === o.to));
      if (n === w.links.length) fail(`no link goes from "${o.from ?? ""}" to "${o.to ?? ""}"`);
      return;
    }
    case "visitors": {
      const t = need(o.from), out = from(w, t.id), shares = Object.entries(o.shares ?? {}).map(([id, s]) => [id, Number(s)] as const);
      if (!KINDS[t.kind]!.shares) fail(`${t.name} does not share visitors out`);
      for (const [id, s] of shares) if (!(s >= 0) || !Number.isInteger(s) || !out.some((l) => l.to === id)) fail(`${t.name} is not linked to "${id}"`);
      const sum = shares.reduce((a, [, s]) => a + s, 0);
      if (sum !== 100) fail(`the shares make ${sum}, not 100`);
      for (const l of out) l.share = shares.find(([id]) => id === l.to)?.[1] ?? 0;
      return;
    }
    case "copy_data": {
      const a = need(o.from), b = need(o.to);
      if (!a.data || a.kind !== b.kind) fail(`the data of ${a.name} cannot go into ${b.name}`);
      if (b.data && b.data !== a.data) asks.push({ what: "delete", text: `the data of ${nameOf(w, b.id)} are replaced` });
      b.data = a.data; b.follows = a.id;
      return;
    }
    case "stop_copy": {
      const t = need(o.id), v = check(w).visits;
      if (t.follows && v[t.id]! > 0 && v[t.follows]! > 0) asks.push({ what: "cut", text: `visitors use ${nameOf(w, t.id)} and ${nameOf(w, t.follows)}, which no longer hold the same data` });
      delete t.follows;
      return;
    }
    case "backup": {
      const t = need(o.id);
      if (!t.data) fail(`${t.name} holds no data`);
      t.backup = true;
      return;
    }
    case "expose": case "protect": {
      const t = need(o.id);
      if (o.do === "expose") { t.public = true; asks.push({ what: "open", text: `${nameOf(w, t.id)} can be reached by anyone` }); } else delete t.public;
      return;
    }
    default: fail("unknown operation");
  }
}

/** The world after the operations; the one before stays as it is. first is the world before the whole plan: what was already bad then is not a cut. */
export function doAll(w: World, ops: Op[], budget: number, first: World): [World, Ask[]] {
  const n = structuredClone(w), asks: Ask[] = [];
  ops.forEach((o, i) => { try { one(n, o, asks); } catch (e) { fail(`operation ${i + 1} (${o.do}): ${(e as Error).message}`); } });
  for (const [times, when] of [[1, "now"], [PEAK, "on weekend evenings"]] as const) {
    const a = Math.max(check(w, times).errors, check(first, times).errors), b = check(n, times);
    if (b.errors > a + 0.5) { asks.push({ what: "cut", text: `${b.errors.toFixed(0)}% of the visitors get nothing ${when}: ${b.why.join("; ")}` }); break; }
  }
  const c = costOf(n);
  if (c > budget && c > costOf(w)) asks.push({ what: "budget", text: `${c} dollars a month, over the budget of ${budget}` });
  return [n, asks];
}

/** What a careful colleague would point out in a world. */
export function doubts(w: World): string[] {
  const out: string[] = [], now = check(w), peak = check(w, PEAK);
  for (const t of w.things) {
    const k = KINDS[t.kind]!, used = w.links.some((l) => l.from === t.id || l.to === t.id);
    if (t.kind !== VISITORS) {
      if (!used) out.push(`${nameOf(w, t.id)} is linked to nothing and costs ${t.cost} dollars a month`);
      else if ((k.shares || k.limits) && !now.visits[t.id]) out.push(`no visitor reaches ${nameOf(w, t.id)}, which costs ${t.cost} dollars a month`);
    }
    if (t.public && t.data) out.push(`${nameOf(w, t.id)} holds data and is open to anyone`);
    if (t.kind === "database" && t.data && !t.backup) out.push(`${nameOf(w, t.id)} has no backup`);
  }
  if (peak.why.length) out.push(`on weekend evenings a page takes ${peak.ms} ms and ${peak.errors.toFixed(0)}% of the visitors get nothing: ${peak.why.join("; ")}`);
  return out;
}

/** The shop of a made-up company. */
export function first(): World {
  const w: World = { places: [{ id: "cloudflare", name: "Cloudflare", parent: "" }, { id: "paris", name: "AWS Paris", parent: "" }], things: [{ id: VISITORS, name: "Tes visiteurs", kind: VISITORS, place: "", cost: 0 }], links: [] };
  const add = (id: string, name: string, kind: string, at: string, why: string, size?: string): Op => ({ do: "add", id, name, kind, place: at, why, size });
  for (const o of [
    add("domain", "boutique.example", "domain", "cloudflare", "Le nom que les clients tapent"), add("paris-entry", "Entrée", "entry", "paris", "Reçoit les clients de la boutique"),
    add("paris-shop", "Boutique", "server", "paris", "Le site de vente", "M"), add("paris-orders", "Commandes", "database", "paris", "Garde les commandes et les clients", "S"),
    add("paris-images", "Images", "storage", "paris", "Les photos des produits"), add("paris-test", "Ancien test", "server", "paris", "Un essai du printemps dernier", "S"),
    ...[[VISITORS, "domain"], ["domain", "paris-entry"], ["paris-entry", "paris-shop"], ["paris-shop", "paris-orders"], ["paris-shop", "paris-images"]].map(([a, b]): Op => ({ do: "link", from: a, to: b })),
  ]) one(w, o, []);
  thing(w, "paris-orders")!.data = "orders"; thing(w, "paris-images")!.data = "pictures";
  return w;
}
export const fresh = (): State => ({ now: first(), budget: 400, past: [], precedents: [], shown: { seq: 0, ids: [], title: "", text: "" }, seq: 0 });

const moment = (s: State, title: string, text: string): Moment => ({ title, text, world: s.now, check: check(s.now), cost: costOf(s.now) });
const active = (p?: Plan) => p?.state === "proposed" || p?.state === "running";

/** Tries every step on a copy, and keeps the plan only when all can be done. */
export function propose(s: State, p: Pick<Plan, "request" | "understood" | "mustStayTrue" | "how" | "assumed"> & { steps: Pick<Step, "title" | "text" | "button" | "ops">[] }): void {
  for (const [what, v] of Object.entries({ understood: p.understood, must_stay_true: p.mustStayTrue, how: p.how, assumed: p.assumed })) if (!v.trim()) fail(`${what} is empty: the person needs it to see whether you understood`);
  if (!p.steps.length) fail("a plan has at least one step");
  let w = s.now;
  const steps = p.steps.map((x, i): Step => {
    try { const [after, asks] = doAll(w, x.ops, s.budget, s.now); w = after; return { ...x, after, asks, cost: costOf(after) }; } catch (e) { return fail(`step ${i + 1} (${x.title}): ${(e as Error).message}`); }
  });
  s.plan = { ...p, steps, seq: ++s.seq, state: "proposed", done: 0, yes: {} };
  s.past = [moment(s, "", "")];
}
/** Which yes is missing before the next step: the plan (0) or a step. */
export function waits(p?: Plan): number | undefined {
  if (!p || !active(p) || p.done >= p.steps.length) return undefined;
  if (!p.yes[0]) return 0;
  return p.steps[p.done]!.asks.length && !p.yes[p.done + 1] ? p.done + 1 : undefined;
}
/** Keeps the yes of the person for what is waited for, and only that. */
export function agree(s: State, plan: number, step: number, how: string): void {
  if (s.plan?.seq !== plan) fail("this plan was replaced");
  if (waits(s.plan) !== step) fail("nothing waits for this yes");
  s.plan!.yes[step] = how;
}
export function next(s: State): void {
  const p = s.plan;
  if (!p || !active(p)) return fail("no plan is under way: propose one first");
  if (p.done >= p.steps.length) fail("every step is done: check the result, then close the plan");
  if (waits(p) !== undefined) fail("waits for the person");
  const x = p.steps[p.done]!, [after, asks] = doAll(s.now, x.ops, s.budget, s.now);
  s.now = after; p.done++; p.state = "running";
  s.past.push({ ...moment(s, x.title, x.text), ...(asks.some((a) => a.what === "delete") && { deleted: true }) });
}
export function back(s: State): void {
  const n = s.past.length;
  if (s.plan?.state !== "running" || n < 2) fail("there is no step to undo");
  if (s.past[n - 1]!.deleted) fail("the last step deleted data: it cannot be undone");
  s.past.pop(); s.now = s.past[n - 2]!.world;
  delete s.plan!.yes[s.plan!.done]; s.plan!.done--;
}
export function close(s: State, title: string, text: string): void {
  if (!active(s.plan)) fail("no plan is under way");
  s.plan!.state = s.plan!.done === s.plan!.steps.length ? "finished" : "stopped";
  s.past.push(moment(s, title, text));
}
