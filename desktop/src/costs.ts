// What things cost each month, in words. The engine works out the numbers; nothing is calculated here but sums.
import type { Atlas } from "./atlas";
import type { Schemas } from "./client";
import { INTERNET } from "./nest";
import { language, T } from "./text";

/** A price as the person gave it, to the cent. */
export const exact = (v: number, currency: string) => new Intl.NumberFormat(language(), { style: "currency", currency }).format(v);
/** Amounts by currency, which are never added together, and how many prices are not known. */
export interface Sum { known: Map<string, number>; unknown: number }

/** Cents matter below ten, and only there. */
export const money = (v: number, currency: string, signed = false) => new Intl.NumberFormat(language(), {
  style: "currency", currency, minimumFractionDigits: Math.abs(v) < 10 && v % 1 ? 2 : 0, maximumFractionDigits: Math.abs(v) < 10 ? 2 : 0, signDisplay: signed ? "exceptZero" : "auto",
}).format(v);

const amounts = (s: Sum) => [...s.known].filter(([, v]) => v !== 0).map(([c, v]) => money(v, c)).join(" + ");
/** Short, for the world: an amount, or that it is not known. */
export const short = (s: Sum) => (amounts(s) ? `≈ ${amounts(s)}` : s.unknown ? T.priceUnknown.toLowerCase() : T.noCost.toLowerCase());
/** Whole: an unknown price is always said, never counted as nothing. */
export const full = (s: Sum) => (!amounts(s) ? (s.unknown ? T.priceUnknown : T.noCost) : `${T.eachMonth(amounts(s))}${s.unknown ? `, ${T.unknownFor(s.unknown)}` : ""}`);

/** The costs of the world, for what is drawn: a detail with a price counts for what it belongs to. */
export class Bill {
  private readonly by = new Map<string, Sum>();
  constructor(readonly costs: Schemas["Costs"], private readonly atlas: Atlas) {
    for (const c of costs.items) {
      const on = atlas.drawn(c.id) ?? "", s = this.by.get(on) ?? { known: new Map<string, number>(), unknown: 0 };
      if (c.monthly === undefined || !c.currency) s.unknown++;
      else s.known.set(c.currency, (s.known.get(c.currency) ?? 0) + c.monthly);
      this.by.set(on, s);
    }
  }
  /** Of one drawn thing. Nothing when it has no price to speak of. */
  of = (id: string) => this.by.get(id);
  /** Of all that a place holds. */
  in(level: string): Sum {
    const all: Sum = { known: new Map(), unknown: 0 };
    for (const [id, s] of this.by) if (!level || (id && id !== INTERNET && this.atlas.within(id, level))) {
      all.unknown += s.unknown;
      for (const [c, v] of s.known) all.known.set(c, (all.known.get(c) ?? 0) + v);
    }
    return all;
  }
}

/** What a change adds to the bill, or takes from it. */
export function difference(p: Pick<Schemas["ChangePreview"], "costs" | "costUnknown">): string {
  const moved = p.costs.map((c) => [c.currency, c.monthly - (c.before ?? 0)] as const).filter(([, v]) => Math.abs(v) >= 0.005), unknown = p.costUnknown ? T.unknownFor(p.costUnknown) : "";
  if (moved.length) return `${T.eachMonth(moved.map(([c, v]) => money(v, c, true)).join(", "))}${unknown && `, ${unknown}`}`;
  return p.costUnknown ? T.priceUnknown : T.unchanged;
}
