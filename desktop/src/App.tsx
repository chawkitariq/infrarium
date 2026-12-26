import { useCallback, useEffect, useState } from "react";
import { call, type Schemas } from "./client";
import { Start } from "./Start";
import { ProjectView } from "./ProjectView";

export function App() {
  const [status, setStatus] = useState<Schemas["Status"]>();
  const [projects, setProjects] = useState<Schemas["Project"][]>([]);
  const [open, setOpen] = useState<string>();
  const [problem, setProblem] = useState<string>();

  const load = useCallback(async () => {
    try {
      setProjects(await call("GET", "/projects"));
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void load();
    call<Schemas["Status"]>("GET", "/status").then(setStatus, (e: Error) => setProblem(e.message));
    // Something else, such as an agent on the command line, may import a project.
    return window.infrarium.onEvent((e) => void ((e as Schemas["Event"]).type.startsWith("project.") && load()));
  }, [load]);

  const project = projects.find((p) => p.id === open);
  return (
    <>
      <header>
        <strong>Infrarium</strong>
        {project && (
          <select aria-label="Project" value={project.id} onChange={(e) => setOpen(e.target.value || undefined)}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name} / {p.environment}</option>)}
            <option value="">Open another project…</option>
          </select>
        )}
        <span className="pill">Read only</span>
        {status && !status.protected && <span className="pill warn">Simple mode: rules are advisory</span>}
      </header>
      {problem && <p role="alert" className="alert">{problem}</p>}
      {project
        ? <ProjectView key={project.id} project={project} />
        : <Start projects={projects} onOpen={(id) => void load().then(() => setOpen(id))} />}
    </>
  );
}
