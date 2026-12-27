import { ArrowLeft, ArrowLeftRight, ArrowUp, Bot, Box as Cube, Boxes, Check, CircleHelp, Coins, FileCode2, Eye as EyeIcon, Layers, List, Maximize, MessageCircle, Minus, Pencil, Plus, RotateCcw, RotateCw, Search as SearchIcon, Settings2, ShieldAlert, Square, SquareStack, Terminal, Trash2, TriangleAlert, Activity, Globe } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, Badge, Banner, Breadcrumb, Button, Checkbox, Choices, CommandPalette, Dialog, Empty, Facts, Field, Figures, IconButton, Input, Kbd, Line, Menu, More, NavItem, Panel, Progress, Search, Segmented, Select, Steps, Switch, toasts, Tree, type Command, type Node } from "../src/ds";
import { Model } from "../src/ds/world/Model";
import type { ShapeKind } from "../src/ds/world/shapes";
import { canDraw, World, type Eye, type Pin } from "../src/ds/world/World";
import { ADDRESS, agentsOf, AIS, changes as CHANGES, KINDS, links as LINKS, places as PLACES, things as THINGS, type Agent, type Ai, type Change, type Thing, type Way } from "./data";

type Page = "world" | "changes" | "agents" | "settings";
type Side = { is: "thing" } | { is: "change"; id: string } | { is: "add"; kind?: ShapeKind } | { is: "ask" } | undefined;
type Lens = "simple" | "access" | "cost" | "state";
const LENS = { simple: ["Vue simple", EyeIcon], access: ["Ouvert à Internet", Globe], cost: ["Coût", Coins], state: ["État", Activity] } as const;
const called = (a: Ai) => (a.id === "other" ? "Une autre IA" : a.name);
const euro = (n: number) => `${n.toLocaleString("fr-FR")} €`;
const MAC = navigator.platform.startsWith("Mac"), CTRL = MAC ? "⌘" : "Ctrl";

export function App() {
  const [page, setPage] = useState<Page>("world"), [level, setLevel] = useState(""), [selected, setSelected] = useState<string>(), [side, setSide] = useState<Side>();
  const [view, setView] = useState<"3d" | "2d" | "list">(() => (canDraw() ? "3d" : "list")), [lens, setLens] = useState<Lens>("simple"), [things, setThings] = useState<Thing[]>(THINGS), [links, setLinks] = useState(LINKS), [changes, setChanges] = useState<Change[]>(CHANGES);
  const [palette, setPalette] = useState(false), [connect, setConnect] = useState<"way" | "ai">(), [ai, setAi] = useState(AIS[0]!), [ways, setWays] = useState<Way[]>(["program", "inside"]), [stopped, setStopped] = useState(false), [tray, setTray] = useState(true), [draft, setDraft] = useState<Thing>(), [lit, setLit] = useState<string[]>([]), [before, setBefore] = useState(false);
  const [mode, setMode] = useState<"auto" | "light" | "dark">("auto"), [system, setSystem] = useState(() => document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const agents = agentsOf(ai).filter((a) => ways.includes(a.id));
  const theme = mode === "auto" ? system : mode, eye = useRef<Eye>(null);
  const initial = useRef(document.documentElement.dataset.theme);

  useEffect(() => { if (mode === "auto") { if (initial.current) document.documentElement.dataset.theme = initial.current; else delete document.documentElement.dataset.theme; } else document.documentElement.dataset.theme = mode; }, [mode]);
  useEffect(() => { const m = matchMedia("(prefers-color-scheme: dark)"), f = () => !initial.current && setSystem(m.matches ? "dark" : "light"); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);

  const parentOf = useCallback((id: string) => PLACES.find((p) => p.id === id)?.parent ?? things.find((t) => t.id === id)?.place ?? "", [things]);
  const chain = useCallback((id: string) => { const out: string[] = []; for (let c = id; c; c = parentOf(c)) out.unshift(c); return out; }, [parentOf]);
  const nameOf = (id: string) => PLACES.find((p) => p.id === id)?.name ?? things.find((t) => t.id === id)?.name ?? (id ? id : "Tout");
  const within = useCallback((id: string, place: string) => !place || chain(id).includes(place), [chain]);

  const open = side?.is === "change" ? changes.find((c) => c.id === side.id) : undefined;
  const running = changes.filter((c) => c.state === "running"), ready = changes.filter((c) => c.state === "ready");

  /* The world as it is, plus what is looked at but does not exist yet. */
  const shown = useMemo<Thing[]>(() => {
    const ghosts = [...changes.filter((c) => (c.state === "ready" && !before && c.id === open?.id) || c.state === "running").flatMap((c) => c.adds.filter((a) => !things.some((t) => t.id === a.id))), ...(draft ? [draft] : [])];
    return [...things.map((t) => ({ ...t, change: !before && open?.removes.includes(t.id) && open.state !== "done" ? "remove" as const : undefined, tone: lens === "access" && view !== "list" ? (t.open ? "warn" as const : undefined) : lens !== "cost" || view === "list" ? t.tone : undefined })), ...ghosts.map((g) => ({ ...g, change: "add" as const }))];
  }, [things, changes, open, draft, lens, before, view]);
  const shownLinks = useMemo(() => [...links.map((l) => (lens === "access" && l.from === "net" ? { ...l, tone: "warn" as const } : l)), ...changes.filter((c) => (c.id === open?.id && c.state === "ready" && !before) || c.state === "running").flatMap((c) => c.links.filter((l) => !links.some((x) => x.from === l.from && x.to === l.to)).map((l) => ({ ...l, tone: "agent" as const })))], [links, changes, open, lens, before]);

  const go = useCallback((id: string) => { setPage("world"); setLevel(id); setSelected(undefined); setLit([]); setSide((s) => (s?.is === "thing" ? undefined : s)); }, []);
  const select = useCallback((id?: string) => { setSelected(id); setLit([]); setSide((s) => (id ? { is: "thing" } : s?.is === "thing" ? undefined : s)); }, []);
  /** Goes where x is, and opens it. */
  const visit = useCallback((id: string) => { setPage("world"); if (view === "list") setView("3d"); setLevel(parentOf(id)); setSelected(id); setLit([]); setSide({ is: "thing" }); }, [parentOf, view]);
  const look = (c: Change) => { setPage("world"); setBefore(false); setSelected(undefined); setDraft(undefined); setLit([]); if (view === "list") setView("3d"); setSide({ is: "change", id: c.id }); const at = c.adds[0]?.place ?? parentOf(c.ops[0]!.at); setLevel(at); };
  const close = () => { setSide(undefined); setSelected(undefined); setDraft(undefined); setLit([]); };
  const add = (kind?: ShapeKind) => { setPage("world"); setSelected(undefined); if (view === "list") setView("3d"); setSide({ is: "add", kind }); };

  const approve = (id: string) => { setChanges((l) => l.map((c) => (c.id === id ? { ...c, state: "running", at: 0 } : c))); toasts.add({ title: "C’est parti", description: "Tu peux continuer. Le travail reste visible dans « En ce moment »." }); };
  const refuse = (id: string) => { setChanges((l) => l.map((c) => (c.id === id ? { ...c, state: "refused" } : c))); close(); toasts.add({ title: "Refusé", description: "Rien n’a été créé." }); };

  // Work goes on step by step, as events from the engine would make it.
  useEffect(() => {
    if (!running.length || stopped) return;
    const timer = setTimeout(() => setChanges((l) => l.map((c) => (c.state !== "running" ? c : c.at + 1 >= c.ops.length ? { ...c, state: "done", at: c.ops.length, when: "À l’instant" } : { ...c, at: c.at + 1 }))), 3200);
    return () => clearTimeout(timer);
  }, [changes, stopped, running.length]);
  const finished = useRef(new Set(CHANGES.filter((c) => c.state === "done").map((c) => c.id)));
  useEffect(() => {
    for (const c of changes) {
      if (c.state === "running" && c.at > 0 || c.state === "done") if (c.adds.some((a) => !things.some((t) => t.id === a.id))) { setThings((l) => [...l, ...c.adds.filter((a) => !l.some((t) => t.id === a.id))]); setLinks((l) => [...l, ...c.links]); }
      if (c.state === "done" && !finished.current.has(c.id)) { finished.current.add(c.id); toasts.add({ title: `Terminé : ${c.title}`, description: "Vérifié à l’instant.", actionProps: { children: "Voir", onClick: () => visit(c.adds[0]?.id ?? c.ops[0]!.at) } }); }
    }
  }, [changes]); // eslint-disable-line

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || el.closest("[role=dialog], [role=menu], [role=listbox]") || (e.key !== "Escape" && el.closest("input, textarea"))) return;
      if (e.key === "Escape") { if (side) close(); else if (level && page === "world") go(parentOf(level)); }
      else if (page !== "world") return;
      else if (e.key === "+" || e.key === "=") eye.current?.zoom(1.5);
      else if (e.key === "-") eye.current?.zoom(1 / 1.5);
      else if (e.key === "0") eye.current?.reset();
      else if (e.key === "q" || e.key === "a") eye.current?.turn(-Math.PI / 4);
      else if (e.key === "e") eye.current?.turn(Math.PI / 4);
      else if (e.key === "n") add();
      else if (e.key === "1") setView("3d"); else if (e.key === "2") setView("2d"); else if (e.key === "3") setView("list");
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const count = (id: string) => things.filter((t) => t.id !== "net" && within(t.id, id)).length;
  const cost = (id: string) => things.filter((t) => within(t.id, id)).reduce((s, t) => s + (t.cost ?? 0), 0);
  const unknown = (id: string) => things.filter((t) => t.id !== "net" && within(t.id, id) && t.cost === undefined).length;
  const warn = (id: string) => things.find((t) => t.tone && within(t.id, id));
  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;
  const summary = [plural(count(level), "élément"), lens === "cost" || level ? `≈ ${euro(cost(level))} par mois${unknown(level) ? ", prix inconnu pour " + unknown(level) : ""}` : ""].filter(Boolean).join(" · ");
  const nodes = (parent: string): Node[] => PLACES.filter((p) => p.parent === parent).map((p) => ({ id: p.id, label: p.name, icon: p.icon, alert: warn(p.id) && `${warn(p.id)!.name} : ${warn(p.id)!.state.toLowerCase()}`, children: nodes(p.id) }));
  const path = [{ id: "", label: "Tout" }, ...chain(level).map((id) => ({ id, label: nameOf(id), near: PLACES.filter((p) => p.parent === parentOf(id)).map((p) => ({ id: p.id, label: p.name })) }))];

  const pins: Pin[] = [
    ...running.map((c) => ({ at: c.ops[c.at]!.at, key: c.id, label: `${c.by} : ${c.ops[c.at]!.title}`, onClick: () => look(c), body: <><Avatar name={c.by === "Toi" ? "Infrarium" : c.by} />{c.by === "Toi" ? "Infrarium" : c.by} · {c.ops[c.at]!.title.replace(/^./, (x) => x.toLowerCase())}</> })),
    ...(open?.state === "ready" && !before ? open.ops.filter((o, i) => open.ops.findIndex((x) => x.at === o.at) === i).map((o) => ({ at: o.at, key: `n${o.at}`, className: "num", label: o.title, body: open.ops.map((x, i) => (x.at === o.at ? i + 1 : 0)).filter(Boolean)[0] })) : []),
    ...(side?.is === "ask" ? lit.map((id, i) => ({ at: id, key: `a${id}`, className: "num", label: nameOf(id), body: i + 1, onClick: () => visit(id) })) : []),
  ];
  const commands: Command[] = [
    ...things.filter((t) => t.id !== "net").map((t) => ({ id: t.id, group: "Éléments", label: t.name, text: chain(t.place).map(nameOf).join(" › "), icon: KINDS[t.kind].icon, run: () => visit(t.id) })),
    ...PLACES.map((p) => ({ id: `p${p.id}`, group: "Lieux", label: p.name, text: p.what, icon: p.icon, run: () => go(p.id) })),
    { id: "new", group: "Actions", label: "Ajouter une ressource", icon: Plus, run: () => add() },
    { id: "ask", group: "Actions", label: "Demander à un agent", icon: MessageCircle, run: () => { setPage("world"); setSide({ is: "ask" }); } },
    ...ready.map((c) => ({ id: `c${c.id}`, group: "Actions", label: `Décider : ${c.title}`, icon: ArrowLeftRight, run: () => look(c) })),
    { id: "agent", group: "Actions", label: "Connecter un agent", icon: Bot, run: () => { setPage("agents"); setConnect("way"); } },
    { id: "theme", group: "Actions", label: theme === "dark" ? "Passer en clair" : "Passer en sombre", icon: Settings2, run: () => setMode(theme === "dark" ? "light" : "dark") },
  ];

  const thing = selected ? shown.find((t) => t.id === selected) : undefined;
  const panel = side && page === "world" && (
    side.is === "thing" ? thing && <ThingPanel thing={thing} theme={theme} links={links} nameOf={nameOf} where={chain(thing.place).map(nameOf).join(" › ") || "Dehors"} onVisit={visit} onClose={close} onAsk={() => setSide({ is: "ask" })} changes={changes.filter((c) => c.ops.some((o) => o.at === thing.id))} onChange={look} />
    : side.is === "change" ? open && <ChangePanel change={open} stopped={stopped} onApprove={() => approve(open.id)} onRefuse={() => refuse(open.id)} onClose={close} onAt={(id) => { setLevel(shown.find((t) => t.id === id)?.place ?? level); setLit([id]); }} />
    : side.is === "add" ? <AddPanel key={side.kind ?? "list"} kind={side.kind} level={level} theme={theme} things={things} onLevel={go} onKind={(k) => setSide({ is: "add", kind: k })} onDraft={setDraft} onClose={close} onAsk={() => setSide({ is: "ask" })} onOther={(t) => toasts.add({ title: t, description: "Cette étape existe déjà dans l’application. Elle n’est pas refaite dans ce prototype." })}
        onReady={(t, exposed) => {
          const id = `c${Date.now()}`, from = t.place && things.find((x) => x.place === t.place && x.kind === "server");
          setChanges((l) => [{ id, title: `Créer ${t.name}`, by: "Toi", when: "À l’instant", why: "Préparé par toi dans le monde.", env: t.env === "Test" ? "test" : "production", state: "ready", at: 0, ops: [{ title: `Créer ${t.name}`, text: `${chain(t.place).map(nameOf).join(" › ")}`, at: t.id }, { title: "Vérifier qu’il répond", text: "Sinon, il est retiré", at: t.id }], adds: [t], links: exposed ? [{ from: "net", to: t.id }] : from && t.data ? [{ from: from.id, to: t.id }] : [], removes: [], cost: `+${t.cost} € par mois`, access: exposed ? "1 ouverture à Internet" : "Aucun nouveau", data: "Aucune touchée", undo: "Oui" }, ...l]);
          setDraft(undefined); setSide({ is: "change", id });
        }} />
    : <AskPanel agents={agents} onConnect={() => setConnect("way")} onClose={close} nameOf={nameOf} onVisit={visit} onLit={(ids) => { setLit(ids); setLevel(""); }} />
  );

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Boxes aria-hidden />Infrarium</div>
        <button type="button" className="find" onClick={() => setPalette(true)}><SearchIcon aria-hidden />Rechercher<Kbd>{CTRL} K</Kbd></button>
        <nav aria-label="Menu" className="stack tight">
          <NavItem icon={Cube} label="Monde" here={page === "world"} onClick={() => setPage("world")} />
          <NavItem icon={ArrowLeftRight} label="Changements" count={ready.length} countLabel={`, ${ready.length} à décider`} here={page === "changes"} onClick={() => setPage("changes")} />
          <NavItem icon={Bot} label="Agents" here={page === "agents"} onClick={() => setPage("agents")} />
        </nav>
        <h2 className="places">Lieux</h2>
        <div className="scroll"><Tree label="Lieux" nodes={[{ id: "", label: "Tout", icon: SquareStack, children: nodes("") }]} here={page === "world" ? level : "-"} path={["", ...chain(level)]} onGo={go} /></div>
        <NavItem icon={Settings2} label="Réglages" here={page === "settings"} onClick={() => setPage("settings")} />
        <p className="sample">Prototype, données d’exemple</p>
      </aside>

      <div className="main">
        {page === "world" ? <>
          <header className="top">
            <Breadcrumb path={path} onGo={go} />
            <span className="sum muted ellipsis">{summary}</span>
            <span className="grow" />
            <Button variant="ghost" icon={MessageCircle} aria-pressed={side?.is === "ask"} onClick={() => { setSelected(undefined); setSide(side?.is === "ask" ? undefined : { is: "ask" }); }}>Demander</Button>
            <Button variant="primary" icon={Plus} onClick={() => add()}>Ajouter</Button>
          </header>
          <div className="stage">
            <div className="canvas">
              {view === "list" ? <ThingTable things={shown.filter((t) => t.id !== "net" && within(t.id, level))} where={(t) => chain(t.place).map(nameOf).join(" › ")} selected={selected} onSelect={select} />
                : <World places={PLACES} things={shown} links={shownLinks} level={level} onLevel={(id) => { setLevel(id); setSelected(undefined); setSide((s) => (s?.is === "thing" ? undefined : s)); }} selected={selected} onSelect={select} flat={view === "2d"} theme={theme} eye={eye} pins={pins} lit={lit}
                  inset={{ left: tray && view === "2d" ? 300 : 0, bottom: 44, top: open?.state === "ready" ? 40 : 0 }}
                  placeLabel={(id) => { const p = PLACES.find((x) => x.id === id)!, w = lens === "simple" || lens === "state" ? warn(id) : undefined; return { icon: p.icon, text: lens === "cost" ? (cost(id) ? euro(cost(id)) : "prix inconnu") : lens === "access" ? plural(things.filter((t) => t.open && within(t.id, id)).length, "ouvert") : String(count(id)), alert: w && `${w.name} : ${w.state}` }; }}
                  note={(id) => { const t = shown.find((x) => x.id === id)!; if (id === "net") return undefined; return t.change === "add" ? "pas encore créé" : lens === "cost" ? (t.cost === undefined ? "prix inconnu" : euro(t.cost)) : lens === "state" ? t.state : lens === "access" ? (t.open ? "ouvert" : "fermé") : undefined; }} />}

              {open?.state === "ready" && view !== "list" && <div className="over" data-tray={tray || undefined}><div className="sim"><Segmented label="Simulation" value={before ? "before" : "after"} onChange={(v: "before" | "after") => setBefore(v === "before")} options={[{ value: "before", label: "Avant" }, { value: "after", label: "Après" }]} /><span>{before ? "Ton infrastructure maintenant" : "Simulation, rien n’est créé"}</span></div></div>}
              {lens !== "simple" && view !== "list" && !open && <div className="over" data-tray={tray || undefined}><Banner icon={LENS[lens][1]} action={<Button size="sm" variant="ghost" onClick={() => setLens("simple")}>Quitter</Button>}>{{ access: <><b>Ouvert à Internet.</b> En orange, ce que tout le monde peut atteindre.</>, cost: <><b>Coût par mois.</b> Estimé. Un prix inconnu n’est jamais compté comme zéro.</>, state: <><b>État.</b> Ce qui a été lu, et quand.</> }[lens]}</Banner></div>}

              <div className="activity">{tray ? (
                <section className="tray" aria-label="En ce moment">
                  <header className="row"><h2 className="h-section grow">En ce moment</h2><IconButton size="sm" icon={Minus} label="Réduire" onClick={() => setTray(false)} /></header>
                  {ready.map((c) => <Line key={c.id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={c.title} text={c.by === "Toi" ? "Préparé par toi, à approuver" : `${c.by} attend ta décision`} onClick={() => look(c)} />)}
                  {running.map((c) => <Line key={c.id} start={<Avatar name={c.by} person={c.by === "Toi"} busy={!stopped} />} title={stopped ? "En pause" : c.ops[c.at]!.title} text={<>{c.by === "Toi" ? "Infrarium, pour toi" : c.by} · étape {c.at + 1} sur {c.ops.length}<Progress label={c.title} value={(c.at + 0.5) / c.ops.length} /></>} onClick={() => look(c)} />)}
                  {!agents.length && <Line start={<span className="mark agent"><Plus aria-hidden /></span>} title="Connecter un agent" text={`${called(ai)} n’a pas encore d’accès`} onClick={() => setConnect("way")} />}
                  {ways.includes("inside") && <Line start={<Avatar name="Agent d’Infrarium" busy={!stopped} />} title={stopped ? "En pause" : "Surveille la boutique"} text="Agent d’Infrarium · il y a 2 min" onClick={() => go("par")} />}
                </section>
              ) : <Button icon={Activity} onClick={() => setTray(true)}>En ce moment{ready.length + running.length ? <span className="count">{ready.length + running.length}</span> : null}</Button>}</div>

              <div className="tools" role="toolbar" aria-label="Affichage du monde"><div className="toolbar">
                <Segmented label="Vue" value={view} onChange={(v: "3d" | "2d" | "list") => setView(v)} options={[{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }, { value: "list", label: "Liste", icon: List }]} />
                {view !== "list" && <><hr />
                  <Menu label="Ce qui est montré" trigger={<Button variant="ghost" icon={Layers} aria-pressed={lens !== "simple"}>{LENS[lens][0]}</Button>} items={[{ group: "Montrer dans le monde" }, ...(Object.keys(LENS) as Lens[]).map((l) => ({ label: LENS[l][0], icon: LENS[l][1], on: l === lens, onSelect: () => setLens(l) }))]} />
                  <hr />
                  <IconButton icon={ArrowUp} label="Remonter d’un niveau" keys="Échap" disabled={!level} onClick={() => go(parentOf(level))} />
                  <IconButton icon={Minus} label="S’éloigner" keys="−" onClick={() => eye.current?.zoom(1 / 1.5)} /><IconButton icon={Plus} label="S’approcher" keys="+" onClick={() => eye.current?.zoom(1.5)} />
                  {view === "3d" && <><IconButton icon={RotateCcw} label="Tourner à gauche" keys="A" onClick={() => eye.current?.turn(-Math.PI / 4)} /><IconButton icon={RotateCw} label="Tourner à droite" keys="E" onClick={() => eye.current?.turn(Math.PI / 4)} /></>}
                  <IconButton icon={Maximize} label="Recadrer" keys="0" onClick={() => eye.current?.reset()} />
                  <Hints /></>}
              </div></div>
            </div>
            {panel && <div className="dock">{panel}</div>}
          </div>
        </> : page === "changes" ? <Changes list={changes} onOpen={look} stopped={stopped} />
          : page === "agents" ? <Agents ai={ai} agents={agents} onAi={() => setConnect("ai")} list={changes} running={running} stopped={stopped} onStop={() => setStopped(!stopped)} onSee={look} onConnect={() => setConnect("way")} />
          : <Settings mode={mode} onMode={setMode} />}
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <Connect step={connect} onStep={setConnect} ai={ai} ways={ways} onAi={(next) => { if (next.id !== ai.id) { setAi(next); setWays([]); } setConnect("way"); }}
        onReady={(way) => { setWays((l) => [...l, way]); toasts.add({ title: `${agentsOf(ai).find((a) => a.id === way)!.name} est connecté`, description: "Exemple. Au départ, il peut seulement lire ton monde." }); }} />
    </div>
  );
}

function Hints() {
  const [open, setOpen] = useState(false);
  return <><IconButton icon={CircleHelp} label="Comment se déplacer" onClick={() => setOpen(true)} />
    <Dialog open={open} onClose={() => setOpen(false)} title="Se déplacer dans le monde">
      <div style={{ marginTop: 14 }}><Facts rows={[["Entrer dans un lieu", "Clic dessus, ou zoom avant"], ["Remonter", <>Zoom arrière, ou <Kbd>Échap</Kbd></>], ["Se déplacer", "Glisser avec le bouton gauche"], ["Tourner", <>Glisser avec le bouton droit, ou <Kbd>A</Kbd> <Kbd>E</Kbd></>], ["Zoomer", <>Molette, ou <Kbd>+</Kbd> <Kbd>−</Kbd></>], ["Tout recadrer", <Kbd>0</Kbd>], ["Ajouter", <Kbd>N</Kbd>], ["Chercher partout", <><Kbd>{CTRL}</Kbd> <Kbd>K</Kbd></>]]} /></div>
    </Dialog></>;
}

function ThingPanel({ thing: t, theme, links, nameOf, where, onVisit, onClose, onAsk, changes, onChange }: { thing: Thing; theme: string; links: { from: string; to: string }[]; nameOf(id: string): string; where: string; onVisit(id: string): void; onClose(): void; onAsk(): void; changes: Change[]; onChange(c: Change): void }) {
  const ins = links.filter((l) => l.to === t.id).map((l) => l.from), outs = links.filter((l) => l.from === t.id).map((l) => l.to), hand = !t.code && t.id !== "net";
  const names = (ids: string[]) => ids.map((id, i) => <span key={id}>{i > 0 && ", "}<button type="button" className="link" style={{ textDecoration: "underline" }} onClick={() => onVisit(id)}>{nameOf(id)}</button></span>);
  return (
    <Panel title={t.name} sub={`${KINDS[t.kind].name}${t.env ? ` · ${t.env}` : ""}`} start={<Model kind={t.kind} theme={theme} size={48} />} onClose={onClose}
      footer={t.id === "net" ? undefined : hand ? <p className="muted small">Visible seulement. Pour le gérer ici, il faut d’abord le décrire en code.</p> : <Button variant="primary" full icon={Pencil} onClick={onAsk}>Demander un changement</Button>}>
      <p>{t.role}</p>
      {t.tone && <Banner tone="warn" icon={TriangleAlert}>{t.state}</Banner>}
      <Facts rows={[
        ...(t.state && !t.tone ? [["État", t.state] as [string, string]] : []),
        ...(ins.length ? [["Reçoit de", names(ins)] as [string, React.ReactNode]] : []), ...(outs.length ? [["Envoie à", names(outs)] as [string, React.ReactNode]] : []),
        ...(t.id === "net" ? [] : [["Accès", t.open ? <Badge tone="warn" icon={Globe}>Ouvert à Internet</Badge> : "Fermé à Internet"], ["Coût", t.cost === undefined ? "Prix inconnu" : `≈ ${euro(t.cost)} par mois`]] as [string, React.ReactNode][]),
      ]} />
      {!!changes.length && <div><h3 className="h-section">Changements</h3>{changes.map((c) => <Line key={c.id} start={<Avatar name={c.by} person={c.by === "Toi"} />} title={c.title} text={`${c.by} · ${c.when.toLowerCase()}`} onClick={() => onChange(c)} />)}</div>}
      {t.id !== "net" && <More title="Détails techniques"><Facts rows={[["Lieu", where], ["Garde des données", t.data ? "Oui" : "Non"], ["Source", t.code ? <span className="code">{t.code}</span> : "Ajouté à la main"]]} /></More>}
    </Panel>
  );
}

function ChangePanel({ change: c, stopped, onApprove, onRefuse, onClose, onAt }: { change: Change; stopped: boolean; onApprove(): void; onRefuse(): void; onClose(): void; onAt(id: string): void }) {
  return (
    <Panel title={c.title} sub={<span className="row" style={{ marginTop: 6 }}><Avatar name={c.by} person={c.by === "Toi"} />{c.by} · {c.when.toLowerCase()}</span>} onClose={onClose}
      footer={c.state === "ready" ? <><Button variant="primary" size="lg" full icon={Check} onClick={onApprove}>Approuver pour {c.env}</Button><Button variant="ghost" full onClick={onRefuse}>Refuser</Button></> : undefined}>
      {c.state === "running" && <Banner tone="agent" icon={Activity}>{stopped ? "En pause. Tous les agents sont arrêtés." : `En cours, étape ${c.at + 1} sur ${c.ops.length}.`}</Banner>}
      {c.state === "done" && <div><Badge tone="ok" icon={Check}>Terminé et vérifié</Badge></div>}
      <p>{c.why}</p>
      <div className="stack"><h3 className="h-section">{c.state === "ready" ? "Ce qui va se passer" : "Étapes"}</h3>
        <Steps steps={c.ops.map((o, i) => ({ id: String(i), title: o.title, text: o.text, state: c.state === "done" || (c.state === "running" && i < c.at) ? "done" : c.state === "running" && i === c.at ? "now" : "todo", onSelect: () => onAt(o.at) }))} /></div>
      <Figures rows={[["Coût estimé", c.cost], ["Accès", c.access], ["Données", c.data], ["Retour possible", c.undo]]} />
    </Panel>
  );
}

const SIZES = [{ value: "0", label: "Petit" }, { value: "1", label: "Moyen" }, { value: "2", label: "Grand" }];
function AddPanel({ kind, level, theme, things, onLevel, onKind, onDraft, onClose, onReady, onAsk, onOther }: { kind?: ShapeKind; level: string; theme: string; things: Thing[]; onLevel(id: string): void; onKind(k?: ShapeKind): void; onDraft(t?: Thing): void; onClose(): void; onReady(t: Thing, open: boolean): void; onAsk(): void; onOther(t: string): void }) {
  const [q, setQ] = useState(""), [name, setName] = useState(""), [size, setSize] = useState("1"), [open, setOpen] = useState(false), id = useRef(`t${Date.now()}`);
  const options = useMemo(() => { const out: { value: string; label: string; depth: number }[] = []; const walk = (p: string, d: number) => PLACES.filter((x) => x.parent === p).forEach((x) => { out.push({ value: x.id, label: x.name, depth: d }); walk(x.id, d + 1); }); walk("", 0); return out; }, []);
  const k = kind && KINDS[kind], cost = k?.cost?.[Number(size)] ?? 0, coded = things.some((t) => t.place === level && t.code) || ["ca", "cb"].includes(level);
  const taken = name.trim() && things.some((t) => t.name.toLowerCase() === name.trim().toLowerCase());
  const draft = useMemo<Thing | undefined>(() => (kind && level ? { id: id.current, name: name.trim() || `${KINDS[kind].name}`, kind, place: level, role: `${KINDS[kind].text}.`, state: "Fonctionne", cost, open, data: kind === "database" || kind === "storage", code: "nouveau, à écrire", env: level === "fra" ? "Test" : "Production" } : undefined), [kind, level, name, cost, open]);
  useEffect(() => { onDraft(draft); return () => onDraft(undefined); }, [draft]); // eslint-disable-line
  const where = <Field label="Où">{(p) => <Select id={p.id} label="Où" value={level || "?"} options={[...(level ? [] : [{ value: "?", label: "Choisis un lieu" }]), ...options]} onChange={(v) => v !== "?" && onLevel(v)} />}</Field>;
  if (!kind || !k) {
    const list = (["server", "app", "database", "storage", "balancer", "firewall"] as ShapeKind[]).filter((x) => `${KINDS[x].name} ${KINDS[x].text}`.toLowerCase().includes(q.trim().toLowerCase()));
    return (
      <Panel title="Ajouter" onClose={onClose}>
        <Search label="Que veux-tu ajouter ?" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {!q && <Line start={<span className="mark agent"><MessageCircle aria-hidden /></span>} title="Décrire ton besoin à un agent" text="Il propose, tu vois l’effet, tu décides" onClick={onAsk} />}
        <div><h3 className="h-section">Créer</h3><div className="pick">{list.map((x) => <Line key={x} start={<Model kind={x} theme={theme} />} title={KINDS[x].name} text={KINDS[x].text} onClick={() => onKind(x)} />)}</div>{!list.length && <p className="muted">Rien de ce nom. Décris-le plutôt à un agent.</p>}</div>
        {!q && <div><h3 className="h-section">Montrer ce qui existe déjà</h3>
          <Line start={<FileCode2 aria-hidden />} title="Importer du code" text="OpenTofu ou Terraform, en lecture seule" onClick={() => onOther("Importer du code")} />
          <Line start={<Terminal aria-hidden />} title="Un serveur par SSH" text="Depuis ta configuration" onClick={() => onOther("Un serveur par SSH")} />
          <Line start={<Pencil aria-hidden />} title="Déclarer à la main" text="Un lieu, une salle, un équipement" onClick={() => onOther("Déclarer à la main")} /></div>}
      </Panel>
    );
  }
  return (
    <Panel title={k.name} sub={k.text} start={<Model kind={kind} theme={theme} size={48} />} onClose={onClose} onBack={<button type="button" className="link small muted row" onClick={() => onKind()}><ArrowLeft aria-hidden size={14} />Ajouter</button>}
      footer={<><div className="row"><span className="grow muted">Coût estimé</span><b>+{euro(cost)} par mois</b></div><Button variant="primary" size="lg" full disabled={!level || !name.trim() || !!taken || !coded || (open && !!draft?.data)} onClick={() => draft && onReady({ ...draft, name: name.trim() }, open)}>Voir ce qui va changer</Button><p className="muted small" style={{ textAlign: "center" }}>Rien n’est créé avant ton accord.</p></>}>
      {where}
      {level && !coded && <Banner tone="warn" icon={TriangleAlert}>Ce lieu est visible seulement. Infrarium ne peut rien y créer.</Banner>}
      <Field label="Nom" error={taken ? "Ce nom est déjà pris." : undefined}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "database" ? "Base des réservations" : "Par exemple, Réservations"} />}</Field>
      {kind !== "balancer" && kind !== "firewall" && <div className="field"><span className="label">Taille</span><Segmented full label="Taille" value={size} options={SIZES} onChange={setSize} /></div>}
      <Switch label="Ouvert à Internet" hint={open ? "Tout le monde pourra l’atteindre." : "Seuls tes autres éléments peuvent l’atteindre."} checked={open} onChange={setOpen} />
      {open && draft?.data && <Banner tone="danger" icon={ShieldAlert}>Ta règle interdit d’ouvrir des données à Internet. Ce changement serait bloqué.</Banner>}
    </Panel>
  );
}

function AskPanel({ agents, onConnect, onClose, onLit, onVisit, nameOf }: { agents: Agent[]; onConnect(): void; onClose(): void; onLit(ids: string[]): void; onVisit(id: string): void; nameOf(id: string): string }) {
  const [text, setText] = useState(""), [asked, setAsked] = useState<string>(), [agent, setAgent] = useState<string>(agents.at(-1)?.id ?? ""), [busy, setBusy] = useState(false), ids = ["db", "nas", "st"];
  const ask = (q: string) => { setAsked(q); setBusy(true); setText(""); setTimeout(() => { setBusy(false); onLit(ids); }, 900); };
  if (!agents.length) return <Panel title="Demander" onClose={onClose}><Empty icon={Bot} title="Aucun agent connecté" text="Une fois connecté, il lira ton monde et répondra ici." action={<Button variant="primary" onClick={onConnect}>Connecter un agent</Button>} /></Panel>;
  return (
    <Panel title="Demander" sub={<Select quiet label="Agent" value={agent} onChange={setAgent} options={agents.map((a) => ({ value: a.id, label: a.name }))} />} onClose={onClose}
      footer={<form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) ask(text.trim()); }}><textarea className="input" aria-label="Ta demande" rows={3} placeholder="Une question, ou ce que tu voudrais changer" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (text.trim()) ask(text.trim()); } }} /><Button type="submit" variant="agent" full disabled={!text.trim() || busy}>Envoyer</Button></form>}>
      {!asked ? <div className="stack"><p className="muted">L’agent lit ton monde et répond en montrant les éléments. Il ne change rien sans ton accord.</p>{["Où sont mes données ?", "Qu’est-ce qui est ouvert à Internet ?", "Prépare la boutique pour samedi"].map((q) => <Button key={q} onClick={() => ask(q)} style={{ justifyContent: "flex-start" }}>{q}</Button>)}</div>
        : <><p className="said">{asked}</p>{busy ? <div className="stack" aria-label="L’agent lit ton monde"><span className="skeleton" /><span className="skeleton" style={{ width: "70%" }} /></div> : <div className="stack" aria-live="polite"><p>Tes données sont à trois endroits, en dehors du test. Aucun n’est ouvert à Internet.</p>{ids.map((id, i) => <Line key={id} start={<span className="ref">{i + 1}</span>} title={nameOf(id)} text={{ db: "Commandes et clients, Cloud A", nas: "Documents de l’équipe, Bureau de Paris", st: "Exports de l’outil, Cloud B" }[id]} onClick={() => onVisit(id)} />)}<p className="muted small">Réponse d’exemple, la même pour toutes les questions.</p></div>}</>}
    </Panel>
  );
}

function ThingTable({ things, where, selected, onSelect }: { things: Thing[]; where(t: Thing): string; selected?: string; onSelect(id: string): void }) {
  return <div className="listing"><table className="table"><thead><tr><th>Nom</th><th>Type</th><th>Où</th><th>État</th><th>Coût</th></tr></thead><tbody>{things.map((t) => { const I = KINDS[t.kind].icon; return <tr key={t.id} aria-selected={t.id === selected} onClick={() => onSelect(t.id)}><td><span className="row"><I size={16} aria-hidden color="var(--ink-2)" /><button type="button" className="link">{t.name}</button></span></td><td className="muted">{KINDS[t.kind].name}</td><td className="muted">{where(t)}</td><td>{t.tone ? <Badge tone="warn" icon={TriangleAlert}>{t.state}</Badge> : t.state}</td><td className="muted">{t.cost === undefined ? "Inconnu" : `≈ ${euro(t.cost)}`}</td></tr>; })}</tbody></table></div>;
}

function Changes({ list, onOpen, stopped }: { list: Change[]; onOpen(c: Change): void; stopped: boolean }) {
  const part = (title: string, l: Change[], empty?: string) => (l.length || empty ? <section className="stack tight"><h2 className="h-section">{title}</h2><div className="card rows">{l.map((c) => (
    <Line key={c.id} onClick={() => onOpen(c)} start={<Avatar name={c.by} person={c.by === "Toi"} busy={c.state === "running" ? !stopped : undefined} />} title={c.title} text={`${c.by} · ${c.when.toLowerCase()} · ${c.env}`}
      end={c.state === "ready" ? <Badge tone="warn" icon={TriangleAlert}>À décider</Badge> : c.state === "running" ? <Badge tone="agent" icon={Activity}>Étape {c.at + 1} sur {c.ops.length}</Badge> : c.state === "done" ? <Badge tone="ok" icon={Check}>Vérifié</Badge> : <Badge>Refusé</Badge>} />
  ))}{!l.length && <p className="muted" style={{ padding: 12 }}>{empty}</p>}</div></section> : null);
  return <main className="page"><div><h1 className="h-page">Changements</h1><p className="muted">Qui a changé quoi, et ce qui attend ta décision. Chaque changement s’ouvre dans le monde.</p></div>
    {part("À décider par toi", list.filter((c) => c.state === "ready"), "Rien n’attend ta décision.")}{part("En cours", list.filter((c) => c.state === "running"))}{part("Terminés", list.filter((c) => c.state === "done" || c.state === "refused"))}</main>;
}

function Agents({ ai, agents, onAi, list, running, stopped, onStop, onSee, onConnect }: { ai: Ai; agents: Agent[]; onAi(): void; list: Change[]; running: Change[]; stopped: boolean; onStop(): void; onSee(c: Change): void; onConnect(): void }) {
  const [level, setLevel] = useState<Record<string, string>>({ production: "auto", test: "auto" }), [env, setEnv] = useState("production"), rules: [string, boolean[]][] = [["Observer et simuler", [true, true, true]], ["Remplacer un serveur en panne", [false, true, true]], ["Ajouter un élément payant, dans le budget", [false, true, true]], ["Ouvrir un accès à Internet", [false, false, true]], ["Supprimer des données", [false, false, false]]], at = ["strict", "auto", "full"].indexOf(level[env]!);
  return <main className="page">
    <div className="row wrap"><div className="grow"><h1 className="h-page">Agents</h1><p className="muted">Qui travaille pour toi, sur quoi, et ce que chacun peut faire seul.</p></div>
      <Button variant={stopped ? "agent" : "secondary"} icon={stopped ? Activity : Square} onClick={onStop}>{stopped ? "Reprendre" : "Tout arrêter"}</Button><Button variant="primary" icon={Plus} onClick={onConnect}>Connecter un agent</Button></div>
    {stopped && <Banner tone="warn" icon={Square}><b>Agents arrêtés.</b> Ton infrastructure continue de fonctionner. Toi seul peux les faire reprendre.</Banner>}
    <section className="stack tight"><h2 className="h-section">Ton IA</h2><div className="card row"><Avatar large name={ai.name} /><span className="grow"><b style={{ fontWeight: 550 }}>{called(ai)}</b><br /><small className="muted">La même partout, dans ton programme et dans Infrarium</small></span><Button size="sm" onClick={onAi}>Changer</Button></div></section>
    <section className="stack tight"><h2 className="h-section">Ses agents</h2><div className="card rows">{!agents.length && <p className="muted" style={{ padding: 12 }}>{called(ai)} n’a pas encore d’accès à ton monde.</p>}{agents.map((a) => { const c = running.find((x) => x.by === a.name || (x.by === "Toi" && a.id === "inside")), doing = stopped ? "En pause" : c ? c.ops[c.at]!.title : a.id === "inside" ? "Surveille la boutique" : "Attend une demande"; return (
      <Line key={a.id} onClick={() => { const last = c ?? list.find((x) => x.by === a.name); if (last) onSee(last); }} start={<Avatar large name={a.name} busy={!stopped && (!!c || a.id === "inside")} />} title={a.name} text={`${a.how}${a.spent ? ` · ${a.spent}` : ""}`} end={<span style={{ textAlign: "right" }}><b style={{ fontWeight: 550 }}>{doing}</b><small>{a.may}</small></span>} />); })}</div></section>
    <section className="stack"><h2 className="h-section">Ce qu’ils peuvent faire seuls</h2><div className="card stack loose">
      <div className="row wrap"><Segmented label="Environnement" value={env} onChange={setEnv} options={[{ value: "production", label: "Production" }, { value: "test", label: "Test" }]} /><span className="grow" /><Segmented label="Autonomie" value={level[env]!} onChange={(v) => setLevel({ ...level, [env]: v })} options={[{ value: "strict", label: "Strict" }, { value: "auto", label: "Automatique" }, { value: "full", label: "Accès complet" }]} /></div>
      <Facts rows={rules.map(([t, may]) => [t, may[at] ? <Badge key={t} icon={Check}>Seul</Badge> : <Badge key={t} tone="warn" icon={MessageCircle}>Te demande</Badge>])} />
      <Banner icon={ShieldAlert}><b>Interdit partout :</b> ouvrir des données à Internet.</Banner></div></section>
  </main>;
}

const STRENGTH = [{ value: "even", label: "Équilibré, conseillé" }, { value: "fast", label: "Rapide et économique" }, { value: "best", label: "Le plus capable" }];
/** One AI for the whole app, then how to use it. The second question never offers another AI. */
function Connect({ step, onStep, ai, ways, onAi, onReady }: { step?: "way" | "ai"; onStep(s?: "way" | "ai"): void; ai: Ai; ways: Way[]; onAi(a: Ai): void; onReady(w: Way): void }) {
  const [way, setWay] = useState<Way>("program"), [pick, setPick] = useState(ai.id), [strength, setStrength] = useState("even"), [waiting, setWaiting] = useState(false);
  useEffect(() => { setPick(ai.id); setWaiting(false); if (step === "way") setWay(ways.includes("program") && !ways.includes("inside") ? "inside" : "program"); }, [step, ai]); // eslint-disable-line
  // In the app, this is the program's first call.
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => { setWaiting(false); onReady("program"); }, 2600); return () => clearTimeout(t); }, [waiting]); // eslint-disable-line
  const close = () => onStep(undefined), next = AIS.find((a) => a.id === pick)!, other = ai.id === "other", its = other ? "de ton IA" : ai.name, copy = ai.line ?? ADDRESS;
  if (step === "ai") return <Dialog open onClose={close} title="Quelle IA utilises-tu ?" text="Une seule pour toute l’application. Infrarium fonctionne de la même façon avec chacune."><div className="stack" style={{ gap: 18 }}>
    <Choices label="Ton IA" value={pick} onChange={setPick} options={AIS.map((a) => ({ value: a.id, label: a.name, hint: a.maker }))} />
    {pick !== ai.id && !!ways.length && <Banner tone="warn" icon={TriangleAlert}>Les agents {its} perdent leur accès. Ce qui est déjà fait garde le nom de son auteur.</Banner>}
    <Button variant="primary" size="lg" full onClick={() => onAi(next)}>{pick === ai.id ? "Garder" : "Utiliser"} {next.id === "other" ? "une autre IA" : next.name}</Button>
  </div></Dialog>;
  return <Dialog open={step === "way"} onClose={close} title="Connecter un agent" text="Au départ, il peut seulement lire ton monde."><div className="stack" style={{ gap: 18 }}>
    <div className="card row"><Avatar name={ai.name} /><span className="grow">{called(ai)}</span><Button size="sm" variant="ghost" onClick={() => onStep("ai")}>Changer d’IA</Button></div>
    <Segmented full label="Comment" value={way} onChange={(v: Way) => { setWay(v); setWaiting(false); }} options={[{ value: "program", label: "Depuis ton programme" }, { value: "inside", label: "Dans Infrarium" }]} />
    {ways.includes(way) ? <div className="row"><Badge tone="ok" icon={Check}>Connecté</Badge><span className="muted">{way === "program" ? `${ai.program ?? "Ton programme"} lit ton monde.` : "Il répond dans « Demander »."}</span></div>
      : way === "program" ? <div className="stack"><p>{ai.program ? <>Colle cette ligne dans ton terminal pour relier <b>{ai.program}</b>.</> : <>Ajoute cette adresse dans les réglages MCP de ton programme{other ? "" : `, réglé sur ${ai.name}`}.</>}</p>
        <pre className="code box">{copy}</pre>
        <Button variant="primary" full disabled={waiting} onClick={() => { navigator.clipboard?.writeText(copy).catch(() => {}); setWaiting(true); }}>{waiting ? "Copié, en attente de son premier appel" : "Copier"}</Button></div>
      : <div className="stack"><p>L’agent travaille ici, avec ta clé{other ? "" : ` ${ai.name}`}.</p>
        {other && <Field label="Adresse du service">{(p) => <Input {...p} placeholder="http://localhost:11434/v1" />}</Field>}
        <Field label={other ? "Clé, si le service en demande une" : `Clé ${ai.name}`} hint="Désactivé dans ce prototype : n’y colle pas de vraie clé.">{(p) => <Input {...p} disabled />}</Field>
        {!other && <Field label="Modèle" hint={`Uniquement des modèles ${ai.name}.`}>{(p) => <Select id={p.id} label="Modèle" value={strength} options={STRENGTH} onChange={setStrength} />}</Field>}
        <Button variant="primary" full onClick={() => onReady("inside")}>Ajouter cet agent</Button></div>}
  </div></Dialog>;
}

function Settings({ mode, onMode }: { mode: string; onMode(m: "auto" | "light" | "dark"): void }) {
  const [night, setNight] = useState(false), [ok, setOk] = useState(true);
  return <main className="page"><h1 className="h-page">Réglages</h1>
    <section className="stack"><h2 className="h-section">Apparence</h2><div className="card row"><span className="grow">Thème</span><Segmented label="Thème" value={mode as "auto"} onChange={onMode} options={[{ value: "auto", label: "Comme le système" }, { value: "light", label: "Clair" }, { value: "dark", label: "Sombre" }] as { value: "auto" | "light" | "dark"; label: string }[]} /></div></section>
    <section className="stack"><h2 className="h-section">Sources</h2><div className="card rows">{[["boutique", "Code OpenTofu · Cloud A"], ["outil", "Code OpenTofu · Cloud B"], ["site-vitrine", "Serveur par SSH · Hébergeur VPS"]].map(([a, b]) => <div key={a} className="line" style={{ cursor: "default" }}><FileCode2 aria-hidden /><span className="grow"><b>{a}</b><small>{b}</small></span><Menu trigger={<Button size="sm" variant="ghost">Gérer</Button>} items={[{ label: "Relire maintenant", icon: RotateCw, onSelect: () => toasts.add({ title: "Relu à l’instant" }) }, "line", { label: "Retirer d’Infrarium", icon: Trash2, danger: true, onSelect: () => toasts.add({ title: "Rien n’est retiré dans ce prototype" }) }]} /></div>)}</div></section>
    <section className="stack"><h2 className="h-section">Fonctionnement</h2><div className="card stack loose"><Switch label="Travailler quand mon ordinateur est éteint" hint="Infrarium s’installe sur un serveur qui t’appartient." checked={night} onChange={setNight} /><Checkbox label="Me prévenir quand une décision m’attend" checked={ok} onChange={setOk} /></div></section>
  </main>;
}
export { Empty };
