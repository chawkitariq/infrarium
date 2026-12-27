import { ArrowLeftRight, ArrowUp, Bot, Box as Cube, Boxes, Check, CircleHelp, Coins, FileCode2, Eye as EyeIcon, Layers, List, Maximize, MessageCircle, Minus, Pencil, Plus, RotateCcw, RotateCw, Search as SearchIcon, Settings2, ShieldAlert, Square, SquareStack, Terminal, Trash2, TriangleAlert, Activity, Globe, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar, Badge, Banner, Breadcrumb, Button, Checkbox, Choices, CommandPalette, Dialog, Empty, Facts, Field, Figures, IconButton, Input, Kbd, Line, Menu, More, NavItem, Panel, Progress, Segmented, Select, Steps, Switch, toasts, Tree, type Command, type Node } from "../src/ds";
import { Model } from "../src/ds/world/Model";
import type { ShapeKind } from "../src/ds/world/shapes";
import { canDraw, World, type Eye, type Pin } from "../src/ds/world/World";
import { ideas, understand, type Turn } from "./agent";
import { AddPanel, FitPanel, Ghost, type Drag } from "./drop";
import { canDrop, integrate, type Fit, type Found } from "./fit";
import { ADDRESS, agentsOf, AIS, changes as CHANGES, KINDS, links as LINKS, places as PLACES, things as THINGS, type Agent, type Ai, type Change, type Thing, type Way } from "./data";

type Page = "world" | "changes" | "agents" | "settings" | "welcome";
type Side = { is: "thing" } | { is: "change"; id: string } | { is: "add" } | { is: "fit" } | { is: "ask" } | undefined;
type Lens = "simple" | "access" | "cost" | "state";
const LENS = { simple: ["Vue simple", EyeIcon], access: ["Ouvert à Internet", Globe], cost: ["Coût", Coins], state: ["État", Activity] } as const;
const called = (a: Ai) => (a.id === "other" ? "Une autre IA" : a.name);
const euro = (n: number) => `${n.toLocaleString("fr-FR")} €`;
const MAC = navigator.platform.startsWith("Mac"), CTRL = MAC ? "⌘" : "Ctrl";

export function App() {
  const [page, setPage] = useState<Page>("world"), [level, setLevel] = useState(""), [selected, setSelected] = useState<string>(), [side, setSide] = useState<Side>();
  const [view, setView] = useState<"3d" | "2d" | "list">(() => (canDraw() ? "3d" : "list")), [lens, setLens] = useState<Lens>("simple"), [things, setThings] = useState<Thing[]>(THINGS), [links, setLinks] = useState(LINKS), [changes, setChanges] = useState<Change[]>(CHANGES);
  const [palette, setPalette] = useState(false), [connect, setConnect] = useState<Way | "ai">(), [ai, setAi] = useState(AIS[0]!), [ways, setWays] = useState<Way[]>(["inside"]), [stopped, setStopped] = useState(false), [tray, setTray] = useState(true), [fit, setFit] = useState<Fit>(), [drag, setDrag] = useState<Drag>(), [lit, setLit] = useState<string[]>([]), [before, setBefore] = useState(false);
  const [mode, setMode] = useState<"auto" | "light" | "dark">("auto"), [system, setSystem] = useState(() => document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [talk, setTalk] = useState<Turn[]>([]), [job, setJob] = useState<{ turn: number; at: number }>(), work = job && job.at >= 0 ? talk[job.turn] : undefined;
  const design = useMemo(() => fit && integrate(fit, things), [fit, things]);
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
  /** The proposal being looked at: opened by the person, or the last one of the conversation beside it. */
  const focus = open?.state === "ready" ? open : side?.is === "ask" && !job ? changes.find((c) => c.id === talk.at(-1)?.plan?.change.id && c.state === "ready") : undefined;
  const making = work && job!.at > 0 ? work.plan!.change : undefined;
  const running = changes.filter((c) => c.state === "running"), ready = changes.filter((c) => c.state === "ready");

  /** What was dropped, as it would be, with the links found so far. */
  const draft = useMemo<Thing | undefined>(() => fit && design && { id: fit.id, name: design.name, kind: fit.kind, place: design.place, role: `${KINDS[fit.kind].text}.`, state: "Fonctionne", cost: design.cost, open: design.open, data: design.data, env: design.env, code: "nouveau, à écrire" }, [fit, design]);
  const wired = useMemo(() => (fit && design ? [...design.wires.filter((w, i) => i < fit.at && !fit.off.includes(w.from + w.to)), ...fit.extra].map(({ from, to }) => ({ from, to })) : []), [fit, design]);
  /* The world as it is, plus what is looked at but does not exist yet. */
  const shown = useMemo<Thing[]>(() => {
    const removed = (before ? undefined : making ?? focus)?.removes, coming = [...changes.filter((c) => (!before && c === focus) || c.state === "running"), ...(making ? [making] : [])];
    const ghosts = [...coming.flatMap((c) => c.adds.filter((a) => !things.some((t) => t.id === a.id))), ...(draft ? [draft] : [])];
    return [...things.map((t) => ({ ...t, change: removed?.includes(t.id) || running.some((c) => c.removes.includes(t.id)) ? "remove" as const : undefined, tone: lens === "access" && view !== "list" ? (t.open ? "warn" as const : undefined) : lens !== "cost" || view === "list" ? t.tone : undefined })), ...ghosts.map((g) => ({ ...g, change: "add" as const }))];
  }, [things, changes, focus, making, draft, lens, before, view]); // eslint-disable-line
  const shownLinks = useMemo(() => [...links.map((l) => (lens === "access" && l.from === "net" ? { ...l, tone: "warn" as const } : l)), ...[...changes.filter((c) => (!before && c === focus) || c.state === "running"), ...(making ? [making] : [])].flatMap((c) => c.links.filter((l) => !links.some((x) => x.from === l.from && x.to === l.to)).map((l) => ({ ...l, tone: "agent" as const }))), ...wired.map((l) => ({ ...l, tone: "agent" as const }))], [links, changes, focus, making, wired, lens, before]);

  const go = useCallback((id: string) => { setPage("world"); setLevel(id); setSelected(undefined); setLit([]); setSide((s) => (s?.is === "thing" ? undefined : s)); }, []);
  const select = useCallback((id?: string) => { setSelected(id); setLit([]); setSide((s) => (s?.is === "ask" ? s : id ? { is: "thing" } : s?.is === "thing" ? undefined : s)); }, []);
  /** Goes where x is, and opens it. */
  const visit = useCallback((id: string) => { setPage("world"); if (view === "list") setView("3d"); setLevel(parentOf(id)); setSelected(id); setLit([]); setSide({ is: "thing" }); }, [parentOf, view]);
  const look = (c: Change) => { setPage("world"); setBefore(false); setSelected(undefined); setFit(undefined); setLit([]); if (view === "list") setView("3d"); setSide({ is: "change", id: c.id }); const at = c.adds[0]?.place ?? parentOf(c.ops[0]!.at); setLevel(at); };
  const close = () => { setSide(undefined); setSelected(undefined); setFit(undefined); setLit([]); };
  const ask = () => { setPage("world"); setFit(undefined); if (view === "list") setView("3d"); setSide({ is: "ask" }); };
  const send = (said: string, who: Agent) => {
    const before = talk.findLast((x) => x.plan && changes.some((c) => c.id === x.plan!.change.id && c.state === "ready"))?.plan, got = understand(said, who.name, level, things.find((t) => t.id === selected && t.id !== "net"), things, before);
    const plan = "change" in got ? got : undefined, turn: Turn = { said, by: who.name, plan, answer: "change" in got ? undefined : got };
    if (plan && before && plan.place === before.place && plan.change.adds[0]?.id === before.change.adds[0]?.id && before.change.adds.length) setChanges((l) => l.filter((c) => c.id !== before.change.id));
    setLit([]); setTalk((l) => [...l, turn]); setJob({ turn: talk.length, at: -1 });
  };
  const add = () => { setPage("world"); setSelected(undefined); setFit(undefined); if (view === "list") setView("3d"); setSide({ is: "add" }); };
  const helper = agents.find((a) => a.id === "inside");
  /** Puts something in a place. The agent starts at once. Without it, the person links. */
  const drop = (kind: ShapeKind, at: string, have?: Found) => {
    const place = at || (drag ? "" : have ? "bureau" : "par"), no = canDrop(place, have);
    if (no) { toasts.add({ title: no, description: place ? "Pour y créer, il faut d’abord décrire ce lieu en code. Tu peux y montrer ce qui existe déjà." : "Par exemple un réseau, une région ou un bureau." }); return; }
    const next: Fit = { id: `f${Date.now()}`, kind, have, place, name: "", size: 0, off: [], extra: [], at: helper ? -1 : -2 };
    setFit(next); setSelected(undefined); setLit([]); setLevel(integrate(next, things).place); setSide({ is: "fit" });
  };
  const latest = useRef(drop); latest.current = drop;
  const lift = (e: React.PointerEvent, kind: ShapeKind, have?: Found) => {
    if (e.button) return;
    const x0 = e.clientX, y0 = e.clientY; let moving = false;
    // What floats over the world is not the world.
    const over = (m: PointerEvent) => (document.elementFromPoint(m.clientX, m.clientY)?.closest(".world") ? eye.current?.at(m.clientX, m.clientY) ?? "" : undefined);
    const move = (m: PointerEvent) => { if (!moving && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; moving = true; setDrag({ kind, have, x: m.clientX, y: m.clientY, over: over(m) }); };
    const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", end); removeEventListener("keydown", key, true); setDrag(undefined); };
    const up = (m: PointerEvent) => { const at = moving ? over(m) : level; if (at !== undefined) latest.current(kind, at, have); end(); };
    const key = (k: KeyboardEvent) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); end(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", end); addEventListener("keydown", key, true);
  };

  const approve = (id: string) => { setChanges((l) => l.map((c) => (c.id === id ? { ...c, state: "running", at: 0 } : c))); toasts.add({ title: "C’est parti", description: "Tu peux continuer. Le travail reste visible dans « En ce moment »." }); };
  const refuse = (id: string) => { setChanges((l) => l.map((c) => (c.id === id ? { ...c, state: "refused" } : c))); close(); toasts.add({ title: "Refusé", description: "Rien n’a été créé." }); };

  // Work goes on step by step, as events from the engine would make it.
  useEffect(() => {
    if (!running.length || stopped) return;
    const timer = setTimeout(() => setChanges((l) => l.map((c) => (c.state !== "running" ? c : c.at + 1 >= c.ops.length ? { ...c, state: "done", at: c.ops.length, when: "À l’instant" } : { ...c, at: c.at + 1 }))), 3200);
    return () => clearTimeout(timer);
  }, [changes, stopped, running.length]);
  // The agent reads, writes, then proposes. The world shows each step, whichever way the agent is connected.
  useEffect(() => {
    if (!job || stopped) return;
    const { plan, answer } = talk[job.turn]!, timer = setTimeout(() => {
      if (answer) { setJob(undefined); setLit(answer.about?.map(([id]) => id) ?? []); if (answer.about) { setSelected(undefined); setLevel(""); } return; }
      if (job.at < 0) { setSelected(undefined); setLevel(plan!.place); }
      if (job.at + 1 < plan!.steps.length) return setJob({ ...job, at: job.at + 1 });
      setJob(undefined); setChanges((l) => [plan!.change, ...l]);
    }, job.at < 0 ? 700 : 1700);
    return () => clearTimeout(timer);
  }, [job, stopped]); // eslint-disable-line
  // One link at a time, so that the person sees what is being connected.
  useEffect(() => {
    if (!fit || !design || fit.at === -2 || fit.at >= design.wires.length || stopped) return;
    const timer = setTimeout(() => setFit((f) => f && { ...f, at: f.at + 1 }), fit.at === -1 ? 1300 : 750);
    return () => clearTimeout(timer);
  }, [fit, design, stopped]);
  useEffect(() => { document.documentElement.toggleAttribute("data-dragging", !!drag); }, [drag]);
  const finished = useRef(new Set(CHANGES.filter((c) => c.state === "done").map((c) => c.id)));
  useEffect(() => {
    for (const c of changes) {
      if (c.state === "running" && c.at > 0 || c.state === "done") if (c.adds.some((a) => !things.some((t) => t.id === a.id))) { setThings((l) => [...l, ...c.adds.filter((a) => !l.some((t) => t.id === a.id))]); setLinks((l) => [...l, ...c.links]); }
      if (c.state === "done" && !finished.current.has(c.id)) { finished.current.add(c.id); setThings((l) => l.filter((t) => !c.removes.includes(t.id)).map((t) => (t.id === c.sets?.id ? { ...t, ...c.sets } : t))); setLinks((l) => l.filter((x) => !c.removes.includes(x.from) && !c.removes.includes(x.to))); toasts.add({ title: `Terminé : ${c.title}`, description: "Vérifié à l’instant.", actionProps: { children: "Voir", onClick: () => (c.removes.length ? go(level) : visit(c.adds[0]?.id ?? c.ops[0]!.at)) } }); }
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
      else if (e.key === "n") { e.preventDefault(); ask(); }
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
    ...(work ? [{ at: work.plan!.steps[job!.at]!.at, key: "job", label: `${work.by} : ${work.plan!.steps[job!.at]!.title}`, onClick: ask, body: <><Avatar name={work.by} />{work.by} · {work.plan!.steps[job!.at]!.title.replace(/^./, (x) => x.toLowerCase())}</> }] : []),
    ...(fit && design && helper && fit.at >= -1 && fit.at < design.wires.length ? [{ at: fit.id, key: "fit", label: `${helper.name} branche ${design.name}`, body: <><Avatar name={helper.name} />{helper.name} · {fit.at < 0 ? "lit ce qui l’entoure" : "fait les branchements"}</> }] : []),
    ...(open?.state === "ready" && !before ? open.ops.filter((o, i) => open.ops.findIndex((x) => x.at === o.at) === i).map((o) => ({ at: o.at, key: `n${o.at}`, className: "num", label: o.title, body: open.ops.map((x, i) => (x.at === o.at ? i + 1 : 0)).filter(Boolean)[0] })) : []),
    ...(side?.is === "ask" ? lit.map((id, i) => ({ at: id, key: `a${id}`, className: "num", label: nameOf(id), body: i + 1, onClick: () => visit(id) })) : []),
  ];
  const commands: Command[] = [
    ...things.filter((t) => t.id !== "net").map((t) => ({ id: t.id, group: "Éléments", label: t.name, text: chain(t.place).map(nameOf).join(" › "), icon: KINDS[t.kind].icon, run: () => visit(t.id) })),
    ...PLACES.map((p) => ({ id: `p${p.id}`, group: "Lieux", label: p.name, text: p.what, icon: p.icon, run: () => go(p.id) })),
    { id: "new", group: "Actions", label: "Ajouter une ressource", text: "À glisser dans le monde", icon: Plus, run: () => add() },
    { id: "ask", group: "Actions", label: "Demander à l’agent", text: "Créer, changer, comprendre", icon: MessageCircle, run: ask },
    ...ready.map((c) => ({ id: `c${c.id}`, group: "Actions", label: `Décider : ${c.title}`, icon: ArrowLeftRight, run: () => look(c) })),
    { id: "agent", group: "Actions", label: "Connecter un agent", icon: Bot, run: () => setPage("settings") },
    { id: "theme", group: "Actions", label: theme === "dark" ? "Passer en clair" : "Passer en sombre", icon: Settings2, run: () => setMode(theme === "dark" ? "light" : "dark") },
  ];

  const other = (t: string) => toasts.add({ title: t, description: "Cette étape existe déjà dans l’application. Elle n’est pas refaite dans ce prototype." });
  const thing = selected ? shown.find((t) => t.id === selected) : undefined;
  const panel = side && page === "world" && (
    side.is === "thing" ? thing && <ThingPanel thing={thing} theme={theme} links={links} nameOf={nameOf} where={chain(thing.place).map(nameOf).join(" › ") || "Dehors"} onVisit={visit} onClose={close} onAsk={ask} changes={changes.filter((c) => c.ops.some((o) => o.at === thing.id))} onChange={look} />
    : side.is === "change" ? open && <ChangePanel onAsk={() => { setSelected(undefined); ask(); }} change={open} stopped={stopped} onApprove={() => approve(open.id)} onRefuse={() => refuse(open.id)} onClose={close} onAt={(id) => { setLevel(shown.find((t) => t.id === id)?.place ?? level); setLit([id]); }} />
    : side.is === "add" ? <AddPanel things={things} theme={theme} where={level && nameOf(level)} helper={helper} onLift={lift} onPut={(k, h) => drop(k, level, h)} onAsk={ask} onOther={other} onClose={close} />
    : side.is === "fit" ? fit && design && draft && <FitPanel fit={fit} design={design} theme={theme} helper={helper} stopped={stopped} things={things} nameOf={nameOf} onFit={(f) => { setFit(f); if (f.place !== fit.place) setLevel(integrate(f, things).place); }} onConnect={() => setConnect("inside")} onClose={close}
        onReady={() => {
          const id = `c${Date.now()}`, to = wired.filter((w) => !design.wires.find((x) => x.from === w.from && x.to === w.to)?.seen).map((w) => nameOf(w.from === fit.id ? w.to : w.from)), made = fit.have;
          setChanges((l) => [{ id, title: `${made ? "Relier" : "Ajouter"} ${design.name}`, by: "Toi", when: "À l’instant", why: `Placé par toi${helper && fit.at >= 0 ? `, branché par ${helper.name}` : ""}.`, env: design.env.toLowerCase(), state: "ready", at: 0,
            ops: [{ title: made ? `Ajouter ${design.name} au monde` : `Créer ${design.name}`, text: made ? "Il existe déjà, rien ne change dessus" : chain(design.place).map(nameOf).join(" › "), at: fit.id }, ...(to.length ? [{ title: `Le relier à ${to.join(", ")}`, text: "Un accès pour chacun, rien de plus", at: fit.id }] : []), { title: "Vérifier que tout répond", text: made ? "Sinon, les liens sont retirés" : "Sinon, tout est retiré", at: fit.id }],
            adds: [draft], links: wired, removes: [], cost: made ? "Inchangé" : `+${design.cost} € par mois`, access: design.open ? "1 ouverture à Internet" : to.length ? `${to.length} accès interne${to.length > 1 ? "s" : ""}` : "Aucun nouveau", data: "Aucune touchée", undo: "Oui, sans perte" }, ...l]);
          setFit(undefined); setSide({ is: "change", id });
        }} />
    : <AskPanel who={helper} talk={talk} job={job} stopped={stopped} state={(id) => changes.find((c) => c.id === id)} about={things.find((t) => t.id === selected && t.id !== "net")} level={level} onForget={() => setSelected(undefined)} onSend={send} onLook={look} onConnect={() => setConnect("inside")} onClose={close} nameOf={nameOf} onVisit={visit} />
  );

  if (page === "welcome") return <Welcome ai={ai} onAi={setAi} onDone={(on) => { setWays(on ? ["inside"] : []); setLevel(""); setPage("world"); if (on) ask(); }}
    view={<World places={PLACES} things={shown} links={shownLinks} level="" onLevel={() => {}} onSelect={() => {}} theme={theme} placeLabel={(id) => ({ icon: PLACES.find((x) => x.id === id)!.icon })} />} />;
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
        <p className="sample">Prototype, données d’exemple.<br /><button type="button" className="link" style={{ textDecoration: "underline" }} onClick={() => { close(); setWays([]); setPage("welcome"); }}>Voir le premier lancement</button></p>
      </aside>

      <div className="main">
        {page === "world" ? <>
          <header className="top">
            <Breadcrumb path={path} onGo={go} />
            <span className="sum muted ellipsis">{summary}</span>
            <span className="grow" />
            <Button variant="ghost" icon={Plus} aria-pressed={side?.is === "add"} onClick={() => (side?.is === "add" ? close() : add())}>Ajouter</Button>
            <Button variant="primary" icon={MessageCircle} aria-expanded={side?.is === "ask"} onClick={() => (side?.is === "ask" ? close() : ask())}>Demander à l’agent</Button>
          </header>
          <div className="stage">
            <div className="canvas">
              {view === "list" ? <ThingTable things={shown.filter((t) => t.id !== "net" && within(t.id, level))} where={(t) => chain(t.place).map(nameOf).join(" › ")} selected={selected} onSelect={select} />
                : <World places={PLACES} things={shown} links={shownLinks} level={level} onLevel={(id) => { setLevel(id); setSelected(undefined); setSide((s) => (s?.is === "thing" ? undefined : s)); }} selected={selected} onSelect={select} flat={view === "2d"} theme={theme} eye={eye} pins={pins} lit={drag?.over ? [drag.over] : lit}
                  inset={{ left: tray && view === "2d" ? 300 : 0, bottom: 44, top: open?.state === "ready" ? 40 : 0 }}
                  placeLabel={(id) => { const p = PLACES.find((x) => x.id === id)!, w = lens === "simple" || lens === "state" ? warn(id) : undefined; return { icon: p.icon, text: lens === "cost" ? (cost(id) ? euro(cost(id)) : "prix inconnu") : lens === "access" ? plural(things.filter((t) => t.open && within(t.id, id)).length, "ouvert") : String(count(id)), alert: w && `${w.name} : ${w.state}` }; }}
                  note={(id) => { const t = shown.find((x) => x.id === id)!; if (id === "net") return undefined; return t.change === "add" ? (t.id === fit?.id && fit.have ? "pas encore relié" : "pas encore créé") : lens === "cost" ? (t.cost === undefined ? "prix inconnu" : euro(t.cost)) : lens === "state" ? t.state : lens === "access" ? (t.open ? "ouvert" : "fermé") : undefined; }} />}

              {open?.state === "ready" && view !== "list" && <div className="over" data-tray={tray || undefined}><div className="sim"><Segmented label="Simulation" value={before ? "before" : "after"} onChange={(v: "before" | "after") => setBefore(v === "before")} options={[{ value: "before", label: "Avant" }, { value: "after", label: "Après" }]} /><span>{before ? "Ton infrastructure maintenant" : "Simulation, rien n’est créé"}</span></div></div>}
              {lens !== "simple" && view !== "list" && !open && <div className="over" data-tray={tray || undefined}><Banner icon={LENS[lens][1]} action={<Button size="sm" variant="ghost" onClick={() => setLens("simple")}>Quitter</Button>}>{{ access: <><b>Ouvert à Internet.</b> En orange, ce que tout le monde peut atteindre.</>, cost: <><b>Coût par mois.</b> Estimé. Un prix inconnu n’est jamais compté comme zéro.</>, state: <><b>État.</b> Ce qui a été lu, et quand.</> }[lens]}</Banner></div>}

              <div className="activity">{tray ? (
                <section className="tray" aria-label="En ce moment">
                  <header className="row"><h2 className="h-section grow">En ce moment</h2><IconButton size="sm" icon={Minus} label="Réduire" onClick={() => setTray(false)} /></header>
                  {ready.map((c) => <Line key={c.id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={c.title} text={c.by === "Toi" ? "Préparé par toi, à approuver" : `${c.by} attend ta décision`} onClick={() => look(c)} />)}
                  {running.map((c) => <Line key={c.id} start={<Avatar name={c.by} person={c.by === "Toi"} busy={!stopped} />} title={stopped ? "En pause" : c.ops[c.at]!.title} text={<>{c.by === "Toi" ? "Infrarium, pour toi" : c.by} · étape {c.at + 1} sur {c.ops.length}<Progress label={c.title} value={(c.at + 0.5) / c.ops.length} /></>} onClick={() => look(c)} />)}
                  {fit && design && helper && fit.at >= -1 && fit.at < design.wires.length && <Line start={<Avatar name={helper.name} busy={!stopped} />} title={`Branche ${design.name}`} text={`${helper.name} · dans ${nameOf(design.place)}`} onClick={() => setLevel(design.place)} />}
                  {work && <Line start={<Avatar name={work.by} busy={!stopped} />} title={stopped ? "En pause" : work.plan!.steps[job!.at]!.title} text={`${work.by} · prépare une proposition`} onClick={() => { setLevel(work.plan!.place); ask(); }} />}
                  {!helper && <Line start={<span className="mark agent"><Plus aria-hidden /></span>} title="Activer l’agent d’Infrarium" text="Il crée, branche et surveille avec toi" onClick={() => setConnect("inside")} />}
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
          : page === "agents" ? <Agents work={work && { by: work.by, title: work.plan!.steps[job!.at]!.title }} ai={ai} agents={agents} list={changes} running={running} stopped={stopped} onStop={() => setStopped(!stopped)} onSee={look} onConnect={setConnect} onAsk={() => { setSelected(undefined); ask(); }} onCase={setWays} />
          : <Settings mode={mode} onMode={setMode} ai={ai} ways={ways} onAi={() => setConnect("ai")} onConnect={setConnect} onRemove={(w) => { setWays((l) => l.filter((x) => x !== w)); toasts.add({ title: `${agentsOf(ai).find((a) => a.id === w)!.name} n’a plus d’accès`, description: "Ce qu’il a déjà fait reste dans Changements." }); }} />}
      </div>
      {drag && <Ghost drag={drag} theme={theme} name={drag.over ? nameOf(drag.over) : ""} near={drag.over && !canDrop(drag.over, drag.have) ? integrate({ id: "x", kind: drag.kind, have: drag.have, place: drag.over, name: "", size: 0, off: [], extra: [], at: 0 }, things).wires.map((w) => nameOf(w.from === "x" ? w.to : w.from)) : []} />}
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <Connect step={connect} onClose={() => setConnect(undefined)} ai={ai} connected={!!ways.length} onAi={(next) => { if (next.id !== ai.id) { setAi(next); setWays([]); } setConnect(undefined); }}
        onReady={(way) => { setWays((l) => (["inside", "program"] as const).filter((w) => w === way || l.includes(w))); setConnect(undefined); toasts.add({ title: `${agentsOf(ai).find((a) => a.id === way)!.name} est connecté`, description: "Exemple." }); }} />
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
      footer={t.id === "net" ? undefined : <>{hand && <p className="muted small">Visible seulement. L’agent peut écrire son code pour le gérer ici.</p>}<Button variant="primary" full icon={MessageCircle} onClick={onAsk}>Demander à l’agent</Button></>}>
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

function ChangePanel({ onAsk, change: c, stopped, onApprove, onRefuse, onClose, onAt }: { onAsk(): void; change: Change; stopped: boolean; onApprove(): void; onRefuse(): void; onClose(): void; onAt(id: string): void }) {
  return (
    <Panel title={c.title} sub={<span className="row" style={{ marginTop: 6 }}><Avatar name={c.by} person={c.by === "Toi"} />{c.by} · {c.when.toLowerCase()}</span>} onClose={onClose}
      footer={c.state === "ready" ? <><Button variant="primary" size="lg" full icon={Check} onClick={onApprove}>Approuver pour {c.env}</Button><div className="row"><Button variant="ghost" full onClick={onAsk}>Demander autre chose</Button><Button variant="ghost" full onClick={onRefuse}>Refuser</Button></div></> : undefined}>
      {c.state === "running" && <Banner tone="agent" icon={Activity}>{stopped ? "En pause. Tous les agents sont arrêtés." : `En cours, étape ${c.at + 1} sur ${c.ops.length}.`}</Banner>}
      {c.state === "done" && <div><Badge tone="ok" icon={Check}>Terminé et vérifié</Badge></div>}
      <p>{c.why}</p>
      <div className="stack"><h3 className="h-section">{c.state === "ready" ? "Ce qui va se passer" : "Étapes"}</h3>
        <Steps steps={c.ops.map((o, i) => ({ id: String(i), title: o.title, text: o.text, state: c.state === "done" || (c.state === "running" && i < c.at) ? "done" : c.state === "running" && i === c.at ? "now" : "todo", onSelect: () => onAt(o.at) }))} /></div>
      <Figures rows={[["Coût estimé", c.cost], ["Accès", c.access], ["Données", c.data], ["Retour possible", c.undo]]} />
    </Panel>
  );
}

/** The main way to create and change. It speaks about where the person is, or about the element they chose. */
function AskPanel({ who, talk, job, stopped, state, about, level, onForget, onSend, onLook, onConnect, onClose, onVisit, nameOf }: { who?: Agent; talk: Turn[]; job?: { turn: number; at: number }; stopped: boolean; state(id: string): Change | undefined; about?: Thing; level: string; onForget(): void; onSend(said: string, who: Agent): void; onLook(c: Change): void; onConnect(): void; onClose(): void; onVisit(id: string): void; nameOf(id: string): string }) {
  const [text, setText] = useState(""), end = useRef<HTMLDivElement>(null), busy = !!job, last = talk.at(-1)?.plan?.change;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [talk.length, job]);
  if (!who) return <Panel title="Demander à l’agent" onClose={onClose}><Empty icon={Bot} title="L’agent n’est pas activé" text="C’est lui qui crée et fait évoluer ton infrastructure, avec ton accord." action={<Button variant="primary" onClick={onConnect}>Activer l’agent</Button>} /></Panel>;
  const say = (t: string) => { if (!t.trim() || busy) return; onSend(t.trim(), who); setText(""); };
  return (
    <Panel title="Demander à l’agent" onClose={onClose}
      footer={<form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); say(text); }}>
        <div className="row small muted">{about ? <>À propos de <b className="ellipsis" style={{ color: "var(--ink)" }}>{about.name}</b><IconButton size="sm" icon={X} label="Ne plus parler de cet élément" onClick={onForget} /></> : <>Ici : <b style={{ color: "var(--ink)" }}>{level ? nameOf(level) : "toute ton infrastructure"}</b></>}</div>
        <textarea className="input" autoFocus aria-label="Ta demande" rows={3} placeholder={about ? "Que veux-tu changer ?" : "Que veux-tu créer, changer ou savoir ?"} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); say(text); } }} />
        <Button type="submit" variant="agent" full disabled={!text.trim() || busy}>Envoyer</Button></form>}>
      {!talk.length && <p className="muted">Décris ce que tu veux. L’agent le prépare dans ton monde, et rien n’est créé avant ton accord.</p>}
      {talk.map((turn, i) => { const c = turn.plan && state(turn.plan.change.id), now = job?.turn === i; return <div key={i} className="stack">
        <p className="said">{turn.said}</p>
        {now && turn.plan ? <Steps steps={turn.plan.steps.map((s, n) => ({ id: String(n), title: s.title, text: n === job.at ? (stopped ? "En pause" : turn.by) : undefined, state: n < job.at ? "done" : n === job.at ? "now" : "todo" }))} />
          : now ? <div className="stack" aria-label="L’agent lit ton monde"><span className="skeleton" /><span className="skeleton" style={{ width: "70%" }} /></div>
          : turn.answer ? <div className="stack" aria-live="polite"><p>{turn.answer.text}</p>{turn.answer.about?.map(([id, t], n) => <Line key={id} start={<span className="ref">{n + 1}</span>} title={nameOf(id)} text={t} onClick={() => onVisit(id)} />)}</div>
          : <div className="stack" aria-live="polite"><p>{turn.plan!.why}</p>{c ? <div className="card stack"><Line start={<Avatar name={turn.by} />} title={c.title} text={c.state === "ready" ? "Rien n’est encore fait" : { running: "En cours", done: "Terminé et vérifié", refused: "Refusé" }[c.state]} onClick={() => onLook(c)} /><Facts rows={[["Coût", c.cost], ["Accès", c.access], ["Données", c.data]]} />{c.state === "ready" && <Button variant="primary" full onClick={() => onLook(c)}>Voir et décider</Button>}</div> : <p className="muted small">Remplacé par la proposition suivante.</p>}</div>}
      </div>; })}
      {!busy && <div className="stack" style={{ gap: 6 }}>{(!about && last?.adds.length && state(last.id)?.state === "ready" ? ["Plus grand", "Plus petit"] : ideas(about, level)).map((q) => <Button key={q} size="sm" onClick={() => say(q)} style={{ justifyContent: "flex-start" }}>{q}</Button>)}</div>}
      <div ref={end} />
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

/** One piece of an agent's work, the same wherever it is listed. */
const Work = ({ c, onSee }: { c: Change; onSee(c: Change): void }) => <Line onClick={() => onSee(c)} title={c.title} text={`${c.when} · ${c.env}`}
  end={c.state === "ready" ? <Badge tone="warn" icon={TriangleAlert}>À décider</Badge> : c.state === "running" ? <Badge tone="agent" icon={Activity}>Étape {c.at + 1} sur {c.ops.length}</Badge> : c.state === "done" ? <Badge tone="ok" icon={Check}>Vérifié</Badge> : <Badge>Refusé</Badge>} />;

/** Infrarium's own agent is the centre. A program connected by MCP is an extra, below and apart, there only when connected. How either is connected is in Settings. */
function Agents({ work, ai, agents, list, running, stopped, onStop, onSee, onConnect, onAsk, onCase }: { work?: { by: string; title: string }; ai: Ai; agents: Agent[]; list: Change[]; running: Change[]; stopped: boolean; onStop(): void; onSee(c: Change): void; onConnect(w: Way): void; onAsk(): void; onCase(w: Way[]): void }) {
  const [level, setLevel] = useState<Record<string, string>>({ production: "auto", test: "auto" }), [env, setEnv] = useState("production"), rules: [string, boolean[]][] = [["Observer et simuler", [true, true, true]], ["Remplacer un serveur en panne", [false, true, true]], ["Ajouter un élément payant, dans le budget", [false, true, true]], ["Ouvrir un accès à Internet", [false, false, true]], ["Supprimer des données", [false, false, false]]], at = ["strict", "auto", "full"].indexOf(level[env]!);
  const part = (a: Agent) => {
    const inside = a.id === "inside", c = running.find((x) => x.by === a.name || (x.by === "Toi" && inside)), doing = stopped ? "En pause" : work?.by === a.name ? work.title : c ? c.ops[c.at]!.title : inside ? "Surveille la boutique" : "Attend une demande", his = list.filter((x) => x.by === a.name || (inside && x.by === "Toi" && x.state !== "ready"));
    return <section key={a.id} className="stack tight">{!inside && <h2 className="h-section">Aussi relié, par MCP</h2>}<div className="card rows">
      <div className="who"><Avatar large name={a.name} busy={!stopped && (!!c || work?.by === a.name || inside)} /><span className="grow"><b>{a.name}</b><small>{inside ? `${called(ai)} · ${a.spent}` : `Tu lui parles dans ${ai.program ?? "ton programme"}, son travail apparaît ici`}</small></span>
        <Badge tone={doing === "En pause" || doing === "Attend une demande" ? undefined : "agent"}>{doing}</Badge>{inside && <Button variant="agent" icon={MessageCircle} onClick={onAsk}>Lui parler</Button>}</div>
      {his.map((x) => <Work key={x.id} c={x} onSee={onSee} />)}{!his.length && <p className="muted" style={{ padding: 12 }}>Aucun travail pour l’instant.</p>}</div></section>;
  };
  return <main className="page">
    <div className="row wrap"><div className="grow"><h1 className="h-page">Agents</h1><p className="muted">Qui travaille sur ton infrastructure, et ce qui attend ta décision.</p></div>
      {!!agents.length && <Button variant={stopped ? "agent" : "secondary"} icon={stopped ? Activity : Square} onClick={onStop}>{stopped ? "Reprendre" : "Tout arrêter"}</Button>}</div>
    {stopped && <Banner tone="warn" icon={Square}><b>Agents arrêtés.</b> Ton infrastructure continue de fonctionner. Toi seul peux les faire reprendre.</Banner>}
    {!agents.some((a) => a.id === "inside") && <div className="card"><Empty icon={Bot} title="L’agent d’Infrarium n’est pas activé" text="C’est lui qui crée, branche et surveille ton infrastructure, avec ton accord. Il lui faut une clé de ton IA." action={<Button variant="primary" onClick={() => onConnect("inside")}>Activer l’agent</Button>} /></div>}
    {agents.map(part)}
    {!!agents.length && <>
    <section className="stack"><h2 className="h-section">{agents.length > 1 ? "Ce qu’ils peuvent faire seuls" : "Ce qu’il peut faire seul"}</h2><div className="card stack loose">
      <div className="row wrap"><Segmented label="Environnement" value={env} onChange={setEnv} options={[{ value: "production", label: "Production" }, { value: "test", label: "Test" }]} /><span className="grow" /><Segmented label="Autonomie" value={level[env]!} onChange={(v) => setLevel({ ...level, [env]: v })} options={[{ value: "strict", label: "Strict" }, { value: "auto", label: "Automatique" }, { value: "full", label: "Accès complet" }]} /></div>
      <Facts rows={rules.map(([t, may]) => [t, may[at] ? <Badge key={t} icon={Check}>Seul</Badge> : <Badge key={t} tone="warn" icon={MessageCircle}>Te demande</Badge>])} />
      <Banner icon={ShieldAlert}><b>Interdit partout :</b> ouvrir des données à Internet.</Banner></div></section>
    </>}
    <div className="row wrap"><span className="muted small grow">Prototype : voir cette page avec</span><Segmented label="Cas" value={agents.map((a) => a.id).join() || "none"} onChange={(v) => onCase(v === "none" ? [] : v.split(",") as Way[])} options={[{ value: "inside", label: "L’agent d’Infrarium" }, { value: "inside,program", label: "Avec MCP en plus" }, { value: "program", label: "MCP seul" }, { value: "none", label: "Aucun" }]} /></div>
  </main>;
}

const STRENGTH = [{ value: "even", label: "Équilibré, conseillé" }, { value: "fast", label: "Rapide et économique" }, { value: "best", label: "Le plus capable" }];
/** One AI for the whole app, then how to use it. The second question never offers another AI. */
function Connect({ step, onClose, ai, connected, onAi, onReady }: { step?: Way | "ai"; onClose(): void; ai: Ai; connected: boolean; onAi(a: Ai): void; onReady(w: Way): void }) {
  const [pick, setPick] = useState(ai.id), [strength, setStrength] = useState("even"), [waiting, setWaiting] = useState(false);
  useEffect(() => { setPick(ai.id); setWaiting(false); }, [step, ai]);
  // In the app, this is the program's first call.
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => { setWaiting(false); onReady("program"); }, 2600); return () => clearTimeout(t); }, [waiting]); // eslint-disable-line
  const next = AIS.find((a) => a.id === pick)!, other = ai.id === "other", its = other ? "de ton IA" : ai.name, copy = ai.line ?? ADDRESS;
  if (step === "ai") return <Dialog open onClose={onClose} title="Quelle IA utilises-tu ?" text="Une seule pour toute l’application. Infrarium fonctionne de la même façon avec chacune."><div className="stack" style={{ gap: 18 }}>
    <Choices label="Ton IA" value={pick} onChange={setPick} options={AIS.map((a) => ({ value: a.id, label: a.name, hint: a.maker }))} />
    {pick !== ai.id && connected && <Banner tone="warn" icon={TriangleAlert}>Les agents {its} perdent leur accès. Ce qui est déjà fait garde le nom de son auteur.</Banner>}
    <Button variant="primary" size="lg" full onClick={() => onAi(next)}>{pick === ai.id ? "Garder" : "Utiliser"} {next.id === "other" ? "une autre IA" : next.name}</Button>
  </div></Dialog>;
  return <Dialog open={!!step} onClose={onClose} title={step === "inside" ? "Activer l’agent d’Infrarium" : `Relier ${ai.program ?? "ton programme"}`} text={`${called(ai)}. Il propose, tu décides.`}><div className="stack" style={{ gap: 18 }}>
    {step === "program" ? <div className="stack"><p>{ai.program ? <>Colle cette ligne dans ton terminal pour relier <b>{ai.program}</b>.</> : <>Ajoute cette adresse dans les réglages MCP de ton programme{other ? "" : `, réglé sur ${ai.name}`}.</>}</p>
        <pre className="code box">{copy}</pre>
        <Button variant="primary" full disabled={waiting} onClick={() => { navigator.clipboard?.writeText(copy).catch(() => {}); setWaiting(true); }}>{waiting ? "Copié, en attente de son premier appel" : "Copier"}</Button></div>
      : <div className="stack"><p>Il crée, branche et surveille ton infrastructure avec toi.</p>
        {other && <Field label="Adresse du service">{(p) => <Input {...p} placeholder="http://localhost:11434/v1" />}</Field>}
        <Field label={other ? "Clé, si le service en demande une" : `Clé ${ai.name}`} hint="Désactivé dans ce prototype : n’y colle pas de vraie clé.">{(p) => <Input {...p} disabled />}</Field>
        {!other && <Field label="Modèle" hint={`Uniquement des modèles ${ai.name}.`}>{(p) => <Select id={p.id} label="Modèle" value={strength} options={STRENGTH} onChange={setStrength} />}</Field>}
        <Button variant="primary" full onClick={() => onReady("inside")}>Activer l’agent</Button></div>}
  </div></Dialog>;
}

/** First launch: one AI, one key, and the agent is there. Nothing about MCP: it can wait. */
function Welcome({ ai, onAi, onDone, view }: { ai: Ai; onAi(a: Ai): void; onDone(on: boolean): void; view: ReactNode }) {
  const [picked, setPicked] = useState(false), other = ai.id === "other";
  return <div className="welcome"><main>
    <div className="brand"><Boxes aria-hidden />Infrarium</div>
    <div><h1 className="h-page">Ton infrastructure, avec un agent qui y travaille</h1><p className="muted">Il crée, branche et surveille. Tu vois tout dans le monde, et tu décides.</p></div>
    <div className="stack" style={{ gap: 8 }}><h2 className="h-section">Quelle IA utilises-tu ?</h2><div className="ais" role="radiogroup" aria-label="Ton IA">{AIS.map((a) => <button key={a.id} type="button" role="radio" aria-checked={picked && a.id === ai.id} className="choice" onClick={() => { onAi(a); setPicked(true); }}>{a.name}</button>)}</div></div>
    {picked && <div className="stack">{other && <Field label="Adresse du service">{(p) => <Input {...p} placeholder="http://localhost:11434/v1" />}</Field>}<Field label={other ? "Clé, si le service en demande une" : `Clé ${ai.name}`} hint="Désactivé dans ce prototype : n’y colle pas de vraie clé.">{(p) => <Input {...p} disabled />}</Field></div>}
    <Button variant="primary" size="lg" full disabled={!picked} onClick={() => onDone(true)}>Commencer avec l’agent</Button>
    <Button variant="ghost" full onClick={() => onDone(false)}>Regarder d’abord, sans agent</Button>
  </main><div className="glimpse" aria-hidden inert>{view}</div></div>;
}

function Settings({ mode, onMode, ai, ways, onAi, onConnect, onRemove }: { ai: Ai; ways: Way[]; onAi(): void; onConnect(w: Way): void; onRemove(w: Way): void; mode: string; onMode(m: "auto" | "light" | "dark"): void }) {
  const [night, setNight] = useState(false), [ok, setOk] = useState(true);
  const way = (w: Way, name: string, text: string, I: typeof Bot, verb: string) => <div className="who"><span className="mark agent"><I aria-hidden /></span><span className="grow"><b>{name}</b><small>{text}</small></span>
    {ways.includes(w) ? <><Badge tone="ok" icon={Check}>{w === "inside" ? "Activé" : "Relié"}</Badge><Menu trigger={<Button size="sm" variant="ghost">Gérer</Button>} items={[{ label: w === "inside" ? "Changer la clé ou le modèle" : "Revoir la ligne de connexion", icon: Pencil, onSelect: () => onConnect(w) }, "line", { label: w === "inside" ? "Retirer la clé" : "Retirer son accès", icon: Trash2, danger: true, onSelect: () => onRemove(w) }]} /></> : <Button size="sm" variant={w === "inside" ? "primary" : "secondary"} onClick={() => onConnect(w)}>{verb}</Button>}</div>;
  return <main className="page"><h1 className="h-page">Réglages</h1>
    <section className="stack"><h2 className="h-section">Intelligence artificielle</h2><div className="card rows">
      <div className="who"><Avatar large name={ai.name} /><span className="grow"><b>{called(ai)}</b><small>La même dans toute l’application</small></span><Button size="sm" variant="ghost" onClick={onAi}>Changer</Button></div>
      {way("inside", "Agent d’Infrarium", "Avec ta clé. Il fait tout le travail de l’application.", Bot, "Activer")}
    </div></section>
    <section className="stack"><div><h2 className="h-section">Relier aussi ton programme <span className="muted" style={{ fontWeight: 450 }}>(facultatif)</span></h2><p className="muted">Pour faire les mêmes demandes depuis {ai.program ?? "un programme compatible MCP"}. Mêmes règles, même accord.</p></div><div className="card rows">
      {way("program", ai.program ?? "Ton programme", "Par MCP. Tu lui parles dans sa fenêtre.", Terminal, "Relier")}
    </div></section>
    <section className="stack"><h2 className="h-section">Apparence</h2><div className="card row"><span className="grow">Thème</span><Segmented label="Thème" value={mode as "auto"} onChange={onMode} options={[{ value: "auto", label: "Comme le système" }, { value: "light", label: "Clair" }, { value: "dark", label: "Sombre" }] as { value: "auto" | "light" | "dark"; label: string }[]} /></div></section>
    <section className="stack"><h2 className="h-section">Sources</h2><div className="card rows">{[["boutique", "Code OpenTofu · Cloud A"], ["outil", "Code OpenTofu · Cloud B"], ["site-vitrine", "Serveur par SSH · Hébergeur VPS"]].map(([a, b]) => <div key={a} className="line" style={{ cursor: "default" }}><FileCode2 aria-hidden /><span className="grow"><b>{a}</b><small>{b}</small></span><Menu trigger={<Button size="sm" variant="ghost">Gérer</Button>} items={[{ label: "Relire maintenant", icon: RotateCw, onSelect: () => toasts.add({ title: "Relu à l’instant" }) }, "line", { label: "Retirer d’Infrarium", icon: Trash2, danger: true, onSelect: () => toasts.add({ title: "Rien n’est retiré dans ce prototype" }) }]} /></div>)}</div></section>
    <section className="stack"><h2 className="h-section">Fonctionnement</h2><div className="card stack loose"><Switch label="Travailler quand mon ordinateur est éteint" hint="Infrarium s’installe sur un serveur qui t’appartient." checked={night} onChange={setNight} /><Checkbox label="Me prévenir quand une décision m’attend" checked={ok} onChange={setOk} /></div></section>
  </main>;
}
export { Empty };
