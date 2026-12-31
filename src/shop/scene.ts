// From what is known of the shop to what the world draws. One sign has one meaning: hatched is not there yet or about to go.
import type { WLink, WPlace, WThing } from "../design/world/layout";
import type { ShapeKind } from "../design/world/shapes";
import type { Check, Scene } from "./shown";

export const SHAPE: Record<string, ShapeKind> = { visitors: "internet", domain: "gateway", entry: "balancer", server: "server", container: "app", database: "database", storage: "storage", model: "other", firewall: "firewall" };
export const BUSY = 85, COPY = 0.35;

export interface Drawing { places: WPlace[]; things: WThing[]; links: WLink[] }

/** One world, or the difference between two: what comes, what goes, what grows. */
export function draw(now: Scene, check: Check, next?: Scene): Drawing {
  const later = new Map(next?.things.map((t) => [t.id, t])), here = new Map(now.things.map((t) => [t.id, t])), all = [...now.things, ...(next?.things.filter((t) => !here.has(t.id)) ?? [])];
  const change = (id: string): WThing["change"] => { if (!next) return undefined; const a = here.get(id), b = later.get(id); return !a ? "add" : !b ? "remove" : a.size !== b.size ? "edit" : undefined; };
  const things = all.map((t): WThing => ({ id: t.id, name: t.name, kind: SHAPE[t.kind] ?? "other", place: t.place, change: change(t.id), sure: change(t.id) ? "estimated" : undefined, tone: (check.loads[t.id] ?? 0) > BUSY ? "warn" : undefined }));
  const key = (l: { from: string; to: string }) => `${l.from}>${l.to}`, old = new Set(now.links.map(key));
  const links = [...now.links, ...(next?.links.filter((l) => !old.has(key(l))) ?? [])].map((l): WLink => ({ from: l.from, to: l.to, flow: check.flows[key(l)] || undefined, tone: old.has(key(l)) ? undefined : "agent" }));
  // Data that follow others arrive all the time.
  for (const t of now.things as (Scene["things"][number] & { follows?: string })[]) if (t.follows && here.has(t.follows)) links.push({ from: t.follows, to: t.id, flow: COPY });
  const places = [...now.places, ...(next?.places.filter((p) => !now.places.some((q) => q.id === p.id)) ?? [])];
  return { places, things, links };
}

/** Everything inside a place, at any depth. */
export function within(d: Drawing, place: string): WThing[] {
  const inside = new Set([place]);
  for (let more = true; more;) { more = false; for (const p of d.places) if (inside.has(p.parent) && p.parent && !inside.has(p.id)) { inside.add(p.id); more = true; } }
  return d.things.filter((t) => inside.has(t.place));
}

/** The share of the visitors, out of 100, that reach each entry. */
export function shares(s: Scene, c: Check): { id: string; name: string; share: number }[] {
  const total = c.visits.visitors || 1;
  return s.things.filter((t) => t.kind === "entry").map((t) => ({ id: t.id, name: s.places.find((p) => p.id === t.place)?.name ?? t.name, share: Math.round((100 * (c.visits[t.id] ?? 0)) / total) }));
}
