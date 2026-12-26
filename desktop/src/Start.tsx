import { useEffect, useState } from "react";
import { call, type Schemas } from "./client";

export const TOOL = { opentofu: "OpenTofu", terraform: "Terraform", unknown: "OpenTofu or Terraform" };

export function Start({ projects, onOpen }: { projects: Schemas["Project"][]; onOpen(id: string): void }) {
  const [found, setFound] = useState<Schemas["Detection"]>();
  const [chosen, setChosen] = useState(0);
  const [names, setNames] = useState<Schemas["Discovery"]>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then(setNames, () => undefined), []);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  const pick = () => attempt(async () => {
    const path = await window.infrarium.pickFolder();
    if (!path) return;
    setChosen(0);
    setFound(await call("POST", "/detect", { path }));
  });
  const environment = found?.environments[chosen];
  const add = () => attempt(async () => {
    const { directory, varFile } = environment!;
    onOpen((await call<Schemas["Project"]>("POST", "/projects", { path: found!.path, directory, varFile })).id);
  });

  return (
    <main className="start">
      <div>
        <h1>See your infrastructure as a world</h1>
        <p className="lead">Keep your tools. AI agents run them together, and you watch, set the rules and step in whenever you like.</p>
      </div>
      <div className="cards">
        <section className="card">
          <h2>I have a project</h2>
          <p>Open an OpenTofu or Terraform folder and see it as a world.</p>
          {found && (
            <div className="found">
              <dl>
                <div><dt>Folder</dt><dd>{found.path}</dd></div>
                <div><dt>Tool found</dt><dd>{TOOL[found.tool]}</dd></div>
                {environment && <div><dt>Resources in code</dt><dd>{environment.resources}</dd></div>}
              </dl>
              {environment ? (
                <label>Environment
                  <select value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
                    {found.environments.map((e, i) => <option key={`${e.directory} ${e.varFile}`} value={i}>{e.name}{e.directory === "." ? "" : ` (${e.directory})`}</option>)}
                  </select>
                </label>
              ) : <p>No OpenTofu or Terraform project was found in this folder.</p>}
            </div>
          )}
          {problem && <p role="alert" className="alert">{problem}</p>}
          <div className="row">
            {environment && <button className="main" disabled={busy} onClick={add}>Import, read only</button>}
            <button className={environment ? "" : "main"} disabled={busy} onClick={pick}>{found ? "Choose another folder" : "Choose a folder"}</button>
          </div>
        </section>
        <section className="card">
          <h2>I have a goal</h2>
          <p>Describe your app and budget. Compare designs and prices before anything exists.</p>
          <p className="later">Not built yet. It comes with agents and simulation in later milestones.</p>
        </section>
      </div>
      {projects.length > 0 && (
        <section className="card">
          <h2>Your projects</h2>
          <ul className="projects">
            {projects.map((p) => <li key={p.id}><button onClick={() => onOpen(p.id)}><b>{p.name} / {p.environment}</b><span>{p.path}</span></button></li>)}
          </ul>
        </section>
      )}
      <section className="card">
        <h2>Found on this computer</h2>
        <dl className="names">
          <div><dt>Connections</dt><dd>{names?.connections.map((c) => `${c.name} (${c.provider})`).join(", ") || "None found"}</dd></div>
          <div><dt>SSH hosts</dt><dd>{names?.sshHosts.join(", ") || "None found"}</dd></div>
        </dl>
        <p>Infrarium uses the sign-ins you already have. It saves their names, never the keys.</p>
      </section>
      <p>Importing reads your files and changes nothing. Your project’s own code runs only after you choose “I trust this project”.</p>
    </main>
  );
}
