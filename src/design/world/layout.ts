// Where everything stands. One continuous world: a level is a part of it, never another picture.
import type { ShapeKind } from "./shapes";

export interface WPlace { id: string; name: string; parent: string }
export interface WThing { id: string; name: string; kind: ShapeKind; place: string; change?: "add" | "remove" | "edit"; /** How well the effect of the change is known */ sure?: Sure; tone?: "warn" | "danger" }
export interface WLink { from: string; to: string; tone?: "warn" | "agent" | "plan" | "cut"; /** What passes there now, from 0 to 1 of what the busiest link carries. Shown by dots that move. */ flow?: number }
/** Calculated by the tool itself, estimated by Infrarium, or known by nobody. */
export type Sure = "calculated" | "estimated" | "unknown";
export interface Box { x: number; z: number; w: number; d: number; y: number; depth: number }
export interface WorldLayout { places: Map<string, Box>; things: Map<string, Box> }

export const ROOT = "", THICK = 0.3, UNIT = 2;
const GAP = 2.3, PAD = 1.5, PITCH = UNIT + GAP, STREET = 3.4;

interface Sized { w: number; d: number; put(x: number, z: number, depth: number): void }

/** Things that send to others stand on the left of them. */
function group(things: WThing[], links: WLink[], out: WorldLayout["things"]): Sized {
  const ids = new Set(things.map((t) => t.id)), rank = new Map(things.map((t) => [t.id, 0]));
  const inner = links.filter((l) => ids.has(l.from) && ids.has(l.to));
  for (let pass = 0; pass < 6; pass++) for (const l of inner) rank.set(l.to, Math.min(6, Math.max(rank.get(l.to)!, rank.get(l.from)! + 1)));
  let columns: WThing[][] = [];
  if (inner.length) for (const t of things) (columns[rank.get(t.id)!] ??= []).push(t);
  else { const n = Math.ceil(Math.sqrt(things.length)); for (let i = 0; i < things.length; i += Math.ceil(things.length / n)) columns.push(things.slice(i, i + Math.ceil(things.length / n))); }
  // A long column folds, so that a big place stays close to a square.
  const most = Math.max(4, Math.ceil(Math.sqrt(things.length)));
  columns = columns.filter(Boolean).flatMap((c) => Array.from({ length: Math.ceil(c.length / most) }, (_, i) => c.slice(i * most, (i + 1) * most)));
  const rows = Math.max(...columns.map((c) => c.length));
  return {
    w: columns.length * PITCH - GAP, d: rows * PITCH - GAP,
    put: (x, z, depth) => columns.forEach((c, i) => c.forEach((t, j) => out.set(t.id, { x: x + i * PITCH, z: z + (j + (rows - c.length) / 2) * PITCH, w: UNIT, d: UNIT, y: depth * THICK, depth }))),
  };
}

export function arrangeWorld(places: WPlace[], things: WThing[], links: WLink[]): WorldLayout {
  const out: WorldLayout = { places: new Map(), things: new Map() };
  const inside = (id: string): Sized[] => {
    const own = things.filter((t) => t.place === id);
    return [...(own.length ? [group(own, links, out.things)] : []), ...places.filter((p) => p.parent === id).map(plate)];
  };
  const plate = (p: WPlace): Sized => {
    const list = inside(p.id);
    const area = list.reduce((s, b) => s + (b.w + GAP) * (b.d + GAP), 0), wide = Math.max(Math.sqrt(area * 1.8), ...list.map((b) => b.w));
    const rows: Sized[][] = [[]];
    let w = 0;
    for (const b of list) {
      if (w && w + b.w > wide) { rows.push([]); w = 0; }
      rows.at(-1)!.push(b);
      w += b.w + GAP;
    }
    const widths = rows.map((r) => r.reduce((s, b) => s + b.w + GAP, -GAP)), depths = rows.map((r) => Math.max(0, ...r.map((b) => b.d)));
    const W = Math.max(UNIT + 1, ...widths) + 2 * PAD, D = Math.max(UNIT, depths.reduce((s, d) => s + d + GAP, -GAP)) + 2 * PAD;
    return {
      w: W, d: D,
      put(x, z, depth) {
        out.places.set(p.id, { x, z, w: W, d: D, y: depth * THICK, depth });
        let rz = z + PAD;
        rows.forEach((r, i) => {
          let rx = x + (W - widths[i]!) / 2;
          for (const b of r) { b.put(rx, rz + (depths[i]! - b.d) / 2, depth + 1); rx += b.w + GAP; }
          rz += depths[i]! + GAP;
        });
      },
    };
  };
  // At the top, places stand on both sides of a street that starts at the Internet.
  const [first, ...rest] = things.some((t) => t.place === ROOT) ? inside(ROOT) : [undefined, ...inside(ROOT)];
  const sides: { w: number; list: Sized[] }[] = [{ w: 0, list: [] }, { w: 0, list: [] }];
  for (const b of rest as Sized[]) { const s = sides[0]!.w <= sides[1]!.w ? sides[0]! : sides[1]!; s.list.push(b); s.w += b.w + GAP * 1.6; }
  first?.put(0, -first.d / 2, 0);
  sides.forEach((s, i) => { let x = first ? first.w + GAP * 1.6 : 0; for (const b of s.list) { b.put(x, i ? STREET / 2 : -STREET / 2 - b.d, 0); x += b.w + GAP * 1.6; } });
  return out;
}

export function boundsOf(l: WorldLayout, id: string): Box {
  const one = l.places.get(id) ?? l.things.get(id);
  if (one) return one;
  const all = [...l.places.values(), ...l.things.values()];
  if (!all.length) return { x: -5, z: -5, w: 10, d: 10, y: 0, depth: 0 };
  const x = Math.min(...all.map((b) => b.x)), z = Math.min(...all.map((b) => b.z));
  return { x, z, w: Math.max(...all.map((b) => b.x + b.w)) - x, d: Math.max(...all.map((b) => b.z + b.d)) - z, y: 0, depth: 0 };
}

/** From a to b along straight streets, leaving and arriving at the edge of each. */
export function route(a: Box, b: Box): [number, number][] {
  const ax = a.x + a.w / 2, az = a.z + a.d / 2, bx = b.x + b.w / 2, bz = b.z + b.d / 2;
  const right = b.x >= a.x + a.w, left = a.x >= b.x + b.w;
  const overlap = Math.min(a.z + a.d, b.z + b.d) - Math.max(a.z, b.z);
  if (right || left) {
    const from: [number, number] = [right ? a.x + a.w : a.x, az], to: [number, number] = [right ? b.x : b.x + b.w, bz];
    if (overlap > 0 && (a.w > UNIT || b.w > UNIT)) { const z = (Math.max(a.z, b.z) + Math.min(a.z + a.d, b.z + b.d)) / 2; return [[from[0], z], [to[0], z]]; }
    if (Math.abs(az - bz) < 0.1) return [from, to];
    if (overlap > 0 || (a.w <= UNIT && b.w <= UNIT)) { const m = (from[0] + to[0]) / 2; return [from, [m, az], [m, bz], to]; }
    return [from, [bx, az], [bx, bz > az ? b.z : b.z + b.d]];
  }
  const down = bz > az, m = down ? (a.z + a.d + b.z) / 2 : (b.z + b.d + a.z) / 2;
  return Math.abs(ax - bx) < 0.1 ? [[ax, down ? a.z + a.d : a.z], [bx, down ? b.z : b.z + b.d]] : [[ax, down ? a.z + a.d : a.z], [ax, m], [bx, m], [bx, down ? b.z : b.z + b.d]];
}
