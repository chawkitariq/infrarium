import { useCallback, useEffect, useMemo, useState } from "react";
import { call, type Schemas } from "./client";
import { Inspector } from "./Inspector";
import { arrange, type Scene } from "./layout";
import { WithoutWorld, World, type View } from "./World";

export const STATE: Record<Schemas["Thing"]["lifecycle"], string> = {
  declared: "In your code, not compared yet",
  present: "Exists as in your code",
  create: "In your code, does not exist yet",
  update: "Exists, but differs from your code",
  replace: "Exists, your code would replace it",
  delete: "Exists, but is not in your code",
};

const time = (t: string) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function ProjectView({ project }: { project: Schemas["Project"] }) {
  const [scene, setScene] = useState<Scene>();
  const [view, setView] = useState<View>("3d");
  const [access, setAccess] = useState(false);
  const [list, setList] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [profile, setProfile] = useState(project.awsProfile ?? "");
  const [profiles, setProfiles] = useState<string[]>([]);
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const path = `/projects/${project.id}`;

  const attempt = useCallback(async (what: string, work: () => Promise<Scene | void>) => {
    setBusy(what);
    setProblem(undefined);
    try {
      const s = await work();
      if (s) setScene(s);
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(undefined);
  }, []);
  useEffect(() => void attempt("Opening", () => call<Scene>("GET", `${path}/scene`)), [attempt, path]);
  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then((d) => setProfiles(d.awsProfiles), () => undefined), []);
  useEffect(() => window.infrarium.onEvent((e) => {
    const { type, projectId } = e as Schemas["Event"];
    if (projectId === project.id && (type === "compare.finished" || type === "project.read"))
      void call<Scene>("GET", `${path}/scene`).then(setScene, () => undefined);
  }), [path, project.id]);

  const layout = useMemo(() => scene && arrange(scene), [scene]);
  // Another AWS profile is another permission, so it is asked for again.
  const trusted = project.trusted && (project.awsProfile ?? "") === profile;
  const compare = () => attempt("Comparing. The first time, this downloads your project’s providers.", async () => {
    if (!trusted) {
      const refused = await window.infrarium.trust(project.id, profile || undefined);
      if (refused) throw new Error(refused);
    }
    return call<Scene>("POST", `${path}/compare`);
  });
  const counts = useMemo(() => {
    const n: Record<string, number> = {};
    for (const t of scene?.things ?? []) if (t.address) n[t.lifecycle] = (n[t.lifecycle] ?? 0) + 1;
    return n;
  }, [scene]);

  if (!scene || !layout) return <main className="wait">{problem ? <p role="alert" className="alert">{problem}</p> : "Opening…"}</main>;
  const things = scene.things.filter((t) => t.address);
  return (
    <div className="project">
      <main>
        <div className="bar">
          <h1>{project.name}</h1>
          <div className="switch" role="group" aria-label="View">
            <button aria-pressed={!list && view === "3d"} onClick={() => { setView("3d"); setList(false); }}>3D</button>
            <button aria-pressed={!list && view === "2d"} onClick={() => { setView("2d"); setList(false); }}>2D</button>
            <button aria-pressed={list} onClick={() => setList(true)}>List</button>
          </div>
          <button aria-pressed={access} disabled={list} onClick={() => setAccess(!access)}>Show who can reach what</button>
        </div>
        {list ? (
          <div className="list">
            <table>
              <caption>All {things.length} resources</caption>
              <thead><tr><th>Name</th><th>What it is</th><th>State</th><th>Address in the code</th></tr></thead>
              <tbody>
                {things.map((t) => (
                  <tr key={t.id} aria-selected={t.id === selected}>
                    <td><button className="link" onClick={() => setSelected(t.id)}>{t.name}</button></td>
                    <td>{t.label}</td><td>{STATE[t.lifecycle]}</td><td className="code">{t.address}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <WithoutWorld fallback={<p role="alert" className="alert">This computer could not draw the world. The list shows everything.</p>}>
            <World layout={layout} view={view} access={access} selected={selected} onSelect={setSelected} />
          </WithoutWorld>
        )}
        <div className="below">
          <p>
            <b>{access ? "Who can reach what" : "Possible paths"}</b>{" "}
            {access ? "Orange arrows show the ports your rules open." : "Dashed arrows show where your code sends traffic. This is not measured traffic."}
          </p>
          <p className="keys">
            {Object.entries(counts).map(([k, n]) => <span key={k} className={`key ${k}`}><i aria-hidden />{n} {STATE[k as keyof typeof STATE].toLowerCase()}</span>)}
          </p>
        </div>
      </main>
      <aside>
        {problem && <p role="alert" className="alert">{problem}</p>}
        <Inspector scene={scene} id={selected} onSelect={setSelected} />
        <section>
          <h2>Your code and what exists</h2>
          <p>{scene.comparedAt ? `Compared ${time(scene.comparedAt)}.` : `Read from your files ${time(scene.readAt)}. Not compared with what exists.`}</p>
          {scene.notes.length > 0 && <details><summary>{scene.notes.length} {scene.notes.length === 1 ? "note" : "notes"} about what could not be read</summary><ul>{scene.notes.map((n) => <li key={n}>{n}</li>)}</ul></details>}
          {profiles.length > 0 && (
            <label>AWS profile
              <select value={profile} onChange={(e) => setProfile(e.target.value)}>
                <option value="">The project’s own setting</option>
                {profiles.map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
          )}
          <button className="main" disabled={!!busy} onClick={compare}>{trusted ? "Compare with what exists" : "I trust this project, compare"}</button>
          <button disabled={!!busy} onClick={() => attempt("Reading", () => call<Scene>("POST", `${path}/refresh`))}>Read the files again</button>
          <p role="status">{busy ? `${busy}…`.replace(".…", ".") : ""}</p>
          <p className="small">Comparing works in a private copy. It creates, changes and destroys nothing.</p>
        </section>
      </aside>
    </div>
  );
}
