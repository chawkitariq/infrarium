// The frame of the app: the menu, the world in the middle, and one panel beside it.
import { Activity, ArrowLeft, ArrowLeftRight, ArrowUp, Bot, Box as Cube, Boxes, CircleHelp, Coins, Eye as EyeIcon, FileCode2, FlaskConical, FolderSearch, Globe, Layers, List, ListFilter, Maximize, MessageCircle, Minus, MousePointerClick, Plus, RotateCcw, RotateCw, Search as SearchIcon, Settings2, SquareStack, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Add, type Way } from "./Add";
import { Agents, Numbered, QuestionPanel, useDoing } from "./Agents";
import { AskPanel, named } from "./Ask";
import { Atlas, iconOf, picture, trouble, type Lens } from "./atlas";
import { BrokenChange, byWhom, FEW, ChangePanel, titleOf, usePreview } from "./Change";
import { Changes, who } from "./Changes";
import { call, type Schemas } from "./client";
import { Problem, useAll, type Kind } from "./common";
import { full, short } from "./costs";
import { bare, BareLine, CodePanel } from "./Code";
import { AgentDialog, ConnectDialog } from "./Connect";
import { Avatar, Badge, Banner, Breadcrumb, Button, Checkbox, CommandPalette, Dialog, Empty, Facts, IconButton, Kbd, Line, Menu, NavItem, Panel, Segmented, Tree, type Command, type MenuItem, type Node } from "./ds";
import type { WThing } from "./ds/world/layout";
import { canDraw, World, type Eye, type Pin } from "./ds/world/World";
import { filtered, find, INTERNET, type Filter } from "./nest";
import { Settings, type Mode } from "./Settings";
import { SourceDialog, sourceName } from "./Source";
import { Simulation } from "./simulation";
import { ago, did, T, type Lang } from "./text";
import { PlacePanel, ThingPanel } from "./Things";
import { openPorts, word } from "./words";

type Page = "world" | "changes" | "agents" | "settings";
type View = "3d" | "2d" | "list";
/** What a person is looking at. It is kept between visits. */
export interface Seen { page: Page; level: string; view: View; lens: Lens; filter: Filter; agent?: string; tray: boolean }
export const START_SEEN: Seen = { page: "world", level: "", view: "3d", lens: "simple", filter: {}, tray: true };
type Side = { is: "code"; id: string } | { is: "thing"; id: string; from?: Side } | { is: "place" } | { is: "add"; way?: Way } | { is: "ask"; about?: string; /** The change to talk about, still shown in the world. */ change?: string } | { is: "change"; id: string } | { is: "question"; id: string } | { is: "shown" } | { is: "suggestions" };

interface Props {
  seen: Seen; see(change: Partial<Seen>): void; problem?: string; empty?: boolean; /** Opens with the conversation, after the first steps. */ talk?: boolean;
  /** What an agent last pointed at. The person chooses to look. */
  shown?: Schemas["Shown"]; onPutAway?(): void;
  settings?: { lang: Lang; onLang(l: Lang): void; mode: Mode; onMode(m: Mode): void; onAgain(): void };
  /** Leaves the made-up company. */
  onLeave?(): void;
}
const LENS = { simple: EyeIcon, access: Globe, cost: Coins, state: Activity } as const;
const CTRL = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
const NONE: string[] = [];

export function Shell({ seen, see, problem, empty, talk: talking, shown, onPutAway, settings, onLeave }: Props) {
  const { world, atlas: whole, tree, theme, agents, requests, talks, work, example, changes, bill } = useAll(), { page, lens } = seen, view = seen.view !== "list" && !canDraw() ? "list" : seen.view;
  const filter = useMemo<Filter>(() => (seen.filter.source && !world.sources.some((s) => s.id === seen.filter.source) ? {} : seen.filter), [seen.filter, world]), isFiltered = !!(filter.source ?? filter.provider);
  const [side, setSide] = useState<Side | undefined>(talking ? { is: "ask" } : undefined), [into, setInto] = useState<string>(), [instead, setInstead] = useState<string>(), [draft, setDraft] = useState<WThing>(), [palette, setPalette] = useState(false), [connect, setConnect] = useState<Kind>(), [agent, setAgent] = useState<string>(), [source, setSource] = useState<string>();
  const eye = useRef<Eye>(null);
  /** What is open, or was just before the thing that is open now. */
  const about = side?.is === "thing" ? side.from : side;
  // The change that is looked at takes the place of the world, without a filter: its consequences may be anywhere.
  const looked = page === "world" ? (about?.is === "change" ? about.id : about?.is === "ask" ? about.change : undefined) : undefined, [now, setNow] = useState(false);
  const { preview, problem: noPreview } = usePreview(looked && changes.some((c) => c.id === looked) ? looked : undefined);
  const sim = useMemo(() => preview && new Simulation(preview, !now), [preview, now, whole]); // eslint-disable-line
  const plain = useMemo(() => (isFiltered ? new Atlas(filtered(world, filter)) : whole), [isFiltered, world, filter, whole]), atlas = sim?.atlas ?? plain;
  // What was kept may be gone by now.
  const level = atlas.spot(seen.level)?.id ?? "";

  /** Goes to a place. A filter that hides it is put away, or the person would land somewhere else. */
  const go = useCallback((id: string) => { see({ page: "world", level: id, ...(id && !atlas.spot(id) ? { filter: {} } : {}) }); setSide((s) => (s?.is === "thing" ? s.from : s)); }, [see, atlas]);
  const enter = useCallback((id: string) => { see({ level: id }); setSide((s) => (s?.is === "thing" ? s.from : s)); }, [see]);
  const open = useCallback((id: string) => setSide((s) => ({ is: "thing", id, from: s?.is === "thing" ? s.from : s?.is === "add" || s?.is === "place" ? undefined : s })), []);
  const select = useCallback((id?: string) => (id === "draft" || (id && sim && !tree.things.has(id)) ? undefined : id ? open(id) : setSide((s) => (s?.is === "thing" ? s.from : s))), [open, sim, tree]);
  /** Goes where x is, and opens it. */
  const visit = useCallback((id: string) => {
    if (sim) { const spot = sim.atlas.spot(id); see({ page: "world", level: spot ? spot.parent : sim.atlas.place(id) }); if (!spot && tree.things.has(id)) open(id); return; }
    const at = isFiltered && !atlas.has(id) ? whole : atlas, spot = at.spot(id);
    if (spot) { go(spot.id); setSide({ is: "place" }); return; }
    see({ page: "world", level: at.place(id), ...(at === whole ? { filter: {} } : {}) });
    open(id);
  }, [atlas, whole, isFiltered, go, see, open, sim, tree]);
  const show = useCallback((ids: string[]) => see(!ids.length ? { page: "world" } : { page: "world", level: whole.common(ids), filter: {}, ...(view === "list" && canDraw() ? { view: "3d" } : {}) }), [see, whole, view]);
  const close = () => { setSide((s) => (s?.is === "thing" ? s.from : undefined)); setDraft(undefined); };
  const add = (way?: Way) => { if (example) return onLeave?.(); see({ page: "world", filter: {}, ...(view === "list" && canDraw() ? { view: "3d" as const } : {}) }); setSide({ is: "add", way }); };

  /** The agent of Infrarium is the usual way. A program of the person is linked from the settings. */
  const onConnect = () => setConnect("ai");
  const waiting = requests.filter((r) => !r.answeredAt), question = side?.is === "question" ? requests.find((r) => r.id === side.id) : undefined;
  const helper = agents.find((a) => a.ai && a.id === seen.agent) ?? agents.find((a) => a.ai), talk = helper && talks[helper.id];
  const pointed = useMemo(() => (shown?.ids ?? []).filter((id) => whole.has(id)), [shown, whole]);
  const suggested = useMemo(() => [...world.places, ...world.things].filter((x) => x.suggested).map((x) => x.id).concat(world.links.filter((l) => l.suggested && l.id).map((l) => l.from)), [world]);
  /** Opens a change where it happens. The first look is at what it would give. */
  const onChange = useCallback((id: string) => { setNow(false); see({ page: "world", filter: {} }); setDraft(undefined); setSide({ is: "change", id }); }, [see]);
  // Once it is worked out, the world goes there by itself. After that, only the person moves it.
  const arrived = useRef<string>(undefined);
  useEffect(() => {
    if (!sim) { if (!looked) arrived.current = undefined; return; }
    if (arrived.current === sim.preview.change.id) return;
    arrived.current = sim.preview.change.id;
    const ids = [...sim.preview.effects, ...sim.preview.hits].map((x) => x.id).filter((x) => sim.atlas.has(x));
    if (ids.length) see({ level: sim.atlas.common(ids) });
  }, [sim, looked, see]);
  // Refused, replaced or done elsewhere: there is nothing left to look at.
  useEffect(() => { if (looked && !changes.some((c) => c.id === looked)) setSide((s) => (s?.is === "thing" ? { ...s, from: undefined } : s?.is === "ask" ? { is: "ask", about: s.about } : undefined)); }, [looked, changes]);
  const told = useMemo(() => named(talk), [talk]);
  const numbered = useMemo(() => (sim && about?.is === "change" ? sim.steps.slice(0, FEW).map((e) => sim.at(e.id)) : about?.is === "ask" ? told.filter(whole.has) : about?.is === "shown" ? pointed : about?.is === "question" ? (requests.find((r) => r.id === about.id)?.about ?? []).filter(whole.has) : NONE), [about, told, pointed, requests, whole, sim]);
  // An answer shows itself, when it names something that is elsewhere.
  const answers = talk?.lines.filter((l) => l.from === "agent").length ?? 0, before = useRef(answers);
  useEffect(() => {
    if (answers > before.current && side?.is === "ask" && numbered.length && !numbered.every((id) => atlas.has(id) && atlas.within(id, level))) show(numbered);
    before.current = answers;
  }, [answers]); // eslint-disable-line

  const scene = useMemo(() => picture(atlas, lens, draft && { ...draft, place: atlas.spot(draft.place)?.id ?? "" }, sim), [atlas, lens, draft, sim]);
  const drawn = side?.is === "thing" ? atlas.drawn(side.id) : side?.is === "ask" && side.about ? atlas.drawn(side.about) : undefined, lit = useMemo(() => [...new Set(numbered.map((id) => atlas.drawn(id)).filter((x) => x !== undefined))], [numbered, atlas]);
  const pins = useMemo<Pin[]>(() => {
    const by = new Map<string, { n: number; id: string }[]>();
    numbered.forEach((id, i) => { const on = atlas.drawn(id); if (on) by.set(on, [...(by.get(on) ?? []), { n: i + 1, id }]); });
    return [...by].map(([at, l]) => ({ at, key: at, className: "num", label: l.map((x) => `${x.n}: ${atlas.name(x.id)}`).join(", "), body: l.length > 1 ? `${l[0]!.n}…` : l[0]!.n, onClick: () => visit(l[0]!.id) }));
  }, [numbered, atlas, whole, visit]);
  /** The name of an agent stands on what it works on. It never moves the view. */
  const hands = useMemo<Pin[]>(() => work.flatMap((w) => {
    const at = w.about && atlas.drawn(w.about), by = agents.find((a) => a.id === w.agent)?.name;
    return at && by ? [{ at, key: w.agent, label: `${by}: ${w.title}`, onClick: () => visit(w.about!), body: <><Avatar name={by} />{by} · {w.title}</> }] : [];
  }), [work, agents, atlas, visit]);
  const placeLabel = useCallback((id: string) => { const s = atlas.spots.get(id); const m = sim?.marks.get(id); return s ? { icon: s.icon, text: m ? (m.change === "add" ? T.notMade : m.change === "remove" ? T.willGo : T.willChange) : lens === "cost" && !sim ? bill && short(bill.in(id)) : lens === "access" ? (s.open ? T.nOpen(s.open) : undefined) : s.planned ? `${s.count} · ${T.notMade}` : String(s.count), alert: lens === "access" || lens === "cost" ? undefined : s.alert } : { icon: Boxes }; }, [atlas, lens, sim, bill]);
  const note = useCallback((id: string) => {
    if (id === "draft") return T.notAdded;
    const t = atlas.tree.things.get(id);
    if (!t || id === INTERNET) return undefined;
    if (sim) return simNote(sim, id);
    if (t.suggested) return T.suggestion.toLowerCase();
    if (lens === "cost") { const c = bill?.of(id); return c && short(c); }
    if (lens === "access") { const p = atlas.open.get(id); return p && openPorts(p).toLowerCase(); }
    if (lens === "state") return (atlas.why.get(id) ?? (t.origin === "hand" ? T.byHand : T.life[t.lifecycle]!)).toLowerCase();
    return t.lifecycle === "create" ? T.notMade : undefined;
  }, [atlas, lens, sim, bill]);

  // So that "here" and "this" mean something to an agent, also one in its own program.
  const seenThing = side?.is === "thing" ? side.id : side?.is === "ask" ? side.about : undefined;
  useEffect(() => {
    if (example) return;
    const t = setTimeout(() => void call("PUT", "/view", { place: level || undefined, selected: seenThing } satisfies Schemas["View"]).catch(() => undefined), 300);
    return () => clearTimeout(t);
  }, [level, seenThing, example]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || el.closest("[role=dialog], [role=menu], [role=listbox]") || (e.key !== "Escape" && el.closest("input, textarea"))) return;
      if (e.key === "/") { e.preventDefault(); setPalette(true); return; }
      // Leaves the box first: what was typed is not thrown away by one key.
      if (e.key === "Escape" && el.matches("input, textarea") && (el as HTMLInputElement).value) { el.blur(); return; }
      if (page !== "world") return;
      if (e.key === "Escape") { if (side) close(); else if (level) go(atlas.spots.get(level)!.parent); }
      else if (e.key === "+" || e.key === "=") eye.current?.zoom(1.5);
      else if (e.key === "-") eye.current?.zoom(1 / 1.5);
      else if (e.key === "0") eye.current?.reset();
      else if (e.key === "q" || e.key === "a") eye.current?.turn(-Math.PI / 4);
      else if (e.key === "e") eye.current?.turn(Math.PI / 4);
      else if (e.key === "n") { e.preventDefault(); add(); }
      else if (e.key === "1") see({ view: "3d" }); else if (e.key === "2") see({ view: "2d" }); else if (e.key === "3") see({ view: "list" });
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const nodes = useMemo<Node[]>(() => {
    const by = new Map<string, string[]>();
    for (const s of atlas.spots.values()) by.set(s.parent, [...(by.get(s.parent) ?? []), s.id]);
    const walk = (up: string): Node[] => (by.get(up) ?? []).map((id) => { const s = atlas.spots.get(id)!; return { id, label: s.name, icon: s.icon, alert: s.alert, children: walk(id) }; }).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    return [{ id: "", label: T.all, icon: SquareStack, children: walk("") }];
  }, [atlas]);
  const path = [{ id: "", label: T.all }, ...atlas.path(level).map((id) => { const up = atlas.spots.get(id)!.parent; return { id, label: atlas.name(id), near: [...atlas.spots.values()].filter((s) => s.parent === up).map((s) => ({ id: s.id, label: s.name })) }; })];
  const spot = atlas.spots.get(level), count = spot?.count ?? atlas.blocks.filter((t) => t.id !== INTERNET).length, unread = world.sources.find((s) => s.problem);
  const providers = useMemo(() => {
    const names = new Map<string, string>();
    // The widest place of a provider carries its name, such as a cloud rather than its regions.
    for (const p of world.places) if (p.provider && !tree.chain(p.id).slice(1).some((x) => tree.places.get(x)?.provider === p.provider) && !names.has(p.provider)) names.set(p.provider, p.name);
    return [...names].sort();
  }, [world, tree]);
  const filterName = filter.source ? sourceName(world.sources.find((s) => s.id === filter.source)!) : providers.find(([p]) => p === filter.provider)?.[1];
  const filters: (MenuItem | "line" | { group: string })[] = [
    { label: T.filterAll, on: !isFiltered, onSelect: () => see({ filter: {} }) },
    ...(providers.length > 1 ? [{ group: T.filterProvider }, ...providers.map(([id, name]) => ({ label: name, on: filter.provider === id, onSelect: () => see({ filter: { provider: id }, level: "" }) }))] : []),
    ...(world.sources.length > 1 ? [{ group: T.filterProject }, ...world.sources.map((s) => ({ label: sourceName(s), on: filter.source === s.id, onSelect: () => see({ filter: { source: s.id }, level: "" }) }))] : []),
  ];

  // The total at the top would say nothing: it is shown where one looks for it, or in a place that is not too wide.
  const summed = !sim && bill && (level || lens === "cost") ? full(bill.in(level)) : undefined;
  const ask = () => { setDraft(undefined); see({ page: "world" }); setSide((s) => (s?.is === "ask" ? undefined : { is: "ask", about: s?.is === "thing" && s.id !== INTERNET ? s.id : undefined, change: looked })); };
  const commands = (q: string): Command[] => {
    const actions: Command[] = [
      ...(example ? [] : [{ id: "ask", group: T.actions, label: T.askAgent, icon: MessageCircle, run: () => { see({ page: "world" }); setSide({ is: "ask" }); } }]),
      { id: "add", group: T.actions, label: T.addTitle, icon: Plus, run: () => add() },
      ...(example ? [] : [{ id: "code", group: T.actions, label: T.code, icon: FileCode2, run: () => add("code") }, { id: "agent", group: T.actions, label: T.connect, icon: Bot, run: onConnect }]),
      ...(settings ? [{ id: "theme", group: T.actions, label: theme === "dark" ? T.toLight : T.toDark, icon: Settings2, run: () => settings.onMode(theme === "dark" ? "light" : "dark") }] : []),
    ];
    const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (!q) return [
      ...atlas.blocks.filter((t) => t.id !== INTERNET && atlas.within(t.id, level)).slice(0, 8).map((t) => ({ id: t.id, group: T.elementsMenu, label: atlas.name(t.id), text: atlas.where(t.id), icon: iconOf(t), run: () => visit(t.id) })),
      ...nodes[0]!.children.slice(0, 8).map((n) => ({ id: `p${n.id}`, group: T.placesMenu, label: n.label, icon: n.icon, run: () => go(n.id) })), ...actions];
    const hits = find(tree, q, (t) => word(t.label), 30, whole.name).map((h): Command => { const s = whole.spots.get(h.id), t = tree.things.get(h.id); return { id: h.id, group: T.inWorld, label: h.name, text: [h.what, h.where].filter(Boolean).join(" · "), icon: s?.icon ?? (t ? iconOf(t) : Boxes), run: () => visit(h.id) }; });
    return [...hits, ...actions.filter((a) => plain(a.label).includes(plain(q)))];
  };

  // A person adds to a real place. The one they chose may be drawn joined with the one inside it.
  const home = atlas.path(level).findLast((x) => tree.places.has(x)) ?? "", place = into !== undefined && (atlas.spot(into)?.id ?? "") === level ? into : home, raw = tree.chain(level).length > 0;
  const onQuestion = (id: string) => { setSide({ is: "question", id }); show(requests.find((r) => r.id === id)!.about.filter(whole.has)); };
  const onAsk = (id: string) => { see({ page: "world", agent: id }); setSide({ is: "ask" }); };
  const current = side?.is === "thing" ? side.id : side?.is === "ask" ? side.about : undefined;
  const where = [level ? `the place ${atlas.name(level)}${raw ? ` [[${level}]]` : ""}` : "everything", current && current !== INTERNET && `and has selected ${atlas.name(current)} [[${current}]]`, sim && `and looks at the proposed change "${titleOf(sim.preview.change)}" (id ${sim.preview.change.id})`].filter(Boolean).join(" ");
  const panel = side && page === "world" && (
    side.is === "thing" ? tree.things.has(side.id) && <ThingPanel key={side.id} id={side.id} onVisit={visit} onClose={() => { setSide(undefined); }} onAsk={ask}
      onBack={side.from && <button type="button" className="link small muted row" onClick={close}><ArrowLeft aria-hidden size={14} />{T.previous}</button>} />
    : side.is === "code" ? <CodePanel key={side.id} id={side.id} onClose={close} />
    : side.is === "place" ? <PlacePanel level={level} atlas={atlas} onVisit={visit} onClose={close} onSource={setSource} onSuggestions={() => setSide({ is: "suggestions" })} />
    : side.is === "add" ? <Add way={side.way} instead={instead} onAsk={ask} onWay={(way) => { setSide({ is: "add", way }); setInstead(undefined); if (way && way !== "code" && way !== "places" && !way.startsWith("new") && place !== level) { setInstead(atlas.name(level)); see({ level: place }); } }} place={side.way?.startsWith("new") && raw && (into === undefined || place !== into) ? level : place} onPlace={(id) => { setInto(id); setInstead(undefined); see({ level: id }); }} onDraft={setDraft} onChange={onChange} onClose={close}
        onAdded={(id) => { setDraft(undefined); if (!id) { setSide(undefined); see({ level: "", filter: {} }); } else setSide(side.way?.startsWith("place") ? { is: "add" } : { is: "thing", id }); }} />
    : side.is === "change" ? sim && about?.is === "change" ? <ChangePanel key={side.id} sim={sim} list={view === "list"} onSee={visit} onAsk={() => setSide({ is: "ask", change: side.id })} onGone={() => setSide(undefined)} onClose={close} />
        : noPreview ? <BrokenChange id={side.id} problem={noPreview} onGone={() => setSide(undefined)} onClose={close} />
        : <Panel title={T.simulation} onClose={close}><div className="stack"><span className="skeleton" /><span className="skeleton" style={{ width: "70%" }} /></div></Panel>
    : side.is === "question" ? question && <QuestionPanel key={question.id} request={question} onSee={visit} onClose={close} />
    : side.is === "shown" ? shown && <Panel title={T.pointsAt(shown.agent ?? T.commandLine, pointed.length)} start={<Avatar large name={shown.agent ?? T.commandLine} />} onClose={close} footer={<Button full onClick={() => { onPutAway?.(); close(); }}>{T.putAway}</Button>}>{shown.note && <p>{shown.note}</p>}<Numbered ids={pointed} onSee={visit} /></Panel>
    : side.is === "suggestions" ? <Panel title={T.suggested(suggested.length)} sub={T.suggestionsText} onClose={close}>{suggested.length ? <div>{[...new Set(suggested)].map((id) => <Line key={id} title={whole.name(id)} text={whole.where(id) || T.all} onClick={() => visit(id)} />)}</div> : <p className="muted">{T.noneLeft}</p>}</Panel>
    : <AskPanel agent={helper} onAgent={(a) => see({ agent: a })} where={where} level={level} about={side.about} change={side.change} onChange={onChange} onForget={() => setSide({ is: "ask" })} onSee={visit} onClose={close} onConnect={onConnect} />
  );
  const nothing = view !== "list" && !scene.things.some((t) => t.place === level || (t.id !== INTERNET && atlas.within(t.id, level))) && !scene.places.some((p) => p.parent === level) && !draft;
  const only = isFiltered && <Banner icon={ListFilter} action={<Button size="sm" variant="ghost" onClick={() => see({ filter: {} })}>{T.showAll}</Button>}><b>{T.only(filterName ?? "")}</b></Banner>;
  const onCode = (id: string) => { setSource(undefined); see({ page: "world" }); setDraft(undefined); setSide({ is: "code", id }); };
  const lines = <Now onCode={onCode} onChange={onChange} onShown={shown && pointed.length ? () => { setSide({ is: "shown" }); show(pointed); } : undefined} shown={shown} pointed={pointed.length} suggested={suggested.length} onSuggestions={() => setSide({ is: "suggestions" })}
    onQuestion={onQuestion} onConnect={onConnect} onAgent={() => see({ page: "agents" })} onChanges={() => see({ page: "changes" })} onAsk={(id) => (agents.find((a) => a.id === id)?.ai ? onAsk(id) : see({ page: "agents" }))} onHide={() => see({ tray: false })} />;
  const calls = waiting.length + (pointed.length && shown ? 1 : 0) + (suggested.length ? 1 : 0) + changes.length, tray = !example && seen.tray, decide = waiting.length + changes.length + new Set(suggested).size;

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Boxes aria-hidden />Infrarium</div>
        <button type="button" className="find" onClick={() => setPalette(true)}><SearchIcon aria-hidden />{T.search}<Kbd>{CTRL} K</Kbd></button>
        <nav aria-label={T.menu} className="stack tight">
          <NavItem icon={Cube} label={T.world} here={page === "world"} onClick={() => see({ page: "world" })} />
          {!example && <NavItem icon={ArrowLeftRight} label={T.changes} count={decide} countLabel={`, ${T.nToDecide(decide)}`} here={page === "changes"} onClick={() => see({ page: "changes" })} />}
          {!example && <NavItem icon={Bot} label={T.agents} here={page === "agents"} onClick={() => see({ page: "agents" })} />}
        </nav>
        <h2 className="places">{T.placesMenu}</h2>
        <div className="scroll"><Tree label={T.placesMenu} nodes={nodes} here={page === "world" ? level : "-"} path={["", ...atlas.path(level)]} onGo={go} /></div>
        {!example && <NavItem icon={Settings2} label={T.settings} here={page === "settings"} onClick={() => see({ page: "settings" })} />}
      </aside>

      <div className="main">
        {problem && <Problem>{problem}</Problem>}
        {page === "world" || !settings ? <>
          <header className="top">
            <Breadcrumb path={path} onGo={go} />
            {!empty && <Button variant="ghost" className="sum" aria-pressed={side?.is === "place"} title={T.details} onClick={() => setSide(side?.is === "place" ? undefined : { is: "place" })}>{T.things(count)}{summed && ` · ${summed}`}</Button>}
            {example && (view === "list" || isFiltered || lens !== "simple") && <Badge icon={FlaskConical}>{T.example} {T.exampleText}</Badge>}
            {unread && <Button size="sm" variant="ghost" icon={TriangleAlert} style={{ color: "var(--warn)" }} onClick={() => setSource(unread.id)}>{T.unreadable(world.sources.filter((s) => s.problem).length)}</Button>}
            <span className="grow" />
            {example ? <Button variant="primary" icon={Plus} onClick={() => add()}>{T.exampleLeave}</Button> : <>
              <Button variant="secondary" icon={Plus} aria-pressed={side?.is === "add"} onClick={() => (side?.is === "add" ? close() : add())}>{T.add}</Button>
              <Button variant="primary" icon={MessageCircle} aria-pressed={side?.is === "ask"} onClick={ask}>{T.askAgent}</Button></>}
          </header>
          <div className="stage">
            <div className="canvas">
              {view === "list" ? <Listing sim={sim} level={level} atlas={atlas} only={only} selected={current} onSelect={open} />
                : <World {...scene} level={level} onLevel={enter} selected={drawn} onSelect={select} flat={view === "2d"} theme={theme} eye={eye} pins={[...pins, ...hands]} lit={lit} inset={{ left: tray && (view === "2d" || pins.length) ? 300 : 0, bottom: 44, top: sim || lens !== "simple" || isFiltered || example ? 40 : 0 }} placeLabel={placeLabel} note={note} />}
              {nothing && !side && <div className="nothing"><Empty icon={FolderSearch} title={isFiltered ? T.hidden : empty ? T.noWorld : T.emptyLevel} text={isFiltered ? "" : T.emptyText} action={isFiltered ? <Button onClick={() => see({ filter: {} })}>{T.showAll}</Button> : <div className="row"><Button variant="primary" icon={MessageCircle} onClick={ask}>{T.askAgent}</Button><Button icon={FileCode2} onClick={() => add("code")}>{T.code}</Button></div>} /></div>}

              {sim && view !== "list" && <div className="over" data-tray={tray || undefined}><div className="sim"><Segmented label={T.simulation} value={now ? "before" : "after"} onChange={(v: "before" | "after") => setNow(v === "before")} options={[{ value: "before", label: T.before }, { value: "after", label: T.after }]} /><span role="status">{now ? T.nothingDoneYet : T.sureOf[sim.sure]}</span></div></div>}
              {!sim && view !== "list" && (example || isFiltered || lens !== "simple") && <div className="over" data-tray={tray || undefined}>
                {lens !== "simple" ? <Banner icon={LENS[lens]} action={<Button size="sm" variant="ghost" onClick={() => see({ lens: "simple" })}>{T.leave}</Button>}><b>{T.lens[lens]}.</b> {T.lensText[lens]}</Banner>
                  : isFiltered ? only
                    : <Banner icon={FlaskConical}><b>{T.example}</b> {T.exampleText}</Banner>}</div>}

              {!example && <div className="activity">{seen.tray ? lines : <Button icon={Activity} onClick={() => see({ tray: true })}>{T.now}{calls ? <span className="count">{calls}</span> : null}</Button>}</div>}

              <div className="tools" role="toolbar" aria-label={T.view}><div className="toolbar">
                <Segmented label={T.view} value={view} onChange={(v: View) => see({ view: v })} options={[{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }, { value: "list", label: T.list, icon: List }]} />
                {view === "list" && filters.length > 1 && <><hr /><Menu label={T.filter} trigger={<Button variant="ghost" icon={ListFilter} aria-pressed={isFiltered}>{filterName ?? T.filterAll}</Button>} items={filters} /></>}
                {view !== "list" && <><hr />
                  <Menu label={T.lensMenu} trigger={<Button variant="ghost" icon={Layers} aria-pressed={lens !== "simple" || isFiltered}>{lens !== "simple" || !isFiltered ? T.lens[lens] : filterName}</Button>} items={[{ group: T.lensMenu }, ...(Object.keys(LENS) as Lens[]).map((l) => ({ label: T.lens[l]!, icon: LENS[l], on: l === lens, onSelect: () => see({ lens: l }) })), ...(filters.length > 1 ? ["line" as const, { group: T.filter }, ...filters] : [])]} />
                  <hr />
                  <IconButton icon={ArrowUp} label={T.up} keys={T.escape} disabled={!level} onClick={() => go(atlas.spots.get(level)!.parent)} />
                  <IconButton icon={Minus} label={T.zoomOut} keys="−" onClick={() => eye.current?.zoom(1 / 1.5)} /><IconButton icon={Plus} label={T.zoomIn} keys="+" onClick={() => eye.current?.zoom(1.5)} />
                  {view === "3d" && <><IconButton icon={RotateCcw} label={T.turnLeft} keys="A" onClick={() => eye.current?.turn(-Math.PI / 4)} /><IconButton icon={RotateCw} label={T.turnRight} keys="E" onClick={() => eye.current?.turn(Math.PI / 4)} /></>}
                  <IconButton icon={Maximize} label={T.overview} keys="0" onClick={() => eye.current?.reset()} />
                  <Hints /></>}
              </div></div>
            </div>
            {panel && <div className="dock">{panel}</div>}
          </div>
        </> : page === "agents" ? <><div className="bar" /><Agents onConnect={onConnect} onAsk={onAsk} onVisit={visit} onQuestion={onQuestion} /></>
          : page === "changes" ? <><div className="bar" /><Changes onChange={onChange} suggested={suggested} onQuestion={onQuestion} onVisit={visit} onSource={setSource} onAgent={() => see({ page: "agents" })} /></>
          : <><div className="bar" /><Settings {...settings} onSource={setSource} onConnect={setConnect} onAgent={setAgent} /></>}
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      {!example && <><ConnectDialog kind={connect} onClose={() => setConnect(undefined)} /><AgentDialog id={agent} onClose={() => setAgent(undefined)} onOther={() => { setAgent(undefined); setConnect("ai"); }} /><SourceDialog id={source} onCode={onCode} onClose={() => setSource(undefined)} /></>}
    </div>
  );
}

/** What waits for the person, then the last call of each agent, with its time. Only an agent that really works now moves. */
function Now({ onCode, onChange, shown, pointed, suggested, onShown, onSuggestions, onQuestion, onConnect, onChanges, onAgent, onAsk, onHide }: { onCode(id: string): void; onChange(id: string): void; shown?: Schemas["Shown"]; pointed: number; suggested: number; onShown?(): void; onSuggestions(): void; onQuestion(id: string): void; onConnect(): void; onChanges(): void; onAgent(id: string): void; onAsk(id: string): void; onHide(): void }) {
  const { agents, requests, events, changes, world, tree } = useAll(), doing = useDoing(), [, tick] = useState(0), [fresher, setFresher] = useState(false), [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const look = () => void window.infrarium.nextVersion().then(setFresher, () => undefined);
    look();
    const t = setInterval(look, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const uncoded = useMemo(() => bare(world, tree), [world, tree]);
  const waiting = requests.filter((r) => !r.answeredAt), working = agents.filter(doing);
  const told = waiting.slice(0, 3).map((r) => r.agentId); // their question says it already
  const last = agents.filter((a) => a.seenAt && !working.includes(a) && !told.includes(a.id)).sort((a, b) => b.seenAt!.localeCompare(a.seenAt!)).slice(0, 3);
  const already = (e: Schemas["Event"]) => e.type === "change.proposed" && changes.some((c) => c.id === e.target); // it has its own line
  const latest = last.length ? undefined : events.find((e) => did(e) && !already(e)), quiet = !waiting.length && !working.length && !suggested && !onShown && !changes.length && !fresher && !uncoded.length;
  return (
    <section className="tray" aria-label={T.now}>
      <header className="row"><h2 className="h-section grow">{T.now}</h2><IconButton size="sm" icon={Minus} label={T.hide} onClick={onHide} /></header>
      {quiet && <p className="muted small calm">{T.quiet}</p>}
      {waiting.slice(0, 3).map((r) => <Line key={r.id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={r.text.length > 70 ? `${r.text.slice(0, 68)}…` : r.text} text={`${T.waitsForYou(r.agent ?? T.commandLine)} · ${ago(r.askedAt)}`} onClick={() => onQuestion(r.id)} />)}
      {changes.slice(0, 2).map((c) => <Line key={c.id} start={<Avatar name={c.project ? "Infrarium" : byWhom(c)} person={c.actor === "human"} />} title={titleOf(c)} text={`${T.toDecideOne} · ${ago(c.at)}`} onClick={() => onChange(c.id)} />)}
      {uncoded.slice(0, 2).map((u) => <BareLine key={u.id} of={u} onClick={() => onCode(u.id)} />)}
      {suggested > 0 && <Line start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={T.suggested(suggested)} text={T.suggestionsText} onClick={onSuggestions} />}
      {onShown && shown && <Line start={<Avatar name={shown.agent ?? T.commandLine} />} title={T.pointsAt(shown.agent ?? T.commandLine, pointed)} text={shown.note} end={<MousePointerClick aria-hidden />} onClick={onShown} />}
      {working.map((a) => <Line key={a.id} start={<Avatar name={a.name} busy />} title={doing(a)} text={a.name} onClick={() => onAsk(a.id)} />)}
      {last.map((a) => { const e = events.find((x) => x.agent === a.id && did(x) && x.type !== "agent.connected" && !already(x)); return <Line key={a.id} start={<Avatar name={a.name} />} title={e ? did(e) : T.readWorld} text={`${a.name} · ${ago(e ? e.time : a.seenAt!)}`} onClick={() => onAgent(a.id)} />; })}
      {latest && <Line start={<Avatar name={who(latest)} person={latest.actor === "human"} />} title={did(latest)} text={`${who(latest)} · ${ago(latest.time)}`} onClick={onChanges} />}
      {fresher && <div className="line still"><span className="grow"><b>{T.newVersion}</b></span><Button size="sm" busy={leaving} onClick={() => { setLeaving(true); void window.infrarium.restart().finally(() => setLeaving(false)); }}>{T.restart}</Button></div>}
      {!agents.length && <Line start={<span className="mark agent small"><Plus aria-hidden /></span>} title={T.connect} text={T.noAgent} onClick={onConnect} />}
    </section>
  );
}

/** What becomes of a thing, in two words. What is estimated says so. */
function simNote(sim: Simulation, id: string) {
  const m = sim.marks.get(id);
  if (!m) return undefined;
  const say = m.sure === "unknown" ? T.effectUnknown : m.change === "add" ? T.notMade : m.change === "remove" ? T.willGo : m.hit ? T.hitShort[m.hit]! : T.willChange;
  return m.sure === "estimated" ? `≈ ${say}` : say;
}

function Listing({ sim, level, atlas, only, selected, onSelect }: { sim?: Simulation; /** Says what the filter leaves out. */ only?: ReactNode; level: string; atlas: Atlas; selected?: string; onSelect(id: string): void }) {
  const { bill } = useAll(), [all, setAll] = useState(false), [most, setMost] = useState(200);
  const rows = useMemo(() => atlas.tree.world.things.filter((t) => t.id !== INTERNET && (all || t.prominence === "block") && atlas.within(t.id, level)), [atlas, all, level]);
  const details = useMemo(() => atlas.tree.world.things.some((t) => t.prominence !== "block"), [atlas]);
  return (
    <div className="listing">
      {only}
      {details && <div className="row" style={{ padding: "10px 12px" }}><Checkbox label={T.withDetails} checked={all} onChange={setAll} /></div>}
      <table className="table"><thead><tr><th>{T.name}</th><th>{T.type}</th><th>{T.where}</th><th>{T.state}</th><th>{T.cost}</th></tr></thead><tbody>{rows.slice(0, most).map((t) => { const why = sim ? simNote(sim, t.id) : trouble(t), I = iconOf(t), cost = bill?.of(t.id); return (
        <tr key={t.id} aria-selected={t.id === selected} onClick={() => onSelect(t.id)}><td><span className="row"><I aria-hidden size={16} className="muted" /><button type="button" className="link">{atlas.name(t.id)}</button></span></td><td className="muted">{word(t.label)}</td><td className="muted">{atlas.where(t.id)}</td>
          <td>{why ? <Badge tone="warn" icon={TriangleAlert}>{why}</Badge> : t.suggested ? <Badge tone="agent">{T.suggestion}</Badge> : <span className="muted">{t.origin === "hand" ? T.byHand : T.life[t.lifecycle]}</span>}</td><td className="muted">{cost && short(cost)}</td></tr>); })}</tbody></table>
      {!rows.length && <Empty icon={FolderSearch} title={only ? T.hidden : T.emptyLevel} text="" />}
      {rows.length > most && <div className="more"><Button onClick={() => setMost(most + 500)}>{T.showMore(rows.length - most)}</Button></div>}
    </div>
  );
}

function Hints() {
  const [open, setOpen] = useState(false), k = (...x: string[]) => x.map((y) => <span key={y}> <Kbd>{y}</Kbd></span>);
  return <><IconButton icon={CircleHelp} label={T.moving} onClick={() => setOpen(true)} />
    <Dialog open={open} onClose={() => setOpen(false)} title={T.moving}><div style={{ marginTop: 14 }}><Facts rows={[
      [T.hints.enter!, T.hints.enterHow], [T.up, <span key="u">{T.hints.upHow}{k(T.escape)}</span>], [T.hints.move!, T.hints.moveHow], [T.hints.turn!, <span key="t">{T.hints.turnHow}{k("A", "E")}</span>],
      [T.hints.zoom!, <span key="z">{T.hints.zoomHow}{k("+", "−")}</span>], [T.overview, <span key="o">{k("0")}</span>], [T.add, <span key="n">{k("N")}</span>], [T.search, <span key="s">{k(CTRL, "K")}</span>]]} /></div></Dialog></>;
}
