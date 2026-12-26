import { titles, type Link, type Scene, type Thing } from "./layout";
import { STATE } from "./ProjectView";

const SOURCE: Record<string, string> = {
  live: "Live", delayed: "Checked, may be older", declared: "From your code", planned: "Planned", simulated: "Simulated", estimated: "Estimated",
};

export function Inspector({ scene, id, onSelect }: { scene: Scene; id?: string; onSelect(id: string): void }) {
  const thing = scene.things.find((t) => t.id === id);
  if (!thing) return <section><h2>Pick something</h2><p>Choose a block in the world, or open the list, to see what it does.</p></section>;
  const by = new Map(scene.things.map((t) => [t.id, t]));
  const title = titles(scene.things.filter((t) => t.prominence !== "detail"));
  const link = (t?: Thing) => t && <button key={t.id} className="link" onClick={() => onSelect(t.id)}>{title.get(t.id) ?? t.name}</button>;
  const pick = (kind: Link["kind"], side: "from" | "to") => scene.links.filter((l) => l.kind === kind && l[side === "from" ? "to" : "from"] === id);
  const rows: [string, React.ReactNode][] = [];
  const sent = [...pick("routes_to", "from").map((l) => l.from), ...pick("routes_to", "to").map((l) => l.to)];
  if (thing.parent) rows.push(["Inside", link(by.get(thing.parent))]);
  if (thing.owner) rows.push(["Belongs to", link(by.get(thing.owner))]);
  if (sent.length) rows.push(["Links", <>{[...new Set(sent)].map((x) => link(by.get(x)))}</>]);
  const open = pick("allows", "from");
  if (open.length) rows.push(["Rules", <>{open.map((l) => <span key={l.from}>Accepts port {l.label ?? "not known"} from {link(by.get(l.from))}</span>)}</>]);
  const details = scene.things.filter((t) => t.owner === id);
  return (
    <section aria-label="Details">
      <div className="title"><h2>{title.get(thing.id) ?? thing.name}</h2><span className="pill">{SOURCE[thing.provenance]}</span></div>
      <dl>
        <div><dt>Role</dt><dd>{thing.label}</dd></div>
        {title.has(thing.id) && title.get(thing.id) !== thing.name && <div><dt>Name</dt><dd>{thing.name}</dd></div>}
        {thing.address && <div><dt>State</dt><dd>{STATE[thing.lifecycle]}</dd></div>}
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="stack">{v}</dd></div>)}
        {thing.facts.map((f) => (
          <div key={f.name}><dt>{f.name}</dt><dd>{f.value}{f.provenance !== thing.provenance && <small>{SOURCE[f.provenance]}</small>}</dd></div>
        ))}
        {thing.file && <div><dt>Written in</dt><dd className="code">{thing.file}:{thing.line}</dd></div>}
        {thing.address && <div><dt>Address</dt><dd className="code">{thing.address}</dd></div>}
      </dl>
      {details.length > 0 && (
        <details><summary>{details.length} {details.length === 1 ? "detail" : "details"}</summary>
          <ul>{details.map((d) => <li key={d.id}>{link(d)} <span className="small">{d.label}</span></li>)}</ul></details>
      )}
      <p className="later">Health, cost and history are not built yet.</p>
    </section>
  );
}
