// The panels beside the world: what a thing or a place is, and what a person can do with it.
import { ArrowRight, Check, FileCode2, Globe, Link2, MessageCircle, TriangleAlert, Unlink } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { shapeOfThing, trouble, type Atlas } from "./atlas";
import { call, type Schemas } from "./client";
import { exact, full, money } from "./costs";
import { PlaceField, useAll, useAttempt } from "./common";
import { Avatar, Badge, Banner, Button, Facts, Field, Input, Line, More, Panel, Search, Segmented, Select } from "./ds";
import { Model } from "./ds/world/Model";
import { find, INTERNET, type WorldThing } from "./nest";
import { who } from "./Changes";
import { placeName } from "./regions";
import { sourceName } from "./Source";
import { ago, day, did, language, T, time } from "./text";
import { explain, openPorts, word } from "./words";

interface Going { onVisit(id: string): void; onClose(): void; onBack?: ReactNode }
type Row = [string, ReactNode];
/** A value that is known another way than the rest, such as a planned size, says so. */
const fact = (t: WorldThing) => (f: WorldThing["facts"][number]): Row => [word(f.name), f.provenance === t.provenance ? word(f.value) : <span key={f.name}>{word(f.value)} <Badge>{T.sure[f.provenance]}</Badge></span>];
const written = (t: WorldThing): Row[] => [...(t.file ? [[T.written, <span key="w" className="code">{t.file}:{t.line}</span>] as Row] : []), ...(t.address ? [[T.address, <span key="a" className="code">{t.address}</span>] as Row] : [])];

export function ThingPanel({ id, onVisit, onClose, onBack, onAsk }: Going & { id: string; onAsk?(): void }) {
  const { atlas, tree, theme, world, example, bill } = useAll(), t = tree.things.get(id)!, [pricing, setPricing] = useState(false);
  const cost = bill?.costs.items.find((c) => c.id === id), all = bill?.of(id);
  const names = (ids: (string | undefined)[]) => [...new Set(ids)].filter((x) => x !== undefined).map((x, i) => <span key={x}>{i > 0 && ", "}{x === id ? atlas.name(x) : <button type="button" className="link" style={{ textDecoration: "underline" }} onClick={() => onVisit(x)}>{atlas.name(x)}</button>}</span>);
  const links = (kinds: string[], end: "from" | "to") => world.links.filter((l) => !l.id && kinds.includes(l.kind) && l[end] === id);
  const source = world.sources.find((s) => s.id === t.source), own = trouble(t), why = own ?? atlas.why.get(id), called = atlas.name(id), drawn = atlas.drawn(id), open = atlas.open.get(id), outside = id === INTERNET;
  const from = links(["routes_to"], "to").map((l) => l.from), to = links(["routes_to"], "from").map((l) => l.to), allows = links(["allows"], "to").filter((l) => l.from !== INTERNET), reaches = links(["allows"], "from").map((l) => l.to);
  // Only between things that are drawn. The rest is a technical detail.
  const block = (x: string) => atlas.drawn(x) === x && x !== id && !atlas.spots.has(x), reachedBy = allows.map((l) => l.from).filter((x) => block(x) && !from.includes(x)), canReach = reaches.filter((x) => block(x) && !to.includes(x));
  const details = world.things.filter((x) => x.owner === id && x.id !== id), hand = t.origin === "hand";
  const rows: Row[] = [
    ...(!outside && (t.host || !own) ? [[T.state, t.host ? (t.askedAt ? T.answered(time(t.askedAt)) : t.problem ? T.noAnswerShort : T.neverAsked) : hand ? T.byHand : T.life[t.lifecycle]] as Row] : []),
    ...(from.length ? [[T.receives, names(from)] as Row] : []), ...(reachedBy.length ? [[T.reachedBy, names(reachedBy)] as Row] : []),
    ...(to.length ? [[T.sends, names(to)] as Row] : []), ...(canReach.length && !outside ? [[T.canReach, names(canReach)] as Row] : []),
    ...(open ? [[T.accessShort, <Badge key="open" tone="warn" icon={Globe}>{openPorts(open)}</Badge>] as Row] : !outside && !hand && t.prominence === "block" ? [[T.accessShort, T.noOpening] as Row] : []),
    ...(all && cost ? [[T.cost, cost.source === "own" ? T.ownPrice(exact(cost.monthly!, cost.currency!)) : all.unknown && !all.known.size && !example ? <span key="c">{T.priceUnknown} · <button type="button" className="link" style={{ textDecoration: "underline" }} onClick={() => setPricing(true)}>{T.givePrice}</button></span> : full(all)] as Row] : []),
  ];
  return (
    <Panel title={outside ? "Internet" : called} sub={outside ? undefined : [word(t.label), source?.environment].filter(Boolean).join(" · ")} start={drawn === id ? <Model kind={shapeOfThing(t)} theme={theme} size={48} /> : undefined} onClose={onClose} onBack={onBack}
      footer={!outside && !example && onAsk ? <Button full variant={t.suggested ? undefined : "primary"} icon={MessageCircle} onClick={onAsk}>{T.askAbout}</Button> : undefined}>
      {t.suggested && <Suggested id={id} name={called} onGone={onClose} />}
      {(outside || (t.prominence === "block" && T.role[t.kind])) && <p>{outside ? T.role.internet : T.role[t.kind]}</p>}
      {why && <Banner tone="warn" icon={TriangleAlert}>{t.problem ? <>{t.askedAt ? T.noAnswer : T.noAnswerEver} <span className="small" lang="en">{t.problem}</span></> : why}</Banner>}
      {drawn && drawn !== id && <p className="muted">{T.shownIn} {names([drawn])}.</p>}
      {!!rows.length && <Facts rows={rows} />}
      {pricing && cost && <OwnPrice cost={cost} onDone={() => setPricing(false)} />}
      {t.host && !example && !t.suggested && <AskServer thing={t} />}
      {!outside && <HandLinks id={id} onVisit={onVisit} />}
      {!outside && <More title={T.technical}><div className="stack">
        <Facts rows={[
          ...t.facts.map(fact(t)), ...allows.map((l): Row => [T.accepts(l.label ?? "port not known"), names([l.from])]),
          [T.where, atlas.where(id) || T.all], ...(called !== t.name ? [[T.name, t.name] as Row] : []), ...(t.owner ? [[T.belongs, names([t.owner])] as Row] : []), ...(t.host ? [[T.sshName, t.host] as Row] : []),
          [T.knownFrom, hand ? T.byHand : T.sure[t.provenance]], ...(cost ? [[T.priceFrom, priceFrom(cost)] as Row, ...(cost.assumes.length ? [[T.counted, cost.assumes.map((a) => T.assumes[a]).join(", ")] as Row] : [])] : []), ...(source ? [[T.source, sourceName(source)] as Row] : []), ...written(t),
        ]} />
        {!hand && <p className="muted small">{T.rulesOnly}</p>}
        {details.length > 0 && <div><h3 className="h-section">{T.nDetails(details.length)}</h3>{details.map((d) => <Line key={d.id} title={d.name} text={[word(d.label), trouble(d)].filter(Boolean).join(" · ")} onClick={() => onVisit(d.id)} />)}</div>}
        {cost && cost.source !== "none" && !example && <div><Button size="sm" variant="ghost" onClick={() => setPricing(true)}>{cost.source === "own" ? T.changePrice : T.givePrice}</Button></div>}
        {!example && <History target={id} />}
        {!hand && <AddLink id={id} />}
      </div></More>}
      {hand && !example && !outside && <Manage key={id} id={id} onGone={onClose} />}
    </Panel>
  );
}

const priceFrom = (c: Schemas["ThingCost"]) => (c.source === "official" ? T.officialPrice(day(c.date)) : c.source === "own" ? `${T.youPlain}, ${day(c.date)}` : T.whyUnknown[c.why ?? "no_price"]!);

/** The price a person pays, which wins over any other. */
function OwnPrice({ cost, onDone }: { cost: Schemas["ThingCost"]; onDone(): void }) {
  const { busy, attempt, said } = useAttempt(), own = cost.source === "own", [v, setV] = useState(own ? String(cost.monthly) : ""), [currency, setCurrency] = useState(cost.currency ?? "EUR"), path = `/costs/${encodeURIComponent(cost.id)}`;
  const n = Number(v.replace(",", ".")), good = v.trim() !== "" && Number.isFinite(n) && n >= 0;
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (good) void attempt(() => call("PUT", path, { monthly: n, currency } satisfies Schemas["OwnPrice"])).then((ok) => ok && onDone()); }}>
      <Field label={T.monthlyPrice}>{(p) => <div className="row"><Input {...p} autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} />
        <Select label={T.currency} value={currency} onChange={setCurrency} options={[...new Set(["EUR", "USD", "GBP", "CHF", "CAD", currency])].map((c) => ({ value: c, label: c }))} /></div>}</Field>
      <div className="row"><Button type="submit" size="sm" variant="primary" busy={busy} disabled={!good}>{T.save}</Button>{own && <Button size="sm" variant="ghost" disabled={busy} onClick={() => attempt(() => call("DELETE", path)).then((ok) => ok && onDone())}>{T.forgetPrice}</Button>}<Button size="sm" variant="ghost" onClick={onDone}>{T.cancel}</Button></div>{said}
    </form>
  );
}

/** Mistakes the engine sees in what is here, and what could cost less. Nothing is said when it sees none. */
function Advice({ level, atlas, onVisit }: Pick<Going, "onVisit"> & { level: string; atlas: Atlas }) {
  const { world, bill } = useAll(), [found, setFound] = useState<Schemas["Finding"][]>([]);
  useEffect(() => {
    let here = true;
    void call<Schemas["Finding"][]>("GET", "/checks").then((l) => here && setFound(l), () => undefined);
    return () => void (here = false);
  }, [world]);
  const lines = [...found.map((f) => ({ id: f.id, text: T.finding[f.what]!(f.about ? atlas.name(f.about) : "") })), ...(bill?.costs.savings ?? []).map((s) => ({ id: s.id, text: T.newerDisk(money(s.monthly ?? 0, s.currency ?? "USD")) }))].filter((x) => atlas.has(x.id) && atlas.within(x.id, level));
  if (!lines.length) return null;
  const line = (x: (typeof lines)[number]) => <Line key={x.id + x.text} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={atlas.name(x.id)} text={x.text} onClick={() => onVisit(x.id)} />;
  return <div><h3 className="h-section">{T.advice}</h3>{lines.slice(0, 3).map(line)}{lines.length > 3 && <More title={T.nMore(lines.length - 3)}>{lines.slice(3).map(line)}</More>}</div>;
}

/** What one level holds, in the same words at every depth. */
export function PlacePanel({ level, atlas, onVisit, onClose, onSource, onSuggestions }: Going & { level: string; atlas: Atlas; onSource(id: string): void; onSuggestions(): void }) {
  const { tree, world, example, bill } = useAll(), spot = atlas.spot(level), place = tree.places.get(level), zone = tree.things.get(level), why = zone && trouble(zone);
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
        ...(bill && count ? [[T.cost, full(bill.in(level))] as Row] : []),
        ...(suggested ? [[T.toConfirm, <button key="s" type="button" className="link" onClick={onSuggestions}><Badge tone="agent">{suggested}</Badge></button>] as Row] : []),
      ]} />
      {!example && <Advice level={level} atlas={atlas} onVisit={onVisit} />}
      {!example && sources.length > 0 && <div><h3 className="h-section">{T.sourcesHere}</h3>{sources.map((s) => <Line key={s.id} start={<FileCode2 aria-hidden />} title={sourceName(s)} text={s.problem ? T.unreadableOne : s.trusted ? T.trusted : T.readOnlySource} end={s.problem ? <Badge tone="warn" icon={TriangleAlert}>{T.toFix}</Badge> : <ArrowRight aria-hidden />} onClick={() => onSource(s.id)} />)}</div>}
      {(place || zone) && <HandLinks id={level} also={atlas.joined(level)} onVisit={onVisit} />}
      {(place || zone) && <More title={T.technical}><div className="stack">
        <Facts rows={[...(zone ? zone.facts.map(fact(zone)) : []), ...(place && placeName(place) !== place.name ? [[T.codeName, <span key="n" className="code">{place.name}</span>] as Row] : []), [T.where, atlas.where(level) || T.all], ...(zone ? written(zone) : [])]} />
        {!example && <History target={level} />}
        {place?.origin !== "hand" && <AddLink id={level} />}
      </div></More>}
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
  return <div><h3 className="h-section">{T.history}</h3>{told.map((e) => { const by = who(e); return <div key={e.seq} className="line still"><Avatar name={by} person={e.actor === "human"} /><span className="grow"><b>{did(e)}</b><small>{by} · {ago(e.time)}</small></span></div>; })}</div>;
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
      <AddLink id={id} />
      {asking ? <div className="stack"><p>{thing ? T.forgetThing : T.forgetPlace}</p><div className="row"><Button variant="danger" busy={busy} onClick={() => attempt(async () => { await call("DELETE", path); onGone(); })}>{T.removeYes}</Button><Button variant="ghost" onClick={() => setAsking(false)}>{T.cancel}</Button></div></div>
        : <div><Button size="sm" variant="ghost" onClick={() => setAsking(true)}>{T.remove}</Button></div>}
      {said}
    </div></More>
  );
}

/** Links a person adds, or an agent suggests. Never drawn as a fact of the code. */
function HandLinks({ id, also = [id], onVisit }: { id: string; /** The other places it stands for. */ also?: string[]; onVisit(id: string): void }) {
  const { atlas, tree, example } = useAll(), { busy, attempt, said } = useAttempt();
  const links = tree.world.links.filter((l) => l.id && (also.includes(l.from) || also.includes(l.to)));
  if (!links.length) return null;
  return (
    <div className="stack tight">
      <h3 className="h-section">{T.links}</h3>
      {links.map((l) => { const other = also.includes(l.from) ? l.to : l.from; return (
        <div key={l.id} className="line still"><Link2 aria-hidden /><span className="grow"><b><button type="button" className="link" onClick={() => onVisit(other)}>{atlas.name(other)}</button></b><small>{T.linkKind[l.kind] ?? l.kind}{l.label && ` · ${l.label}`} · {l.suggested ? T.suggestion : T.byHand}</small></span>
          {!example && l.suggested && <Button size="sm" disabled={busy} onClick={() => attempt(() => call("POST", `/world/items/${l.id}/confirm`))}>{T.confirm}</Button>}
          {!example && <Button size="sm" variant="ghost" icon={Unlink} aria-label={T.unlink} title={T.unlink} disabled={busy} onClick={() => attempt(() => call("DELETE", `/world/items/${l.id}`))} />}</div>); })}
      {said}
    </div>
  );
}

function AddLink({ id }: { id: string }) {
  const { atlas, tree, example } = useAll(), { busy, attempt, said } = useAttempt();
  const [adding, setAdding] = useState(false), [kind, setKind] = useState<"connects" | "same_as">("connects"), [q, setQ] = useState("");
  const hits = q.trim() ? find(tree, q, (t) => word(t.label), 7, atlas.name).filter((h) => h.id !== id).slice(0, 6) : [];
  if (example || tree.things.get(id)?.owner) return null;
  if (!adding) return <div><Button size="sm" variant="ghost" icon={Link2} onClick={() => setAdding(true)}>{T.addLink}</Button></div>;
  return (
    <div className="card stack">
      <Segmented full label={T.linkIs} value={kind} onChange={(k: typeof kind) => setKind(k)} options={[{ value: "connects", label: T.linkKind.connects! }, { value: "same_as", label: T.linkKind.same_as! }]} />
      <Search label={T.linkTo} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      <div>{hits.map((h) => <Line key={h.id} title={h.name} text={[h.what, h.where].filter(Boolean).join(" · ")} disabled={busy} onClick={() => attempt(() => call("POST", "/world/items", { sort: "link", kind, from: id, to: h.id } satisfies Schemas["NewItem"])).then((ok) => { if (ok) { setAdding(false); setQ(""); } })} />)}{q.trim() && !hits.length && <p className="muted">{T.searchNone}</p>}</div>
      <p className="muted small">{T.linkText}</p><div><Button size="sm" variant="ghost" onClick={() => setAdding(false)}>{T.cancel}</Button></div>{said}
    </div>
  );
}
