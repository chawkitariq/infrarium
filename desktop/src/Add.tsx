import { useEffect, useState } from "react";
import { call, type Schemas } from "./client";
import type { Tree } from "./nest";
import { PlacePicker } from "./Place";
import { T } from "./text";

const TOOL = { opentofu: "OpenTofu", terraform: "Terraform", unknown: "OpenTofu / Terraform" };
const PLACES = ["site", "host", "cloud", "account", "region", "network", "group", "service"];

/** Runs one request at a time and says beside the button how it went. */
function useAttempt(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState<string>();
  const attempt = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      const added = await work();
      if (added) {
        await reload();
        setDone(T.added(added));
      }
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  const said = <div role="status">{done && <p className="done">✓ {done}</p>}{problem && <p role="alert" className="alert">{problem}</p>}</div>;
  return { busy, attempt, said };
}

export function Add({ tree, reload }: { tree: Tree; reload(): Promise<void> }) {
  return (
    <>
      <Code tree={tree} reload={reload} />
      <Servers tree={tree} reload={reload} />
      <Hand tree={tree} reload={reload} />
    </>
  );
}

type Props = Parameters<typeof Add>[0];

function Code({ tree, reload }: Props) {
  const [found, setFound] = useState<Schemas["Detection"]>();
  const [chosen, setChosen] = useState(0);
  const { busy, attempt, said } = useAttempt(reload);
  const pick = () => attempt(async () => {
    const path = await window.infrarium.pickFolder();
    if (!path) return;
    setChosen(0);
    setFound(undefined);
    setFound(await call("POST", "/detect", { path }));
  });
  const environment = found?.environments[chosen];
  const known = environment && tree.world.sources.some((s) => s.path === found.path && s.directory === environment.directory && (s.varFile ?? "") === (environment.varFile ?? ""));
  const add = () => attempt(async () => {
    const { directory, varFile } = environment!;
    const p = await call<Schemas["Project"]>("POST", "/projects", { path: found!.path, directory, varFile });
    return `${p.name} / ${p.environment}`;
  });
  return (
    <section className="card">
      <h2>{T.code}</h2>
      <p>{T.codeText}</p>
      {found && (environment ? (
        <>
          <dl>
            <div><dt>{T.folder}</dt><dd>{found.path}</dd></div>
            <div><dt>{T.toolFound}</dt><dd>{TOOL[found.tool]}</dd></div>
            {!environment.problem && <div><dt>{T.inCode}</dt><dd>{environment.resources}</dd></div>}
          </dl>
          <label>{T.environment}
            <select value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
              {found.environments.map((e, i) => <option key={`${e.directory} ${e.varFile}`} value={i}>{e.name}{e.directory === "." ? "" : ` (${e.directory})`}</option>)}
            </select>
          </label>
          {environment.problem && <div role="alert" className="alert">{T.unreadableCode}<small className="code" lang="en">{environment.problem}</small><small>{T.fixThenRetry}</small></div>}
        </>
      ) : <p>{T.noProject}</p>)}
      <div className="row">
        {environment && !environment.problem && <button className="main" disabled={busy || known} onClick={add}>{known ? T.alreadyAdded : T.import}</button>}
        <button disabled={busy} onClick={pick}>{found ? T.chooseOther : T.choose}</button>
      </div>
      {said}
    </section>
  );
}

function Servers({ tree, reload }: Props) {
  const [hosts, setHosts] = useState<string[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [parent, setParent] = useState("");
  const { busy, attempt, said } = useAttempt(reload);
  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then((d) => setHosts(d.sshHosts), () => setHosts([])), []);
  const known = new Set(tree.world.things.map((t) => t.host));
  const add = () => attempt(async () => {
    for (const host of chosen) await call("POST", "/world/items", { sort: "thing", kind: "compute", name: host, host, parent } satisfies Schemas["NewItem"]);
    setChosen([]);
    return chosen.join(", ");
  });
  return (
    <section className="card">
      <h2>{T.servers}</h2>
      {hosts && !hosts.length ? <p>{T.noServers}</p> : (
        <>
          <p>{T.serversText}</p>
          <div className="checks">
            {hosts?.map((h) => (
              <label key={h} className="check">
                <input type="checkbox" disabled={known.has(h)} checked={known.has(h) || chosen.includes(h)} onChange={(e) => setChosen(e.target.checked ? [...chosen, h] : chosen.filter((x) => x !== h))} />
                {h}{known.has(h) && <span className="pill">{T.alreadyAdded}</span>}
              </label>
            ))}
          </div>
          {chosen.length > 0 && <PlacePicker tree={tree} label={T.inside} value={parent} onChange={setParent} />}
          <div className="row"><button disabled={busy || !chosen.length} onClick={add}>{T.addChosen(chosen.length)}</button></div>
        </>
      )}
      {said}
    </section>
  );
}

function Hand({ tree, reload }: Props) {
  const [what, setWhat] = useState("place site");
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const { busy, attempt, said } = useAttempt(reload);
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      const [sort, kind] = what.split(" ") as ["place" | "thing", string];
      await call("POST", "/world/items", { sort, kind, name, parent } satisfies Schemas["NewItem"]);
      setName("");
      return name;
    });
  };
  return (
    <form className="card" onSubmit={add}>
      <h2>{T.hand}</h2>
      <p>{T.handText}</p>
      <div className="fields">
        <label>{T.what}
          <select value={what} onChange={(e) => setWhat(e.target.value)}>
            <optgroup label={T.isPlace}>{PLACES.map((k) => <option key={k} value={`place ${k}`}>{T.kind[k]}</option>)}</optgroup>
            <optgroup label={T.isThing}>{Object.entries(T.thingKind).map(([k, v]) => <option key={k} value={`thing ${k}`}>{v}</option>)}</optgroup>
          </select>
        </label>
        <label>{T.name}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
        <PlacePicker tree={tree} label={T.inside} value={parent} onChange={setParent} />
      </div>
      <div className="row"><button disabled={busy || !name.trim()}>{T.add}</button></div>
      {said}
    </form>
  );
}
