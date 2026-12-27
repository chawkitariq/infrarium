import { ArrowRight, FileCode2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { call, type Schemas } from "./client";
import { useAll, type Kind } from "./common";
import { AISettings, Programs } from "./Connect";
import { Badge, Button, Facts, Line, More, Segmented } from "./ds";
import { sourceName } from "./Source";
import { T, type Lang } from "./text";

export type Mode = "auto" | "light" | "dark";

export function Settings({ lang, onLang, mode, onMode, onAgain, onSource, onConnect, onAgent }: { lang: Lang; onLang(l: Lang): void; mode: Mode; onMode(m: Mode): void; onAgain(): void; onSource(id: string): void; onConnect(k: Kind): void; onAgent(id: string): void }) {
  const { world, status } = useAll(), [names, setNames] = useState<Schemas["Discovery"]>();
  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then(setNames, () => undefined), []);
  return (
    <main className="page">
      <h1 className="h-page">{T.settings}</h1>
      <AISettings onConnect={onConnect} onAgent={onAgent} />
      <section className="stack"><h2 className="h-section">{T.looks}</h2><div className="card stack loose">
        <div className="row wrap"><span className="grow">{T.language}</span><Segmented label={T.language} value={lang} onChange={onLang} options={[{ value: "en", label: "English" }, { value: "fr", label: "Français" }]} /></div>
        <div className="row wrap"><span className="grow">{T.theme}</span><Segmented label={T.theme} value={mode} onChange={onMode} options={[{ value: "auto", label: T.themes.auto! }, { value: "light", label: T.themes.light! }, { value: "dark", label: T.themes.dark! }]} /></div>
      </div></section>
      <section className="stack"><h2 className="h-section">{T.sources}</h2><div className="card rows">
        {world.sources.map((s) => <Line key={s.id} start={<FileCode2 aria-hidden />} title={sourceName(s)} text={s.path} end={<>{s.problem && <Badge tone="warn" icon={TriangleAlert}>{T.toFix}</Badge>}<Badge>{s.trusted ? T.trusted : T.notTrusted}</Badge><ArrowRight aria-hidden /></>} onClick={() => onSource(s.id)} />)}
        {!world.sources.length && <p className="muted" style={{ padding: 12 }}>{T.noSource}</p>}
      </div></section>
      <More title={T.advanced}><div className="stack loose" style={{ padding: "12px 0" }}>
      <Programs onConnect={onConnect} onAgent={onAgent} />
      <section className="stack"><h2 className="h-section">{T.found}</h2><div className="card"><Facts rows={[
        [T.connections, names?.connections.map((c) => `${c.name} (${c.provider})`).join(", ") || T.none], [T.hosts, names?.sshHosts.join(", ") || T.none],
        ...(status?.tools.map((t): [string, string] => [t.name, t.found ? t.version || "✓" : T.notFound]) ?? []),
      ]} /></div><p className="muted small">{T.foundText}</p></section>
      <section className="stack"><h2 className="h-section">{T.data}</h2><p className="muted">{T.dataText} {T.sourcesText}</p></section></div></More>
      <div className="row"><Button variant="ghost" size="sm" onClick={onAgain}>{T.again}</Button><span className="grow" /><span className="muted small">Infrarium {status?.version}</span></div>
    </main>
  );
}
