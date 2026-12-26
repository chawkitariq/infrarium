import { titles, type Link } from "./layout";
import { INTERNET, type Tree, type WorldThing } from "./nest";
import { T, time } from "./text";
import { word } from "./words";

/** What one level holds, in the same words at every depth. */
export function Totals({ of }: { of: Tree["world"]["summary"] }) {
  return (
    <>
      <p>{[of.places > 0 && T.places(of.places), T.things(of.things), of.resources > 0 && T.resources(of.resources)].filter(Boolean).join(" · ")}</p>
      {of.suggested > 0 && <p className="ask-you">{T.suggested(of.suggested)}</p>}
      {of.unreadable > 0 && <p className="ask-you">{T.unreadable(of.unreadable)}</p>}
      <p className="small">{T.unmeasured}{of.oldestRead && ` ${T.readAt(time(of.oldestRead))}`}</p>
    </>
  );
}

export function PlaceDetails({ tree, id, onOpen, onSelect }: { tree: Tree; id: string; onOpen(id: string): void; onSelect(id: string): void }) {
  const place = tree.places.get(id)!;
  const inside = tree.world.places.filter((p) => p.parent === id);
  return (
    <section aria-label={T.details}>
      <div className="title"><h2>{place.name}</h2>{place.suggested ? <span className="pill warn">{T.suggestion}</span> : place.origin === "hand" && <span className="pill">{T.byHand}</span>}</div>
      <p>{T.kind[place.kind] ?? place.kind}</p>
      <Totals of={place.summary} />
      {inside.length > 0 && <dl><div><dt>{T.contains}</dt><dd className="stack">{inside.map((p) => <button key={p.id} className="link" onClick={() => onSelect(p.id)}>{p.name}</button>)}</dd></div></dl>}
      <button className="main" onClick={() => onOpen(id)}>{T.enter}</button>
    </section>
  );
}

export function ThingDetails({ tree, id, shown, onSelect, onOpen }: { tree: Tree; id: string; shown?: string; onSelect(id: string): void; onOpen(id: string): void }) {
  const thing = tree.things.get(id)!;
  const near = tree.world.things.filter((t) => t.source === thing.source && t.prominence !== "detail");
  const title = titles(near);
  const called = (t: WorldThing) => title.get(t.id) ?? (t.source === thing.source ? word(t.name) : t.name);
  const link = (x?: string) => {
    if (!x) return null;
    const t = tree.things.get(x);
    if (x === INTERNET) return <span key={x}>Internet</span>;
    return <button key={x} className="link" onClick={() => onSelect(x)}>{t ? called(t) : tree.name(x)}</button>;
  };
  const ends = (kind: Link["kind"], side: "from" | "to") => tree.world.links.filter((l) => l.kind === kind && l[side === "from" ? "to" : "from"] === id);
  const sent = [...new Set((["routes_to"] as const).flatMap((k) => [...ends(k, "from").map((l) => l.from), ...ends(k, "to").map((l) => l.to)]))];
  const open = ends("allows", "from");
  const details = tree.world.things.filter((t) => t.owner === id);
  const source = tree.world.sources.find((s) => s.id === thing.source);
  const holds = thing.prominence === "zone";
  const rows: [string, React.ReactNode][] = [];
  if (thing.parent) rows.push([T.inside, link(thing.parent)]);
  if (thing.owner) rows.push([T.belongs, link(thing.owner)]);
  if (sent.length) rows.push([T.links, <>{sent.map(link)}</>]);
  if (open.length) rows.push([T.rules, <>{open.map((l) => <span key={`${l.from} ${l.label}`}>{T.accepts(l.label ?? T.portUnknown)} {link(l.from)}</span>)}</>]);
  return (
    <section aria-label={T.details}>
      <div className="title"><h2>{id === INTERNET ? "Internet" : called(thing)}</h2>
        <span className={`pill ${thing.suggested ? "warn" : ""}`}>{thing.suggested ? T.suggestion : thing.origin === "hand" ? T.byHand : T.sure[thing.provenance]}</span></div>
      {shown && shown !== id && <p className="small">{T.shownIn} {link(shown)}.</p>}
      <dl>
        <div><dt>{T.role}</dt><dd>{word(thing.label)}</dd></div>
        {id !== INTERNET && called(thing) !== thing.name && <div><dt>{T.name}</dt><dd>{thing.name}</dd></div>}
        {thing.host && <div><dt>{T.sshName}</dt><dd>{thing.host}</dd></div>}
        {thing.address && <div><dt>{T.state}</dt><dd>{T.life[thing.lifecycle]}</dd></div>}
        {source && <div><dt>{T.environment}</dt><dd>{source.name} / {source.environment}</dd></div>}
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="stack">{v}</dd></div>)}
        {thing.facts.map((f) => (
          <div key={`${f.name} ${f.value}`}><dt>{word(f.name)}</dt><dd>{word(f.value)}{f.provenance !== thing.provenance && <small>{T.sure[f.provenance]}</small>}</dd></div>
        ))}
        {thing.file && <div><dt>{T.written}</dt><dd className="code">{thing.file}:{thing.line}</dd></div>}
        {thing.address && <div><dt>{T.address}</dt><dd className="code">{thing.address}</dd></div>}
      </dl>
      {holds && <button className="main" onClick={() => onOpen(id)}>{T.enter}</button>}
      {details.length > 0 && (
        <details><summary>{T.nDetails(details.length)}</summary>
          <ul>{details.map((d) => <li key={d.id}>{link(d.id)} <span className="small">{word(d.label)}</span></li>)}</ul></details>
      )}
      {id !== INTERNET && <p className="later">{T.notBuilt}</p>}
    </section>
  );
}
