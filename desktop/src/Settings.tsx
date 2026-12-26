import { useEffect, useState } from "react";
import { call, type Schemas } from "./client";
import type { World } from "./nest";
import { T, type Lang } from "./text";
import type { Seen } from "./WorldPage";

export function Settings({ world, status, lang, onLang, onAgain, onSee }: {
  world: World; status?: Schemas["Status"]; lang: Lang; onLang(l: Lang): void; onAgain(): void; onSee(change: Partial<Seen>): void;
}) {
  const [names, setNames] = useState<Schemas["Discovery"]>();
  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then(setNames, () => undefined), []);
  return (
    <main className="sheet">
      <h1>{T.settings}</h1>
      <section className="card">
        <label>{T.language}
          <select value={lang} onChange={(e) => onLang(e.target.value as Lang)}>
            <option value="en">English</option>
            <option value="fr">Français</option>
          </select>
        </label>
        <div className="row"><button onClick={onAgain}>{T.again}</button></div>
      </section>
      <section className="card">
        <h2>{T.sources}</h2>
        <p>{T.sourcesText}</p>
        {world.sources.length ? (
          <ul className="rows">
            {world.sources.map((p) => (
              <li key={p.id}>
                <span><b>{p.name} / {p.environment}</b><small>{p.path}</small></span>
                <span className="pill">{p.trusted ? T.trusted : T.notTrusted}</span>
                <button aria-label={`${T.open} ${p.name} / ${p.environment}`} onClick={() => onSee({ level: "", selected: undefined, filter: {}, source: p.id })}>{T.open}</button>
              </li>
            ))}
          </ul>
        ) : <p>{T.noSource}</p>}
      </section>
      <section className="card">
        <h2>{T.found}</h2>
        <dl>
          <div><dt>{T.connections}</dt><dd>{names?.connections.map((c) => `${c.name} (${c.provider})`).join(", ") || T.none}</dd></div>
          <div><dt>{T.hosts}</dt><dd>{names?.sshHosts.join(", ") || T.none}</dd></div>
          {status?.tools.map((t) => <div key={t.name}><dt>{t.name}</dt><dd>{t.found ? t.version || "✓" : T.notFound}</dd></div>)}
        </dl>
        <p>{T.foundText}</p>
      </section>
      <section className="card">
        <h2>{T.data}</h2>
        <p>{T.dataText}</p>
        <dl><div><dt>{T.version}</dt><dd>{status?.version}</dd></div></dl>
      </section>
    </main>
  );
}
