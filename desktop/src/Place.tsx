import { useMemo } from "react";
import type { Tree } from "./nest";
import { T } from "./text";

/** Every place, in its order and depth. With `own`, only those a person added, for what must not follow the code. */
export function PlacePicker({ tree, label, value, own, empty, not, current, onChange }: { tree: Tree; label: string; value: string; empty?: string; own?: boolean; not?: string;
  /** What to call a value that is not in the list, such as a network, several places or one that is gone. */
  current?: string; onChange(id: string): void }) {
  const options = useMemo(() => {
    const byParent = new Map<string, typeof tree.world.places>();
    for (const p of tree.world.places) {
      const up = p.parent && tree.places.has(p.parent) ? p.parent : tree.home(p.id);
      byParent.set(up, [...(byParent.get(up) ?? []), p]);
    }
    const out: { id: string; text: string }[] = [];
    const walk = (up: string, depth: number) => {
      for (const p of byParent.get(up) ?? []) {
        if (p.id === not) continue; // nor what is inside it
        if (!own || tree.chain(p.id).every((x) => tree.places.get(x)?.origin === "hand")) out.push({ id: p.id, text: "\u00a0\u00a0".repeat(depth) + p.name });
        walk(p.id, depth + 1);
      }
    };
    walk("", 0);
    return out;
  }, [tree, own, not]);
  if (!options.length && !value) return null;
  const listed = !value || options.some((o) => o.id === value);
  return (
    <label>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{empty ?? (own ? T.byCode : T.top)}</option>
        {!listed && <option value={value}>{current ?? T.gone}</option>}
        {options.map((o) => <option key={o.id} value={o.id}>{o.text}</option>)}
      </select>
    </label>
  );
}
