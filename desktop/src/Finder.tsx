import { useId, useMemo, useRef, useState } from "react";
import { find, type Tree } from "./nest";
import { T } from "./text";
import { word } from "./words";

/** Finds anything, at every level. The arrows and Enter are enough. */
export function Finder({ tree, onPick, input: given, label = T.search, not }: { tree: Tree; onPick(id: string): void; input?: React.RefObject<HTMLInputElement | null>; label?: string; not?: string }) {
  const own = useRef<HTMLInputElement>(null);
  const input = given ?? own;
  const list = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const hits = useMemo(() => find(tree, text, (t) => word(t.label)).filter((h) => h.id !== not), [tree, text, not]);
  const pick = (id: string) => {
    onPick(id);
    setText("");
    input.current?.blur();
  };
  return (
    <div className="finder">
      <input ref={input} type="search" role="combobox" aria-expanded={!!text} aria-controls={list} aria-activedescendant={hits[at] && `${list}${at}`} aria-label={label} placeholder={label} value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); }}
        onBlur={(e) => !e.relatedTarget?.closest(".finder") && setText("")}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setAt((at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % Math.max(hits.length, 1));
          } else if (e.key === "Enter" && hits[at]) pick(hits[at].id);
          else if (e.key === "Escape") {
            setText("");
            e.currentTarget.blur();
          }
        }} />
      {text && (
        <ul id={list} role="listbox" aria-label={label}>
          {hits.map((h, i) => (
            <li key={h.id} id={`${list}${i}`} role="option" aria-selected={i === at} tabIndex={-1} onClick={() => pick(h.id)}>
              <b>{h.name}</b><small>{[h.what, h.where].filter(Boolean).join(" · ")}</small>
            </li>
          ))}
          {!hits.length && <li className="none">{T.searchNone}</li>}
        </ul>
      )}
    </div>
  );
}
