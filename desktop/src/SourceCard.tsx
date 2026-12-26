import { useCallback, useEffect, useState } from "react";
import { call, type Schemas } from "./client";
import type { Scene } from "./layout";
import { language, T, time } from "./text";
import { PlacePicker } from "./Place";
import type { Tree } from "./nest";

const names = (list: Schemas["Connection"][]) => list.map((c) => `${c.provider}:${c.name}`).sort().join("\n");

/** One project and environment: how fresh it is, and what a person can ask of it. */
export function SourceCard({ tree, source, providers, tools, open, onOpen, reload }: {
  tree: Tree;  source: Schemas["Project"]; providers: string[]; tools: Schemas["Tool"][]; open: boolean; onOpen(open: boolean): void; reload(): Promise<void>;
}) {
  const [scene, setScene] = useState<Scene>();
  const [chosen, setChosen] = useState(source.connections);
  const [connections, setConnections] = useState<Schemas["Connection"][]>([]);
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [asking, setAsking] = useState(false);
  const path = `/projects/${source.id}`;

  useEffect(() => {
    if (!open) return;
    call<Schemas["Discovery"]>("GET", "/discover").then((d) => setConnections(d.connections), () => undefined);
  }, [open]);
  // The source object is new each time the world is read again.
  useEffect(() => void (open && call<Scene>("GET", `${path}/scene`).then(setScene, (e: Error) => setProblem(e.message))), [open, path, source]);

  const attempt = useCallback(async (what: string, work: () => Promise<Scene | void>) => {
    setBusy(what);
    setProblem(undefined);
    try {
      const s = await work();
      if (s) setScene(s);
    } catch (e) {
      setProblem((e as Error).message);
    }
    await reload();
    setBusy(undefined);
  }, [reload]);

  // Another connection is another permission, so it is asked for again.
  const trusted = source.trusted && names(source.connections) === names(chosen);
  const offered = providers.filter((p) => connections.some((c) => c.provider === p) || chosen.some((c) => c.provider === p));
  const ready = tools.some((t) => t.found && /tofu|terraform/i.test(t.name));
  const compare = () => attempt(T.comparing, async () => {
    if (!trusted) {
      const refused = await window.infrarium.trust(source.id, chosen, language());
      if (refused) throw new Error(refused);
    }
    return call<Scene>("POST", `${path}/compare`);
  });
  return (
    <details className="source" open={open} onToggle={(e) => e.currentTarget.open !== open && onOpen(e.currentTarget.open)}>
      <summary>{source.name} / {source.environment}{source.problem && <span className="pill warn">!</span>}</summary>
      {open && (
        <div>
          {source.problem && <p className="alert">{T.stale}<small className="code">{source.problem}</small></p>}
          {scene && <p>{scene.comparedAt ? T.compared(time(scene.comparedAt)) : T.notCompared(time(scene.readAt))}</p>}
          {scene && scene.notes.length > 0 && <details><summary>{T.notes(scene.notes.length)}</summary><ul lang="en">{scene.notes.map((n) => <li key={n}>{n}</li>)}</ul></details>}
          {ready ? (
            <>
              {offered.map((provider) => (
                <label key={provider}>{T.connection(provider)}
                  <select
                    value={chosen.find((c) => c.provider === provider)?.name ?? ""}
                    onChange={(e) => setChosen([...chosen.filter((c) => c.provider !== provider), ...(e.target.value ? [{ provider, name: e.target.value }] : [])])}
                  >
                    <option value="">{T.ownSetting}</option>
                    {connections.filter((c) => c.provider === provider).map((c) => <option key={c.name}>{c.name}</option>)}
                  </select>
                </label>
              ))}
              <button className="main" disabled={!!busy} onClick={compare}>{trusted ? T.compare : T.trustCompare}</button>
              <p className="small">{T.compareText}</p>
            </>
          ) : <p className="later">{T.toolMissing}</p>}
          <button disabled={!!busy} onClick={() => attempt(T.reading, () => call<Scene>("POST", `${path}/refresh`))}>{T.reread}</button>
          <PlacePicker tree={tree} label={T.filedIn} value={source.place ?? ""} own onChange={(place) => attempt("…", () => call<void>("PUT", `${path}/place`, { place }).then(() => undefined))} />
          {asking ? (
            <div className="ask">
              <p>{T.removeText}</p>
              <div className="row">
                <button className="main" disabled={!!busy} onClick={() => attempt("…", () => call<void>("DELETE", path).then(() => undefined))}>{T.removeYes}</button>
                <button onClick={() => setAsking(false)}>{T.cancel}</button>
              </div>
            </div>
          ) : <button className="link" disabled={!!busy} onClick={() => setAsking(true)}>{T.remove}</button>}
          <p role="status">{busy ?? ""}</p>
          {problem && <p role="alert" className="alert">{problem}</p>}
        </div>
      )}
    </details>
  );
}
