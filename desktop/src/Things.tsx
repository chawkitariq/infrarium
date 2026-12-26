// The panels beside the world: what a thing or a place is, and what a person can do with it.
import { ArrowRight, Check, FileCode2, Globe, Link2, MessageCircle, TriangleAlert, Unlink } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { shapeOfThing, trouble, type Atlas } from "./atlas";
import { call, type Schemas } from "./client";
import { PlaceField, useAll, useAttempt } from "./common";
import { Avatar, Badge, Banner, Button, Facts, Field, Input, Line, More, Panel, Search, Segmented } from "./ds";
import { Model } from "./ds/world/Model";
import { find, INTERNET, type WorldThing } from "./nest";
import { sourceName } from "./Source";
import { ago, did, language, T, time } from "./text";
import { explain, openPorts, word } from "./words";

interface Going { onVisit(id: string): void; onClose(): void; onBack?: ReactNode }
type Row = [string, ReactNode];
/** A value that is known another way than the rest, such as a planned size, says so. */
const fact = (t: WorldThing) => (f: WorldThing["facts"][number]): Row => [word(f.name), f.provenance === t.provenance ? word(f.value) : <span key={f.name}>{word(f.value)} <Badge>{T.sure[f.provenance]}</Badge></span>];
const written = (t: WorldThing): Row[] => [...(t.file ? [[T.written, <span key="w" className="code">{t.file}:{t.line}</span>] as Row] : []), ...(t.address ? [[T.address, <span key="a" className="code">{t.address}</span>] as Row] : [])];

export function ThingPanel({ id, onVisit, onClose, onBack, onAsk }: Going & { id: string; onAsk?(): void }) {
  const { atlas, tree, theme, world, example } = useAll(), t = tree.things.get(id)!;
  const names = (ids: (string | undefined)[]) => [...new Set(ids)].filter((x) => x !== undefined).map((x, i) => <span key={x}>{i > 0 && ", "}{x === id ? atlas.name(x) : <button type="button" className="link" style={{ textDecoration: "underline" }} onClick={() => onVisit(x)}>{atlas.name(x)}</button>}</span>);
  const links = (kinds: string[], end: "from" | "to") => world.links.filter((l) => !l.id && kinds.includes(l.kind) && l[end] === id);
  const source = world.sources.find((s) => s.id === t.source), own = trouble(t), why = own ?? atlas.why.get(id), called = atlas.name(id), drawn = atlas.drawn(id), open = atlas.open.get(id), outside = id === INTERNET;
  const from = links(["routes_to"], "to").map((l) => l.from), to = links(["routes_to"], "from").map((l) => l.to), allows = links(["allows"], "to");
  const details = world.things.filter((x) => x.owner === id && x.id !== id);
  const rows: Row[] = [
    ...(!outside && (t.host || !own) ? [[T.state, t.host ? (t.askedAt ? T.answered(time(t.askedAt)) : T.neverAsked) : t.origin === "hand" ? T.byHand : T.life[t.lifecycle]] as Row] : []),
    ...(from.length ? [[T.receives, names(from)] as Row] : []), ...(to.length ? [[T.sends, names(to)] as Row] : []),
    ...allows.filter((l) => l.from !== INTERNET).map((l): Row => [T.accepts(l.label ?? "port not known"), names([l.from])]),
    ...(open ? [[T.accessShort, <Badge key="open" tone="warn" icon={Globe}>{openPorts(open)}</Badge>] as Row] : []),
  ];
  return (
    <Panel title={outside ? "Internet" : called} sub={outside ? word(t.label) : [word(t.label), source?.environment].filter(Boolean).join(" · ")} start={drawn === id ? <Model kind={shapeOfThing(t)} theme={theme} size={48} /> : undefined} onClose={onClose} onBack={onBack}
      footer={!outside && !example && onAsk ? <Button full icon={MessageCircle} onClick={onAsk}>{T.askAbout}</Button> : undefined}>
      {t.suggested && <Suggested id={id} name={called} onGone={onClose} />}
      {why && <Banner tone="warn" icon={TriangleAlert}>{t.problem ? <>{t.askedAt ? T.noAnswer : T.noAnswerEver} <span className="small" lang="en">{t.problem}</span></> : why}</Banner>}
      {drawn && drawn !== id && <p className="muted">{T.shownIn} {names([drawn])}.</p>}
      {!!rows.length && <Facts rows={rows} />}
      {(from.length > 0 || to.length > 0 || allows.length > 0) && <p className="muted small">{T.rulesOnly}</p>}
      {t.facts.length > 0 && <Facts rows={t.facts.slice(0, 4).map(fact(t))} />}
      {t.host && !example && !t.suggested && <AskServer thing={t} />}
      {!outside && <HandLinks id={id} onVisit={onVisit} />}
      {!outside && <More title={T.technical}><Facts rows={[
        [T.where, atlas.where(id) || T.all], ...(called !== t.name ? [[T.name, t.name] as Row] : []), ...(t.owner ? [[T.belongs, names([t.owner])] as Row] : []), ...(t.host ? [[T.sshName, t.host] as Row] : []),
        ...t.facts.slice(4).map(fact(t)), [T.knownFrom, t.origin === "hand" ? T.byHand : T.sure[t.provenance]],
        ...(source ? [[T.source, sourceName(source)] as Row] : []), ...written(t),
      ]} /></More>}
      {details.length > 0 && <More title={T.nDetails(details.length)}>{details.map((d) => <Line key={d.id} title={d.name} text={[word(d.label), trouble(d)].filter(Boolean).join(" · ")} onClick={() => onVisit(d.id)} />)}</More>}
      {!outside && !example && <History target={id} />}
      {t.origin === "hand" && !example && !outside && <Manage key={id} id={id} onGone={onClose} />}
    </Panel>
  );
}

/** What one level holds, in the same words at every depth. */
export function PlacePanel({ level, atlas, onVisit, onClose, onSource, onSuggestions }: Going & { level: string; atlas: Atlas; onSource(id: string): void; onSuggestions(): void }) {
  const { tree, world, example } = useAll(), spot = atlas.spot(level), place = tree.places.get(level), zone = tree.things.get(level), why = zone && trouble(zone);
  const suggested = world.things.filter((t) => t.suggested && atlas.within(t.id, level)).length + world.places.filter((p) => p.suggested && p.id !== level && atlas.within(p.id, level)).length;
  const read = new Set(atlas.blocks.filter((t) => atlas.within(t.id, level)).map((t) => t.source)), sources = world.sources.filter((s) => !level || read.has(s.id));
  const count = spot?.count ?? atlas.blocks.filter((t) => t.id !== INTERNET).length, open = spot ? spot.open : atlas.open.size, places = [...atlas.spots.values()].filter((s) => s.id !== level && atlas.within(s.id, level)).length;
  return (
    <Panel title={spot?.name ?? T.all} sub={spot?.what ?? T.allText} onClose={onClose}>
      {place?.suggested && <Suggested id={level} name={place.name} onGone={onClose} />}
      {zone?.suggested && <Suggested id={level} name={zone.name} onGone={onClose} />}
      {why && <Banner tone="warn" icon={TriangleAlert}>{why}</Banner>}
      <Facts rows={[
        ...(zone && !why ? [[T.state, zone.origin === "hand" ? T.byHand : T.life[zone.lifecycle]] as Row] : []),
        ...(places ? [[T.placesInside, places] as Row] : []), [T.elements, count], ...(open ? [[T.openToInternet, <Badge key="o" tone="warn" icon={Globe}>{open}</Badge>] as Row] : []),
        ...(suggested ? [[T.toConfirm, <button key="s" type="button" className="link" onClick={onSuggestions}><Badge tone="agent">{suggested}</Badge></button>] as Row] : []),
        ...(zone ? zone.facts.map(fact(zone)) : []),
      ]} />
      {!example && sources.length > 0 && <div><h3 className="h-section">{T.sourcesHere}</h3>{sources.map((s) => <Line key={s.id} start={<FileCode2 aria-hidden />} title={sourceName(s)} text={s.problem ? T.unreadableOne : s.trusted ? T.trusted : T.readOnlySource} end={s.problem ? <Badge tone="warn" icon={TriangleAlert}>{T.toFix}</Badge> : <ArrowRight aria-hidden />} onClick={() => onSource(s.id)} />)}</div>}
      {(place || zone) && <HandLinks id={level} also={atlas.joined(level)} onVisit={onVisit} />}
      {zone && written(zone).length > 0 && <More title={T.technical}><Facts rows={written(zone)} /></More>}
      {!example && (place || zone) && <History target={level} />}
      {place?.origin === "hand" && !example && <Manage key={level} id={level} onGone={onClose} />}
    </Panel>
  );
}

function Suggested({ id, name, onGone }: { id: string; name: string; onGone(): void }) {
  const { example } = useAll(), { busy, attempt, said } = useAttempt();
  return <div className="stack"><Banner tone="agent" icon={MessageCircle}>{T.suggestionText(name)}</Banner>
    {!example && <div className="row"><Button variant="primary" icon={Check} busy={busy} onClick={() => attempt(() => call("POST", `/world/items/${id}/confirm`))}>{T.confirm}</Button>
      <Button variant="ghost" disabled={busy} onClick={() => attempt(() => call("DELETE", `/world/items/${id}`).then(onGone))}>{T.notThis}</Button></div>}{said}</div>;
}

function AskServer({ thing }: { thing: WorldThing }) {
  const { busy, attempt, said } = useAttempt();
  return <div className="stack"><Button full busy={busy} onClick={() => attempt(async () => {
    const refused = await window.infrarium.ask(thing.id, language());
    if (refused && refused.code !== "cancelled") throw new Error(explain(refused));
  })}>{thing.askedAt ? T.askAgain : T.ask}</Button>{said}</div>;
}

/** Who did what to it. Nothing is shown when nothing is known. */
function History({ target }: { target: string }) {
  const { world } = useAll(), [list, setList] = useState<Schemas["Event"][]>([]);
  useEffect(() => {
    let here = true;
    void call<Schemas["Event"][]>("GET", `/activity?target=${encodeURIComponent(target)}&limit=20`).then((l) => here && setList(l), () => undefined);
    return () => void (here = false);
  }, [target, world]);
  const told = list.filter(did).slice(0, 6);
  if (!told.length) return null;
  return <More title={T.history}>{told.map((e) => { const who = e.agentName ?? (e.actor === "engine" ? "Infrarium" : T.youPlain); return <div key={e.seq} className="line still"><Avatar name={who} person={e.actor === "human"} /><span className="grow"><b>{did(e)}</b><small>{who} · {ago(e.time)}</small></span></div>; })}</More>;
}

/** What a person can do with something that was added by hand. */
function Manage({ id, onGone }: { id: string; onGone(): void }) {
  const { tree } = useAll(), thing = tree.things.get(id), it = thing ?? tree.places.get(id)!;
  const [name, setName] = useState(it.name), [asking, setAsking] = useState(false), { busy, attempt, said } = useAttempt(), path = `/world/items/${id}`;
  return (
    <More title={T.change}><div className="stack" style={{ paddingTop: 8 }}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void attempt(() => call("PATCH", path, { name })); }}>
        <Field label={T.name}>{(p) => <Input {...p} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</Field>
        {name !== it.name && <Button type="submit" busy={busy} disabled={!name.trim()}>{T.save}</Button>}
      </form>
      <PlaceField label={T.inside} value={it.parent ?? ""} current={it.parent && tree.name(it.parent)} not={id} onChange={(parent) => attempt(() => call("PATCH", path, { parent }))} />
      {asking ? <div className="stack"><p>{thing ? T.forgetThing : T.forgetPlace}</p><div className="row"><Button variant="danger" busy={busy} onClick={() => attempt(async () => { await call("DELETE", path); onGone(); })}>{T.removeYes}</Button><Button variant="ghost" onClick={() => setAsking(false)}>{T.cancel}</Button></div></div>
        : <div><Button size="sm" variant="ghost" onClick={() => setAsking(true)}>{T.remove}</Button></div>}
      {said}
    </div></More>
  );
}

/** Links a person adds, or an agent suggests. Never drawn as a fact of the code. */
function HandLinks({ id, also = [id], onVisit }: { id: string; /** The other places it stands for. */ also?: string[]; onVisit(id: string): void }) {
  const { atlas, tree, example } = useAll(), { busy, attempt, said } = useAttempt();
  const [adding, setAdding] = useState(false), [kind, setKind] = useState<"connects" | "same_as">("connects"), [q, setQ] = useState("");
  const links = tree.world.links.filter((l) => l.id && (also.includes(l.from) || also.includes(l.to))), detail = !!tree.things.get(id)?.owner;
  const hits = q.trim() ? find(tree, q, (t) => word(t.label), 7, atlas.name).filter((h) => h.id !== id).slice(0, 6) : [];
  if (!links.length && (example || detail)) return null;
  return (
    <div className="stack tight">
      {links.length > 0 && <h3 className="h-section">{T.links}</h3>}
      {links.map((l) => { const other = also.includes(l.from) ? l.to : l.from; return (
        <div key={l.id} className="line still"><Link2 aria-hidden /><span className="grow"><b><button type="button" className="link" onClick={() => onVisit(other)}>{atlas.name(other)}</button></b><small>{T.linkKind[l.kind] ?? l.kind}{l.label && ` · ${l.label}`} · {l.suggested ? T.suggestion : T.byHand}</small></span>
          {!example && l.suggested && <Button size="sm" disabled={busy} onClick={() => attempt(() => call("POST", `/world/items/${l.id}/confirm`))}>{T.confirm}</Button>}
          {!example && <Button size="sm" variant="ghost" icon={Unlink} aria-label={T.unlink} title={T.unlink} disabled={busy} onClick={() => attempt(() => call("DELETE", `/world/items/${l.id}`))} />}</div>); })}
      {!example && !detail && (adding ? (
        <div className="card stack">
          <Segmented full label={T.linkIs} value={kind} onChange={(k: typeof kind) => setKind(k)} options={[{ value: "connects", label: T.linkKind.connects! }, { value: "same_as", label: T.linkKind.same_as! }]} />
          <Search label={T.linkTo} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
          <div>{hits.map((h) => <Line key={h.id} title={h.name} text={[h.what, h.where].filter(Boolean).join(" · ")} disabled={busy} onClick={() => attempt(() => call("POST", "/world/items", { sort: "link", kind, from: id, to: h.id } satisfies Schemas["NewItem"])).then((ok) => { if (ok) { setAdding(false); setQ(""); } })} />)}{q.trim() && !hits.length && <p className="muted">{T.searchNone}</p>}</div>
          <p className="muted small">{T.linkText}</p><div><Button size="sm" variant="ghost" onClick={() => setAdding(false)}>{T.cancel}</Button></div>
        </div>
      ) : <div><Button size="sm" variant="ghost" icon={Link2} onClick={() => setAdding(true)}>{T.addLink}</Button></div>)}
      {said}
    </div>
  );
}
