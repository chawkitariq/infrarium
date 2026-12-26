import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ask, named, type Talks } from "./Ask";
import type { Schemas } from "./client";
import { PlaceDetails, ThingDetails, Totals } from "./Inspector";
import type { Block } from "./layout";
import { filtered, INTERNET, nest, Tree, type Filter, type World } from "./nest";
import { HandLinks, ItemActions } from "./Item";
import { SourceCard } from "./SourceCard";
import { Finder } from "./Finder";
import { language, T } from "./text";
import { word } from "./words";
import { WithoutWorld, World as Picture, type Eye, type View } from "./World";

/** What a person is looking at. It is kept between visits. */
export interface Seen { level: string; view: View | "list"; access: boolean; filter: Filter; selected?: string; source?: string; agent?: string }

export function WorldPage({ world, seen, see, status, reload, onAdd, example, pointed, onClose, agents = [], talks = {}, onAsk, onReset }: {
  world: World; seen: Seen; see(change: Partial<Seen>): void; status?: Schemas["Status"]; reload(): Promise<void>; onAdd(): void;
  /** The made-up world: everything can be looked at, and nothing changed. */
  example?: { onLeave(): void };
  /** What an agent last pointed at. The person chooses to look. */
  pointed?: Schemas["Shown"]; onClose?(): void;
  agents?: Schemas["Agent"][]; talks?: Talks; onAsk?(id: string, text: string, where: string): Promise<boolean>; onReset?(id: string): void;
}) {
  const lang = language();
  const tree = useMemo(() => new Tree(world), [world]);
  // What was kept may be gone by now.
  const level = tree.chain(seen.level).length ? seen.level : "";
  const selected = seen.selected && tree.chain(seen.selected).length ? seen.selected : undefined;
  const filter = useMemo<Filter>(() => (seen.filter.source && !world.sources.some((s) => s.id === seen.filter.source) ? {} : seen.filter), [seen.filter, world]);
  const isFiltered = !!(filter.source ?? filter.provider);
  const part = useMemo(() => filtered(world, filter), [world, filter]);
  // The layout holds words, so another language needs another one.
  const layout = useMemo(() => nest(part, level), [part, level, lang]);
  const eye = useRef<Eye>(null);
  const finder = useRef<HTMLInputElement>(null);
  const [drawer, setDrawer] = useState(false);

  const above = useMemo(() => tree.chain(level).slice(1), [tree, level]);
  const open = useCallback((id: string) => {
    const t = tree.things.get(id);
    if (tree.places.has(id) || t?.prominence === "zone") see({ level: id, selected: undefined });
    else if (t) eye.current?.zoom(1.6);
  }, [tree, see]);
  const up = useCallback(() => {
    if (level) see({ level: above[0] ?? "", selected: level });
  }, [level, above, see]);
  const select = useCallback((id: string | undefined) => {
    see({ selected: id });
    if (id) setDrawer(true);
  }, [see]);
  /** Goes where x can be seen by itself, and stays if it already is. */
  const goTo = useCallback((id: string) => {
    const t = tree.things.get(id);
    const drawnAs = t?.prominence === "detail" ? t.owner ?? id : id;
    const here = isFiltered ? undefined : layout.shows(id);
    see({ selected: id, filter: {}, ...(here !== undefined && (here === id || here === drawnAs) ? {} : { level: id === INTERNET ? "" : tree.home(id) }) });
    setDrawer(true);
  }, [tree, layout, isFiltered, see]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, select, textarea");
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape" && !typing) {
        if (drawer && selected) setDrawer(false);
        if (selected) see({ selected: undefined });
        else up();
      } else if (typing) return;
      else if (e.key === "/") {
        e.preventDefault();
        finder.current?.focus();
      } else if (e.key === "0") eye.current?.overview();
      else if (e.key === "+" || e.key === "=") eye.current?.zoom(1.4);
      else if (e.key === "-") {
        if (eye.current?.zoom(1 / 1.4) === false) up();
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [drawer, selected, see, up]);

  const [looking, setLooking] = useState(false);
  const there = useMemo(() => (pointed?.ids ?? []).map((id, i) => ({ id, n: i + 1 })).filter((x) => tree.chain(x.id).length), [pointed, tree]);
  useEffect(() => setLooking(false), [pointed]);
  const helpers = agents.filter((a) => a.ai);
  const helper = helpers.find((a) => a.id === seen.agent) ?? helpers[0];
  const talk = helper && talks[helper.id];
  const told = useMemo(() => named(talk).map((id, i) => ({ id, n: i + 1 })), [talk]);
  const about = [level ? `the place ${tree.name(level)} [[${level}]]` : "everything", selected && selected !== INTERNET && `and has selected ${tree.name(selected)} [[${selected}]]`].filter(Boolean).join(" ");
  /** The numbers of what is pointed at, on the blocks that are or hold it here. */
  const marks = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const { id, n } of looking ? there : told) {
      const on = layout.shows(id);
      if (on) m.set(on, [...(m.get(on) ?? []), n]);
    }
    return m;
  }, [looking, there, told, layout]);
  const look = () => {
    // The closest level that holds them all.
    const [first, ...rest] = there.map((x) => ["", ...tree.chain(tree.home(x.id)).filter(Boolean).reverse()]);
    if (!first) return;
    let level = "";
    first.forEach((x, i) => { if (rest.every((c) => c[i] === x) && (i === 0 || first.slice(0, i).every((y, k) => rest.every((c) => c[k] === y)))) level = x; });
    see({ level, selected: undefined, filter: {}, view: seen.view === "list" ? "3d" : seen.view });
    setLooking(true);
    setDrawer(true);
  };
  const nameOf = useCallback((b: Block, title: string) => {
    if (b.toward) return T.toward(b.thing.name);
    const n = marks.get(b.place?.id ?? b.thing.id);
    return (n ? `${n.join(", ")} ▸ ` : "") + (b.place ? `${b.place.name} · ${b.place.summary.things}` : title);
  }, [marks]);

  const rows = useMemo(() => part.things.filter((t) => t.id !== INTERNET && tree.within(t.id, level)), [part, tree, level]);
  const nearSources = useMemo(() => {
    const here = new Set(world.things.filter((t) => tree.within(t.id, level)).map((t) => t.source));
    return world.sources.filter((s) => here.has(s.id) || (!level) || (s.place && tree.within(s.place, level)));
  }, [world, tree, level]);
  const providersOf = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const t of world.things) if (t.source) {
      const set = out.get(t.source) ?? new Set<string>();
      for (const p of tree.providers(t.id)) set.add(p);
      out.set(t.source, set);
    }
    return out;
  }, [world, tree]);
  const providers = useMemo(() => {
    const names = new Map<string, string>();
    // The widest place of a provider carries its name, such as a cloud rather than its regions.
    for (const p of world.places) if (p.provider && !tree.chain(p.id).slice(1).some((x) => tree.places.get(x)?.provider === p.provider) && !names.has(p.provider)) names.set(p.provider, p.name);
    return [...names].sort();
  }, [world, tree]);
  const here = tree.places.get(level);
  const summary = here?.summary ?? (level ? { places: 0, things: rows.filter((t) => t.prominence === "block").length, resources: rows.filter((t) => t.source).length, suggested: 0, unreadable: 0 } : world.summary);
  const empty = !world.places.length && !world.things.length && !world.sources.length;

  if (empty) return (
    <main className="sheet empty">
      <h1>{T.noWorld}</h1>
      <p className="lead">{T.noWorldText}</p>
      <div className="row"><button className="main" onClick={onAdd}>{T.add}</button></div>
    </main>
  );
  const picked = selected ? tree.places.get(selected) ?? tree.things.get(selected) : undefined;
  const list = seen.view === "list";
  const nothing = !layout.blocks.length && !layout.zones.length;
  return (
    <div className="project">
      <main>
        {example && <div className="banner"><span><b>{T.example}</b> {T.exampleText}</span><button className="main" onClick={example.onLeave}>{T.exampleLeave}</button></div>}
        {pointed && there.length > 0 && !looking && (
          <div className="banner"><span><b>{T.pointsAt(pointed.agent ?? T.commandLine, there.length)}</b> {pointed.note}</span>
            <span className="row"><button className="main" onClick={look}>{T.look}</button><button onClick={onClose}>{T.close}</button></span></div>
        )}
        <div className="bar">
          <nav className="crumbs" aria-label={T.path}>
            {level && <button className="link" onClick={() => see({ level: "", selected: undefined })}>{T.all}</button>}
            {[...above].reverse().map((x) => <span key={x}> › <button className="link" onClick={() => see({ level: x, selected: undefined })}>{tree.name(x)}</button></span>)}
            <h1>{level && <span aria-hidden> › </span>}{level ? tree.name(level) : T.all}</h1>
          </nav>
          <Finder tree={tree} onPick={goTo} input={finder} />
        </div>
        <div className="bar">
          <p className="sum">{[summary.places > 0 && T.places(summary.places), T.things(summary.things)].filter(Boolean).join(" · ")}
            {summary.unreadable > 0 && <button className="link warn" onClick={() => see({ selected: undefined, source: nearSources.find((s) => s.problem)?.id })}>{T.unreadable(summary.unreadable)}</button>}
            {summary.suggested > 0 && <span className="warn">{T.suggested(summary.suggested)}</span>}
          </p>
          <select aria-label={T.filter} value={JSON.stringify(filter)} onChange={(e) => see({ filter: JSON.parse(e.target.value) as Filter })}>
              <option value="{}">{T.named(T.filter, T.filterAll)}</option>
              <optgroup label={T.filterProject}>{world.sources.map((s) => <option key={s.id} value={JSON.stringify({ source: s.id })}>{s.name} / {s.environment}</option>)}</optgroup>
              {providers.length > 1 && <optgroup label={T.filterProvider}>{providers.map(([id, name]) => <option key={id} value={JSON.stringify({ provider: id })}>{name}</option>)}</optgroup>}
            </select>
          <button aria-pressed={seen.access} disabled={list} onClick={() => see({ access: !seen.access })}>{T.access}</button>
          <div className="switch" role="group" aria-label={T.view}>
            {(["3d", "2d", "list"] as const).map((v) => <button key={v} aria-pressed={seen.view === v} onClick={() => see({ view: v })}>{v === "list" ? T.list : v.toUpperCase()}</button>)}
          </div>
          {!example && <button onClick={onAdd}>{T.add}</button>}
        </div>
        {list ? (
          <div className="list">
            <table>
              <caption>{T.allThings(rows.length)}</caption>
              <thead><tr><th>{T.name}</th><th>{T.what}</th><th>{T.where}</th><th>{T.state}</th></tr></thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} aria-selected={t.id === selected}>
                    <td><button className="link" onClick={() => select(t.id)}>{t.name}</button>{t.address && <small className="code">{t.address}</small>}</td>
                    <td>{word(t.label)}</td>
                    <td>{tree.chain(t.id).slice(1).filter((x) => tree.places.has(x)).reverse().map((x) => tree.name(x)).join(" › ")}</td>
                    <td>{t.origin === "hand" ? T.byHand : T.life[t.lifecycle]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="stage">
            <WithoutWorld fallback={<p role="alert" className="alert">{T.noDraw}</p>}>
              <Picture layout={layout} view={seen.view === "2d" ? "2d" : "3d"} access={seen.access} eye={eye} nameOf={nameOf} onOpen={open} onSelect={select}
                selected={selected && (layout.shows(selected) ?? selected)} />
            </WithoutWorld>
            {nothing && <p className="nothing">{isFiltered ? T.hidden : T.emptyLevel} {isFiltered && <button className="link" onClick={() => see({ filter: {} })}>{T.showAll}</button>}</p>}
            <div className="tools" role="group" aria-label={T.view}>
              {level && <button onClick={up}>↑ {T.up}</button>}
              <button onClick={() => eye.current?.overview()}>{T.overview}</button>
              <button aria-label={T.zoomIn} title={T.zoomIn} onClick={() => eye.current?.zoom(1.4)}>+</button>
              <button aria-label={T.zoomOut} title={T.zoomOut} onClick={() => eye.current?.zoom(1 / 1.4) === false && up()}>−</button>
            </div>
          </div>
        )}
        <div className="below">
          <p><b>{seen.access ? T.access : T.paths}</b> {seen.access ? T.accessText : T.pathsText}</p>
        </div>
      </main>
      <button className="drawer" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>{drawer ? T.close : T.details}</button>
      <aside className={drawer ? "open" : ""}>
        <div className="about">
        {looking && pointed && (
          <section className="pointed" aria-label={T.pointsAt(pointed.agent ?? T.commandLine, there.length)}>
            <h2>{T.pointsAt(pointed.agent ?? T.commandLine, there.length)}</h2>
            {pointed.note && <p className="quote">{pointed.note}</p>}
            <ol>{there.map(({ id, n }) => <li key={id} value={n}><button className="link" onClick={() => goTo(id)}>{tree.name(id)}</button></li>)}</ol>
            <button onClick={() => { setLooking(false); onClose?.(); }}>{T.close}</button>
          </section>
        )}
        {selected ? (
          <>
            <button className="link" onClick={() => select(undefined)}>‹ {level ? tree.name(level) : T.all}</button>
            {tree.places.has(selected)
              ? <PlaceDetails tree={tree} id={selected} onOpen={open} onSelect={goTo} />
              : <ThingDetails tree={tree} id={selected} shown={layout.shows(selected)} onOpen={open} onSelect={goTo} />}
            {!example && picked?.origin === "hand" && <ItemActions key={selected} tree={tree} id={selected} suggested={picked.suggested} reload={reload} onGone={() => select(undefined)} />}
            {picked && selected !== INTERNET && !(picked as { owner?: string }).owner && <HandLinks key={`${selected} links`} tree={tree} id={selected} readOnly={!!example} reload={reload} onSelect={goTo} />}
          </>
        ) : (
          <>
            <section aria-label={T.details}>
              <h2>{level ? tree.name(level) : T.all}</h2>
              <Totals of={summary} />
            </section>
            {!example && nearSources.length > 0 && (
              <section>
                <h2>{T.sourcesHere}</h2>
                {nearSources.map((s) => (
                  <SourceCard key={s.id} tree={tree} source={s} providers={[...(providersOf.get(s.id) ?? [])].sort()} tools={status?.tools ?? []} reload={reload}
                    open={seen.source === s.id} onOpen={(o) => see({ source: o ? s.id : undefined })} />
                ))}
              </section>
            )}
          </>
        )}
        </div>
        {helper && onAsk && onReset && <Ask key={helper.id} tree={tree} agents={helpers} agent={helper} onAgent={(a) => see({ agent: a })} talk={talk} where={about} onAsk={onAsk} onReset={onReset} onSee={goTo} />}
      </aside>
    </div>
  );
}
