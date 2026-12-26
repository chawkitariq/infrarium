import { useState } from "react";
import { call, type Schemas } from "./client";
import { Finder } from "./Finder";
import type { Tree } from "./nest";
import { PlacePicker } from "./Place";
import { language, T, time } from "./text";
import { explain } from "./words";

/** What a person can do with something that was added by hand. */
export function ItemActions({ tree, id, suggested, reload, onGone }: { tree: Tree; id: string; suggested: boolean; reload(): Promise<void>; onGone(): void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [asking, setAsking] = useState(false);
  const thing = tree.things.get(id);
  const it = thing ?? tree.places.get(id)!;
  const [name, setName] = useState(it.name);
  const path = `/world/items/${id}`;
  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    await reload();
    setBusy(false);
  };
  return (
    <section>
      {suggested && <button className="main" disabled={busy} onClick={() => attempt(() => call("POST", `${path}/confirm`))}>{T.confirm}</button>}
      {thing?.host && !suggested && (
        <>
          <p>{thing.askedAt ? T.answered(time(thing.askedAt)) : T.neverAsked}</p>
          {thing.problem && <p className="alert">{T.noAnswer} <small lang="en">{thing.problem}</small></p>}
          <button disabled={busy} onClick={() => attempt(async () => {
            const refused = await window.infrarium.ask(id, language());
            if (refused && refused.code !== "cancelled") throw new Error(explain(refused));
          })}>{thing.askedAt ? T.askAgain : T.ask}</button>
        </>
      )}
      <details>
        <summary>{T.change}</summary>
        <div className="form">
          <form className="row" onSubmit={(e) => { e.preventDefault(); void attempt(() => call("PATCH", path, { name })); }}>
            <label>{T.name}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
            <button disabled={busy || !name.trim() || name === it.name}>{T.save}</button>
          </form>
          <PlacePicker tree={tree} label={T.inside} value={it.parent ?? ""} not={id} onChange={(parent) => attempt(() => call("PATCH", path, { parent }))} />
          {asking ? (
            <div className="ask">
              <p>{thing ? T.forgetThing : T.forgetPlace}</p>
              <div className="row">
                <button className="main" disabled={busy} onClick={() => attempt(async () => { await call("DELETE", path); onGone(); })}>{T.removeYes}</button>
                <button onClick={() => setAsking(false)}>{T.cancel}</button>
              </div>
            </div>
          ) : <button className="link" onClick={() => setAsking(true)}>{T.remove}</button>}
        </div>
      </details>
      {problem && <p role="alert" className="alert">{problem}</p>}
    </section>
  );
}

/** Links a person adds, or an agent suggests. Never drawn as a fact of the code. */
export function HandLinks({ tree, id, readOnly, reload, onSelect }: { tree: Tree; id: string; readOnly: boolean; reload(): Promise<void>; onSelect(id: string): void }) {
  const [kind, setKind] = useState<"connects" | "same_as">("connects");
  const [problem, setProblem] = useState<string>();
  const links = tree.world.links.filter((l) => l.id && (l.from === id || l.to === id));
  const attempt = async (work: () => Promise<unknown>) => {
    setProblem(undefined);
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    await reload();
  };
  if (readOnly && !links.length) return null;
  return (
    <section>
      {links.map((l) => {
        const other = l.from === id ? l.to : l.from;
        return (
          <div key={l.id} className="line">
            <span>{T.linkKind[l.kind] ?? l.kind} <button className="link" onClick={() => onSelect(other)}>{tree.name(other)}</button>{l.label && ` (${l.label})`}{l.suggested && <span className="pill warn">{T.suggestion}</span>}</span>
            {!readOnly && l.suggested && <button className="link" onClick={() => attempt(() => call("POST", `/world/items/${l.id}/confirm`))}>{T.confirm}</button>}
            {!readOnly && <button className="link" onClick={() => attempt(() => call("DELETE", `/world/items/${l.id}`))}>{T.unlink}</button>}
          </div>
        );
      })}
      {!readOnly && <details>
        <summary>{T.addLink}</summary>
        <div className="form">
          <label>{T.linkIs}
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="connects">{T.linkKind.connects}</option>
              <option value="same_as">{T.linkKind.same_as}</option>
            </select>
          </label>
          <Finder tree={tree} label={T.linkTo} not={id} onPick={(to) => attempt(() => call("POST", "/world/items", { sort: "link", kind, from: id, to } satisfies Schemas["NewItem"]))} />
          <p className="small">{T.linkText}</p>
        </div>
      </details>}
      {problem && <p role="alert" className="alert">{problem}</p>}
    </section>
  );
}
