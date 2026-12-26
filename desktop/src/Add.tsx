import { useState } from "react";
import { call, type Schemas } from "./client";
import { T } from "./text";

const TOOL = { opentofu: "OpenTofu", terraform: "Terraform", unknown: "OpenTofu / Terraform" };

export function Add({ onBack, onAdded }: { onBack(): void; onAdded(source: string): Promise<void> }) {
  const [found, setFound] = useState<Schemas["Detection"]>();
  const [chosen, setChosen] = useState(0);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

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
    setFound(undefined);
    setFound(await call("POST", "/detect", { path }));
  });
  const environment = found?.environments[chosen];
  const add = () => attempt(async () => {
    const { directory, varFile } = environment!;
    await onAdded((await call<Schemas["Project"]>("POST", "/projects", { path: found!.path, directory, varFile })).id);
  });
  return (
    <main className="sheet">
      <button className="link" onClick={onBack}>‹ {T.back}</button>
      <h1>{T.addTitle}</h1>
      <p className="lead">{T.addText}</p>
      <section className="card">
        {found && (environment ? (
          <>
            <dl>
              <div><dt>{T.folder}</dt><dd>{found.path}</dd></div>
              <div><dt>{T.toolFound}</dt><dd>{TOOL[found.tool]}</dd></div>
              <div><dt>{T.inCode}</dt><dd>{environment.resources}</dd></div>
            </dl>
            <label>{T.environment}
              <select value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
                {found.environments.map((e, i) => <option key={`${e.directory} ${e.varFile}`} value={i}>{e.name}{e.directory === "." ? "" : ` (${e.directory})`}</option>)}
              </select>
            </label>
          </>
        ) : <p>{T.noProject}</p>)}
        <div className="row">
          {environment && <button className="main" disabled={busy} onClick={add}>{T.import}</button>}
          <button className={environment ? "" : "main"} disabled={busy} onClick={pick}>{found ? T.chooseOther : T.choose}</button>
        </div>
        {problem && <p role="alert" className="alert">{problem}</p>}
      </section>
    </main>
  );
}
