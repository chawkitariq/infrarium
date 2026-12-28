import { ArrowLeftRight, ArrowUp, Bot, Box as Cube, Boxes, Check, CircleHelp, Coins, FileCode2, Eye as EyeIcon, Layers, List, Maximize, MessageCircle, Minus, Plus, RotateCcw, RotateCw, Search as SearchIcon, MoreHorizontal, Play, Settings2, ShieldAlert, Square, SquareStack, Trash2, TriangleAlert, Activity, Globe, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar, Badge, Banner, Breadcrumb, Button, Checkbox, CommandPalette, Dialog, Empty, Facts, Field, Figures, IconButton, Input, Kbd, Line, Menu, More, NavItem, Panel, Progress, Segmented, Select, Steps, Switch, toasts, Tree, type Command, type Node } from "../src/ds";
import { Model } from "../src/ds/world/Model";
import type { ShapeKind } from "../src/ds/world/shapes";
import { canDraw, World, type Eye, type Pin } from "../src/ds/world/World";
import { ideas, understand, type Plan, type Turn } from "./agent";
import { ConvertPanel, Found as Reach } from "./steps";
import { commandsOf, cutsOf, EVERYWHERE, FOUND_HERE, formats, hitsOf, rootOf, sureOf, sureText, ways as WAYS, wayOf } from "./journey";
import { AddPanel, FitPanel, Ghost, type Drag } from "./drop";
import { canDrop, integrate, type Fit, type Found } from "./fit";
import { ADDRESS, agentsOf, AIS, changes as SAMPLES, KINDS, links as LINKS, places as PLACES, things as THINGS, type Agent, type Ai, type Change, type Thing, type Way } from "./data";

type Page = "world" | "changes" | "agents" | "settings" | "welcome";
type Side = { is: "thing" } | { is: "change"; id: string } | { is: "add" } | { is: "fit" } | { is: "ask" } | { is: "convert"; at: string } | undefined;
type Lens = "simple" | "made" | "access" | "cost" | "state";
const LENS = { simple: ["Vue simple", EyeIcon], made: ["En code ou à la volée", FileCode2], access: ["Ouvert à Internet", Globe], cost: ["Coût", Coins], state: ["État", Activity] } as const;
const called = (a: Ai) => (a.id === "other" ? "Une autre IA" : a.name);
const euro = (n: number) => `${n.toLocaleString("fr-FR")} €`;
const MAC = navigator.platform.startsWith("Mac"), CTRL = MAC ? "⌘" : "Ctrl";

const CHOSEN: Record<string, string> = { ca: "OpenTofu", fra: "direct" };
/** A change that stops halfway, shown from the list of steps. The others are what was done before. */
const SAMEDI = SAMPLES[0]!, CHANGES = SAMPLES.slice(1);
const FULL = (t: Thing): Thing => ({ ...t, state: "Disque plein à 92 %", tone: "warn" });
const SCENES = ["1. Choisir son IA", "2. Retrouver l’existant", "3. Demander à l’agent", "4. Voir un effet estimé", "5. Voir un effet calculé", "6. Voir un effet inconnu", "7. Un échec en cours de route", "8. Convertir en code"];
/** How old what one sees is. */
function Fresh() { const [n, setN] = useState(3); useEffect(() => { const t = setInterval(() => setN((x) => (x + 1) % 30), 1000); return () => clearInterval(t); }, []); return <>{n < 2 ? "Relit tout…" : `Tout lu il y a ${n} s`}</>; }
const StateOf = ({ c }: { c: Change }) => ({ ready: <Badge tone="warn" icon={TriangleAlert}>À décider</Badge>, running: <Badge tone="agent" icon={Activity}>Étape {c.at + 1} sur {c.ops.length}</Badge>, failed: <Badge tone="danger" icon={TriangleAlert}>Arrêté</Badge>, done: <Badge tone="ok" icon={Check}>Vérifié</Badge>, refused: <Badge>Refusé</Badge>, undone: <Badge>Remis comme avant</Badge> })[c.state];

export function App() {
  const [seen, setSeen] = useState(EVERYWHERE), [sync, setSync] = useState<{ list: string[]; at: number }>(), [chosen, setChosen] = useState<Record<string, string>>(CHOSEN), [first, setFirst] = useState<"ai" | "found">("ai");
  const [page, setPage] = useState<Page>("welcome"), [level, setLevel] = useState(""), [selected, setSelected] = useState<string>(), [side, setSide] = useState<Side>();
  const [view, setView] = useState<"3d" | "2d" | "list">(() => (canDraw() ? "3d" : "list")), [lens, setLens] = useState<Lens>("simple"), [all, setThings] = useState<Thing[]>(THINGS), [links, setLinks] = useState(LINKS), [changes, setChanges] = useState<Change[]>(CHANGES);
  const [palette, setPalette] = useState(false), [connect, setConnect] = useState<Way>(), [ai, setAi] = useState(AIS[0]!), [model, setModel] = useState(AIS[0]!.models[0]!), [ways, setWays] = useState<Way[]>(["inside"]), [stopped, setStopped] = useState(false), [tray, setTray] = useState(true), [fit, setFit] = useState<Fit>(), [drag, setDrag] = useState<Drag>(), [lit, setLit] = useState<string[]>([]), [before, setBefore] = useState(false);
  const [mode, setMode] = useState<"auto" | "light" | "dark">("auto"), [system, setSystem] = useState(() => document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [talk, setTalk] = useState<Turn[]>([]), [job, setJob] = useState<{ turn: number; at: number }>(), work = job && job.at >= 0 ? talk[job.turn] : undefined;
  /** Only what was connected, or made here, is in the world. */
  const here = useMemo(() => seen.flatMap((r) => PLACES.filter((p) => rootOf(p.id) === r)), [seen]), things = useMemo(() => all.filter((t) => t.id === "net" || seen.includes(rootOf(t.place))), [all, seen]);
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
  const running = changes.filter((c) => c.state === "running"), ready = changes.filter((c) => c.state === "ready"), failed = changes.filter((c) => c.state === "failed");

  /** What was dropped, as it would be, with the links found so far. */
  const draft = useMemo<Thing | undefined>(() => fit && design && { id: fit.id, name: design.name, kind: fit.kind, place: design.place, role: `${KINDS[fit.kind].text}.`, state: "Fonctionne", cost: design.cost, open: design.open, data: design.data, env: design.env, made: wayOf(chosen, design.place), code: "nouveau, à écrire" }, [fit, design, chosen]);
  const wired = useMemo(() => (fit && design ? [...design.wires.filter((w, i) => i < fit.at && !fit.off.includes(w.from + w.to)), ...fit.extra].map(({ from, to }) => ({ from, to })) : []), [fit, design]);
  /* The world as it is, plus what is looked at but does not exist yet. */
  const shown = useMemo<Thing[]>(() => {
    const coming = [...changes.filter((c) => (!before && c === focus) || c.state === "running" || c.state === "failed"), ...(making ? [making] : [])];
    const ghosts = [...coming.flatMap((c) => c.adds.filter((a) => !things.some((t) => t.id === a.id)).map((a) => ({ ...a, sure: sureOf(c) }))), ...(draft ? [{ ...draft, sure: draft.made === "direct" ? "estimated" as const : "calculated" as const }] : [])];
    return [...things.map((t): Thing => {
      const own = coming.find((c) => c.sets?.id === t.id || c.removes.includes(t.id)), hit = coming.some((c) => hitsOf(c).some((h) => h.id === t.id)), stopped = failed.some((c) => c.ops[c.at]!.at === t.id);
      return { ...t, change: own ? (own.removes.includes(t.id) ? "remove" : "edit") : hit ? "edit" : undefined, sure: own ? sureOf(own) : hit ? "estimated" : undefined, tone: stopped ? "danger" : hit ? "warn" : lens === "access" && view !== "list" ? (t.open ? "warn" : undefined) : lens !== "cost" || view === "list" ? t.tone : undefined };
    }), ...ghosts.map((g) => ({ ...g, change: "add" as const }))];
  }, [things, changes, focus, making, draft, lens, before, view]); // eslint-disable-line
  const shownLinks = useMemo(() => {
    const coming = [...changes.filter((c) => (!before && c === focus) || c.state === "running" || c.state === "failed"), ...(making ? [making] : [])], cuts = coming.flatMap(cutsOf), there = new Set(shown.map((t) => t.id));
    return [
      ...links.map((l) => (cuts.some((c) => c.from === l.from && c.to === l.to) ? { ...l, tone: "cut" as const } : lens === "access" && l.from === "net" ? { ...l, tone: "warn" as const } : l)),
      ...coming.flatMap((c) => c.links.filter((l) => !links.some((x) => x.from === l.from && x.to === l.to)).map((l) => ({ ...l, tone: c.state === "failed" && c.stop!.link.from === l.from && c.stop!.link.to === l.to ? "cut" as const : sureOf(c) === "calculated" ? "plan" as const : "agent" as const }))),
      ...wired.map((l) => ({ ...l, tone: draft?.made === "direct" ? "agent" as const : "plan" as const })),
    ].filter((l) => there.has(l.from) && there.has(l.to));
  }, [links, changes, focus, making, wired, draft, lens, before, shown]);

  const go = useCallback((id: string) => { setPage("world"); setLevel(id); setSelected(undefined); setLit([]); setSide((s) => (s?.is === "thing" ? undefined : s)); }, []);
  const select = useCallback((id?: string) => { setSelected(id); setLit([]); setSide((s) => (s?.is === "ask" ? s : id ? { is: "thing" } : s?.is === "thing" ? undefined : s)); }, []);
  /** Goes where x is, and opens it. */
  const visit = useCallback((id: string) => { setPage("world"); if (view === "list") setView("3d"); setLevel(parentOf(id)); setSelected(id); setLit([]); setSide({ is: "thing" }); }, [parentOf, view]);
  const look = (c: Change) => { setPage("world"); setBefore(false); setSelected(undefined); setFit(undefined); setLit([]); if (view === "list") setView("3d"); setSide({ is: "change", id: c.id }); setLevel(c.adds.length > 1 ? "par" : c.adds[0]?.place ?? parentOf(c.ops[0]!.at)); };
  const close = () => { setSide(undefined); setSelected(undefined); setFit(undefined); setLit([]); };
  const ask = () => { setPage("world"); setFit(undefined); if (view === "list") setView("3d"); setSide({ is: "ask" }); };
  /** What can still become code, in a place or alone. The inside of a rented server cannot yet. */
  const convertible = (at: string) => things.filter((t) => t.made === "direct" && (t.id === at || within(t.id, at)) && ["ca", "cb"].includes(rootOf(t.place)));
  const convert = (at: string) => { const list = convertible(at); setPage("world"); if (view === "list") setView("3d"); setFit(undefined); setSelected(undefined); setLevel(PLACES.some((p) => p.id === at) ? (new Set(list.map((t) => t.place)).size === 1 ? list[0]!.place : at) : parentOf(at)); setLit(list.map((t) => t.id)); setSide({ is: "convert", at }); };
  const send = (said: string, who: Agent) => {
    if (/convert|en code/i.test(said)) { const at = selected ?? level; if (convertible(at).length) return convert(at); }
    const before = talk.findLast((x) => x.plan && changes.some((c) => c.id === x.plan!.change.id && c.state === "ready"))?.plan, got = understand(said, who.name, level, things.find((t) => t.id === selected && t.id !== "net"), things, before);
    const on = things.find((t) => t.id === selected), plan = "change" in got ? { ...got, change: { ...got.change, how: (!got.change.adds.length && on?.made) || wayOf(chosen, got.place) } } : undefined, turn: Turn = { said, by: who.name, plan, answer: "change" in got ? undefined : got };
    if (plan && before && plan.place === before.place && plan.change.adds[0]?.id === before.change.adds[0]?.id && before.change.adds.length) setChanges((l) => l.filter((c) => c.id !== before.change.id));
    setLit([]); setTalk((l) => [...l, turn]); setJob({ turn: talk.length, at: -1 });
  };
  const add = () => { setPage("world"); setSelected(undefined); setFit(undefined); if (view === "list") setView("3d"); setSide({ is: "add" }); };
  const helper = agents.find((a) => a.id === "inside");
  /** Puts something in a place. The agent starts at once. Without it, the person links. */
  const drop = (kind: ShapeKind, at: string, have?: Found) => {
    const place = at || (drag ? "" : have ? "bureau" : "par"), no = canDrop(place, have);
    if (no) { toasts.add({ title: no, description: place ? "Tu peux y montrer ce qui existe déjà." : "Par exemple un réseau, une région ou un bureau." }); return; }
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
    const up = (m: PointerEvent) => { const at = moving ? over(m) : canDrop(level, have) ? "" : level; if (at !== undefined) latest.current(kind, at, have); end(); };
    const key = (k: KeyboardEvent) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); end(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", end); addEventListener("keydown", key, true);
  };

  const alter = (id: string, by: (c: Change) => Change) => setChanges((l) => l.map((c) => (c.id === id ? by(c) : c)));
  const approve = (id: string) => {
    const it = changes.find((c) => c.id === id)!, place = it.adds[0] && (it.adds.length > 1 ? "par" : it.adds[0].place);
    if (place) setChosen((l) => ({ ...l, [place]: it.how! }));
    alter(id, (c) => ({ ...c, state: "running", at: 0, adds: c.adds.map((a) => ({ ...a, made: c.how, code: c.how === "direct" ? undefined : a.code })) })); toasts.add({ title: "C’est parti", description: "Tu peux continuer. Le travail reste visible dans « En ce moment »." }); };
  const undo = (id: string) => { const it = changes.find((c) => c.id === id)!; setThings((l) => l.filter((t) => !it.adds.some((a) => a.id === t.id))); alter(id, (c) => ({ ...c, state: "undone" })); close(); toasts.add({ title: "Remis comme avant", description: "Rien n’est resté derrière." }); };
  const refuse = (id: string) => { setChanges((l) => l.map((c) => (c.id === id ? { ...c, state: "refused" } : c))); close(); toasts.add({ title: "Refusé", description: "Rien n’a été créé." }); };

  // Work goes on step by step, as events from the engine would make it.
  useEffect(() => {
    if (!running.length || stopped) return;
    const timer = setTimeout(() => setChanges((l) => l.map((c) => (c.state !== "running" ? c : c.stop?.at === c.at ? { ...c, state: "failed" } : c.at + 1 >= c.ops.length ? { ...c, state: "done", at: c.ops.length, when: "À l’instant" } : { ...c, at: c.at + 1 }))), 3200);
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
  const told = useRef(new Set<string>());
  // What exists comes in one place after the other, as it is read.
  useEffect(() => {
    if (!sync) return;
    const t = setTimeout(() => {
      const id = sync.list[sync.at]!;
      setSeen((l) => (l.includes(id) ? l : [...l, id]));
      if (sync.at + 1 < sync.list.length) return setSync({ ...sync, at: sync.at + 1 });
      setSync(undefined);
      const n = THINGS.filter((x) => x.id !== "net" && sync.list.includes(rootOf(x.place))).length;
      toasts.add({ title: `${n} éléments retrouvés`, description: "Rien n’a été modifié." });
    }, 1900);
    return () => clearTimeout(t);
  }, [sync]);
  // Something happens outside, while the person looks: the world says it where it is.
  const living = page === "world" && !sync && seen.includes("vps") && !all.find((t) => t.id === "site")?.tone && !changes.some((c) => c.script);
  useEffect(() => { if (!living) return; const t = setTimeout(() => setThings((l) => l.map((x) => (x.id === "site" ? FULL(x) : x))), 20000); return () => clearTimeout(t); }, [living]);
  useEffect(() => {
    for (const c of changes) {
      const born = c.state === "running" || c.state === "failed" || c.state === "done" ? c.adds.filter((a) => (c.state === "done" || c.ops.slice(0, c.at).some((o) => o.at === a.id)) && !things.some((t) => t.id === a.id)) : [];
      if (born.length) setThings((l) => [...l, ...born.filter((a) => !l.some((t) => t.id === a.id))]);
      if (c.state === "done" && !finished.current.has(c.id)) {
        finished.current.add(c.id);
        const gone = [...cutsOf(c)], hits = hitsOf(c);
        setThings((l) => l.filter((t) => !c.removes.includes(t.id)).map((t) => (t.id === c.sets?.id ? { ...t, ...c.sets } : hits.some((h) => h.id === t.id) ? { ...t, tone: "warn", state: hits.find((h) => h.id === t.id)!.text.replace("Ne pourra plus", "Ne peut plus") } : t)));
        setLinks((l) => [...l, ...c.links].filter((x) => !c.removes.includes(x.from) && !c.removes.includes(x.to) && !gone.some((g) => g.from === x.from && g.to === x.to)));
        toasts.add({ title: `Terminé : ${c.title}`, description: "Vérifié à l’instant.", actionProps: { children: "Voir", onClick: () => (c.removes.length ? go(level) : visit(c.adds[0]?.id ?? c.ops[0]!.at)) } });
      }
      if (c.state === "failed" && !told.current.has(c.id)) { told.current.add(c.id); toasts.add({ title: `Arrêté : ${c.title}`, description: "L’agent propose une correction.", actionProps: { children: "Voir", onClick: () => look(c) } }); }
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
  const summary = !count(level) ? "" : [plural(count(level), "élément"), lens === "cost" || level ? `≈ ${euro(cost(level))} par mois${unknown(level) ? ", prix inconnu pour " + unknown(level) : ""}` : ""].filter(Boolean).join(" · ");
  const nodes = (parent: string): Node[] => here.filter((p) => p.parent === parent).map((p) => ({ id: p.id, label: p.name, icon: p.icon, alert: warn(p.id) && `${warn(p.id)!.name} : ${warn(p.id)!.state.toLowerCase()}`, children: nodes(p.id) }));
  const path = [{ id: "", label: "Tout" }, ...chain(level).map((id) => ({ id, label: nameOf(id), near: here.filter((p) => p.parent === parentOf(id)).map((p) => ({ id: p.id, label: p.name })) }))];

  const pins: Pin[] = [
    ...running.map((c) => ({ at: c.ops[c.at]!.at, key: c.id, label: `${c.by} : ${c.ops[c.at]!.title}`, onClick: () => look(c), body: <><Avatar name={c.by === "Toi" ? "Infrarium" : c.by} />{c.by === "Toi" ? "Infrarium" : c.by} · {c.ops[c.at]!.title.replace(/^./, (x) => x.toLowerCase())}</> })),
    ...failed.map((c) => ({ at: c.ops[c.at]!.at, key: c.id, className: "stop", label: `Arrêté : ${c.title}`, onClick: () => look(c), body: <><TriangleAlert aria-hidden />Arrêté ici</> })),
    ...(work ? [{ at: work.plan!.steps[job!.at]!.at, key: "job", label: `${work.by} : ${work.plan!.steps[job!.at]!.title}`, onClick: ask, body: <><Avatar name={work.by} />{work.by} · {work.plan!.steps[job!.at]!.title.replace(/^./, (x) => x.toLowerCase())}</> }] : []),
    ...(fit && design && helper && fit.at >= -1 && fit.at < design.wires.length ? [{ at: fit.id, key: "fit", label: `${helper.name} relie ${design.name}`, body: <><Avatar name={helper.name} />{helper.name} · {fit.at < 0 ? "lit ce qui l’entoure" : "fait les liens"}</> }] : []),
    ...(open?.state === "ready" && !before ? open.ops.filter((o, i) => open.ops.findIndex((x) => x.at === o.at) === i).map((o) => ({ at: o.at, key: `n${o.at}`, className: "num", label: o.title, body: open.ops.map((x, i) => (x.at === o.at ? i + 1 : 0)).filter(Boolean)[0] })) : []),
    ...(side?.is === "ask" ? lit.map((id, i) => ({ at: id, key: `a${id}`, className: "num", label: nameOf(id), body: i + 1, onClick: () => visit(id) })) : []),
  ];
  const commands: Command[] = [
    ...things.filter((t) => t.id !== "net").map((t) => ({ id: t.id, group: "Éléments", label: t.name, text: chain(t.place).map(nameOf).join(" › "), icon: KINDS[t.kind].icon, run: () => visit(t.id) })),
    ...here.map((p) => ({ id: `p${p.id}`, group: "Lieux", label: p.name, text: p.what, icon: p.icon, run: () => go(p.id) })),
    { id: "new", group: "Actions", label: "Ajouter une ressource", text: "Créer, ou montrer ce qui existe", icon: Plus, run: () => add() },
    { id: "ask", group: "Actions", label: "Demander à l’agent", text: "Créer, changer, comprendre", icon: MessageCircle, run: ask },
    ...ready.map((c) => ({ id: `c${c.id}`, group: "Actions", label: `Décider : ${c.title}`, icon: ArrowLeftRight, run: () => look(c) })),
    { id: "agent", group: "Actions", label: "Connecter un agent", icon: Bot, run: () => setPage("settings") },
    { id: "theme", group: "Actions", label: theme === "dark" ? "Passer en clair" : "Passer en sombre", icon: Settings2, run: () => setMode(theme === "dark" ? "light" : "dark") },
  ];

  const other = (t: string) => toasts.add({ title: t, description: "Cette étape existe déjà dans l’application. Elle n’est pas refaite dans ce prototype." });
  /** Any moment of the journey, from the same start. */
  const scene = (n: number) => {
    const start = THINGS, plan = (said: string, id: string | undefined, at: string): Change => { const on = start.find((t) => t.id === id), got = understand(said, "Agent d’Infrarium", at, on, start) as Plan; return { ...got.change, how: (!got.change.adds.length && on?.made) || wayOf(CHOSEN, got.place) }; };
    close(); setTalk([]); setJob(undefined); setSync(undefined); setStopped(false); setLens("simple"); setView("3d"); setWays(["inside"]); setChosen(CHOSEN); setThings(start); setLinks(LINKS); setSeen(EVERYWHERE); setBefore(false); setChanges(CHANGES); setLevel(""); setPage("world");
    if (n < 2) { setFirst(n ? "found" : "ai"); setPage("welcome"); return; }
    if (n === 2) { setSelected("app"); setLevel("cb"); setSide({ is: "ask" }); return; }
    if (n === 7) { setLevel("fra"); setLit(["tw", "td"]); setSide({ is: "convert", at: "fra" }); return; }
    if (n === 5) setThings(start.map((x) => (x.id === "site" ? FULL(x) : x)));
    const c = n === 3 ? plan("mets-le à l’abri", "app", "cb") : n === 4 ? plan("ajoute un serveur", undefined, "pri") : n === 5 ? plan("libère de la place", "site", "vps") : { ...SAMEDI, state: "running" as const, at: 0 };
    setChanges([c, ...CHANGES]); setLevel(n === 3 ? "cb" : n === 5 ? "vps" : "pri"); setSide({ is: "change", id: c.id });
  };
  const thing = selected ? shown.find((t) => t.id === selected) : undefined;
  const panel = side && page === "world" && (
    side.is === "thing" ? thing && <ThingPanel thing={thing} theme={theme} links={links} nameOf={nameOf} where={chain(thing.place).map(nameOf).join(" › ") || "Dehors"} onVisit={visit} onClose={close} onAsk={ask} changes={changes.filter((c) => c.ops.some((o) => o.at === thing.id))} onChange={look} onConvert={convertible(thing.id).length ? () => convert(thing.id) : undefined} />
    : side.is === "change" ? open && <ChangePanel list={view === "list"} onAsk={() => { setSelected(undefined); ask(); }} change={open} ways={open.adds.length ? WAYS(open.adds[0]!.place, things) : []} root={rootOf(open.adds[0]?.place ?? parentOf(open.ops[0]!.at))} onAlter={(by) => alter(open.id, by)} onVisit={visit} onFix={() => alter(open.id, (c) => ({ ...c, state: "running", stop: undefined }))} onUndo={() => undo(open.id)} stopped={stopped} onApprove={() => approve(open.id)} onRefuse={() => refuse(open.id)} onClose={close} onAt={(id) => { setLevel(shown.find((t) => t.id === id)?.place ?? level); setLit([id]); }} />
    : side.is === "convert" ? <ConvertPanel key={side.at} name={nameOf(side.at)} list={convertible(side.at)} formats={formats(PLACES.some((p) => p.id === side.at) ? side.at : parentOf(side.at))} onClose={close}
        onDone={(format) => {
          const list = convertible(side.at), at = PLACES.some((p) => p.id === side.at) ? side.at : undefined, id = `code${Date.now()}`;
          finished.current.add(id); setThings((l) => l.map((t) => (list.some((x) => x.id === t.id) ? { ...t, made: format, code: `${nameOf(side.at).toLowerCase().replace(/ /g, "-")}.${format === "OpenTofu" ? "tf" : format === "Bicep" ? "bicep" : "yaml"}` } : t)));
          if (at) setChosen((l) => ({ ...l, [at]: format }));
          setChanges((l) => [{ id, title: `Convertir ${nameOf(side.at)} en code`, by: "Agent d’Infrarium", when: "À l’instant", why: "Rien de réel n’a changé. Les prochains changements passeront par le code.", env: "production", how: format, state: "done", at: 2, ops: list.map((t) => ({ title: t.name, text: `Décrit en ${format}`, at: t.id })), adds: [], links: [], removes: [], cost: "Inchangé", access: "Inchangé", data: "Aucune touchée", undo: "Oui, sans perte" }, ...l]);
          close(); toasts.add({ title: `${nameOf(side.at)} est en code`, description: "Rien de réel n’a changé." });
        }} />
    : side.is === "add" ? <AddPanel things={things} theme={theme} onLift={lift} onPut={(k, h) => drop(k, canDrop(level, h) ? "" : level, h)} onAsk={ask} onOther={other} onClose={close} />
    : side.is === "fit" ? fit && design && draft && <FitPanel fit={fit} design={design} theme={theme} helper={helper} stopped={stopped} things={things} nameOf={nameOf} onFit={(f) => { setFit(f); if (f.place !== fit.place) setLevel(integrate(f, things).place); }} onBack={add} onClose={close}
        onReady={() => {
          const id = `c${Date.now()}`, to = wired.filter((w) => !design.wires.find((x) => x.from === w.from && x.to === w.to)?.seen).map((w) => nameOf(w.from === fit.id ? w.to : w.from)), made = fit.have;
          setChanges((l) => [{ id, title: `${made ? "Relier" : "Ajouter"} ${design.name}`, by: "Toi", when: "À l’instant", why: `Placé par toi${helper && fit.at >= 0 ? `, relié par l’agent` : ""}.`, env: design.env.toLowerCase(), how: made ? "direct" : wayOf(chosen, design.place), state: "ready", at: 0,
            ops: [{ title: made ? `Ajouter ${design.name} au monde` : `Créer ${design.name}`, text: made ? "Il existe déjà, rien ne change dessus" : chain(design.place).map(nameOf).join(" › "), at: fit.id }, ...(to.length ? [{ title: `Le relier à ${to.join(", ")}`, text: "Un accès pour chacun, rien de plus", at: fit.id }] : []), { title: "Vérifier que tout répond", text: made ? "Sinon, les liens sont retirés" : "Sinon, tout est retiré", at: fit.id }],
            adds: [draft], links: wired, removes: [], cost: made ? "Inchangé" : `+${design.cost} € par mois`, access: design.open ? "1 ouverture à Internet" : to.length ? `${to.length} accès interne${to.length > 1 ? "s" : ""}` : "Aucun nouveau", data: design.data && !made ? "Sauvegardées chaque nuit" : "Aucune touchée", undo: "Oui, sans perte" }, ...l]);
          setFit(undefined); setSide({ is: "change", id });
        }} />
    : <AskPanel ai={ai} model={model} onModel={setModel} who={helper} talk={talk} job={job} stopped={stopped} state={(id) => changes.find((c) => c.id === id)} about={things.find((t) => t.id === selected && t.id !== "net")} level={level} empty={things.length < 2} onForget={() => setSelected(undefined)} onSend={send} onLook={look} onConnect={() => setConnect("inside")} onClose={close} nameOf={nameOf} onVisit={visit} />
  );

  const enter = () => { setLevel(""); setSelected(undefined); setPage("world"); };
  if (page === "welcome") return <Welcome key={first} step={first} onAI={(next, m) => { setAi(next); setModel(m); setWays(["inside"]); }} onExample={() => { setSeen(EVERYWHERE); setChanges(CHANGES); enter(); setSide(undefined); }}
    onRead={(list) => { setChanges([]); setSeen([]); setSide(undefined); enter(); setSync({ list, at: 0 }); }} onZero={() => { setChanges([]); setChosen({}); setThings(THINGS.slice(0, 1)); setSeen(["ca"]); enter(); setLevel("par"); setSide({ is: "ask" }); }}
    view={<World places={PLACES} things={THINGS} links={LINKS} level="" onLevel={() => {}} onSelect={() => {}} theme={theme} placeLabel={(id) => ({ icon: PLACES.find((x) => x.id === id)!.icon })} />} />;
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
        <div className="sample">Prototype, données d’exemple.<Menu trigger={<Button variant="ghost" size="sm" icon={Play}>Aller à une étape</Button>} items={SCENES.map((label, i) => ({ label, onSelect: () => scene(i) }))} /></div>
      </aside>

      <div className="main">
        {page === "world" ? <>
          <header className="top">
            <Breadcrumb path={path} onGo={go} />
            <span className="sum muted ellipsis">{summary}</span>
            {level && convertible(level).length > 0 && <Menu trigger={<Button variant="ghost" size="sm" icon={MoreHorizontal} aria-label={`Actions pour ${nameOf(level)}`} />} items={[{ label: "Convertir en code", icon: FileCode2, onSelect: () => convert(level) }]} />}
            <span className="grow" />
            <Button variant="ghost" icon={Plus} aria-pressed={side?.is === "add"} onClick={() => (side?.is === "add" ? close() : add())}>Ajouter</Button>
            <Button variant="primary" icon={MessageCircle} aria-expanded={side?.is === "ask"} onClick={() => (side?.is === "ask" ? close() : ask())}>Demander à l’agent</Button>
          </header>
          <div className="stage">
            <div className="canvas">
              {view === "list" ? <ThingTable things={shown.filter((t) => t.id !== "net" && within(t.id, level))} where={(t) => chain(t.place).map(nameOf).join(" › ")} selected={selected} onSelect={select} />
                : <World places={here} mark={(id) => { const t = shown.find((x) => x.id === id); return t?.made && t.made !== "direct" && !t.change ? { icon: FileCode2, label: "En code" } : undefined; }} things={shown} links={shownLinks} level={level} onLevel={(id) => { setLevel(id); setSelected(undefined); setSide((s) => (s?.is === "thing" ? undefined : s)); }} selected={selected} onSelect={select} flat={view === "2d"} theme={theme} eye={eye} pins={pins} lit={drag?.over ? [drag.over] : lit}
                  inset={{ left: tray && view === "2d" ? 300 : 0, bottom: 44, top: open?.state === "ready" ? 40 : 0 }}
                  placeLabel={(id) => { const p = PLACES.find((x) => x.id === id)!, w = lens === "simple" || lens === "state" ? warn(id) : undefined; return { icon: p.icon, text: lens === "made" ? `${things.filter((t) => t.made && t.made !== "direct" && within(t.id, id)).length} sur ${count(id)} en code` : lens === "cost" ? (cost(id) ? euro(cost(id)) : "prix inconnu") : lens === "access" ? plural(things.filter((t) => t.open && within(t.id, id)).length, "ouvert") : String(count(id)), alert: w && `${w.name} : ${w.state}` }; }}
                  note={(id) => { const t = shown.find((x) => x.id === id)!; if (id === "net") return undefined; return t.change === "add" ? (t.id === fit?.id && fit.have ? "pas encore relié" : t.sure === "estimated" ? "≈ pas encore créé" : "pas encore créé") : t.change === "edit" ? (t.sure === "unknown" ? "effet inconnu" : t.sure === "estimated" ? "≈ va changer" : "va changer") : lens === "made" ? (!t.made ? "vu seulement" : t.made === "direct" ? "à la volée" : t.made) : lens === "cost" ? (t.cost === undefined ? "prix inconnu" : euro(t.cost)) : lens === "state" ? t.state : lens === "access" ? (t.open ? "ouvert" : "fermé") : undefined; }} />}

              {open?.state === "ready" && view !== "list" && <div className="over" data-tray={tray || undefined}><div className="sim"><Segmented label="Simulation" value={before ? "before" : "after"} onChange={(v: "before" | "after") => setBefore(v === "before")} options={[{ value: "before", label: "Maintenant" }, { value: "after", label: "Après" }]} /><span>{before ? "Rien n’est encore fait" : sureText(open)}</span></div></div>}
              {lens !== "simple" && view !== "list" && !open && <div className="over" data-tray={tray || undefined}><Banner icon={LENS[lens][1]} action={<Button size="sm" variant="ghost" onClick={() => setLens("simple")}>Quitter</Button>}>{{ made: <><b>En code ou à la volée.</b> Le petit signe marque ce qui est en code.</>, access: <><b>Ouvert à Internet.</b> En orange, ce que tout le monde peut atteindre.</>, cost: <><b>Coût par mois.</b> Estimé. Un prix inconnu n’est jamais compté comme zéro.</>, state: <><b>État.</b> Ce qui a été lu, et quand.</> }[lens]}</Banner></div>}

              <div className="activity">{tray ? (
                <section className="tray" aria-label="En ce moment">
                  <header className="row"><h2 className="h-section grow">En ce moment</h2><IconButton size="sm" icon={Minus} label="Réduire" onClick={() => setTray(false)} /></header>
                  {sync && <Line start={<Avatar name="Infrarium" busy />} title={`Lit ${FOUND_HERE.find((f) => f.id === sync.list[sync.at])!.name}`} text={<>Lecture seule · {sync.at + 1} sur {sync.list.length}<Progress label="Lecture" value={(sync.at + 0.5) / sync.list.length} /></>} />}
                  {failed.map((c) => <Line key={c.id} start={<span className="mark stop"><TriangleAlert aria-hidden /></span>} title={c.title} text="Arrêté, une correction est proposée" onClick={() => look(c)} />)}
                  {things.filter((t) => t.tone && !changes.some((c) => c.state === "running" && c.sets?.id === t.id)).map((t) => <Line key={t.id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={t.name} text={t.state} onClick={() => visit(t.id)} />)}
                  {!sync && things.length < 2 && !changes.length && <p className="muted small" style={{ padding: "0 10px 6px" }}>Rien en cours.</p>}
                  {ready.map((c) => <Line key={c.id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={c.title} text={c.by === "Toi" ? "Préparé par toi, à approuver" : `${c.by} attend ta décision`} onClick={() => look(c)} />)}
                  {running.map((c) => <Line key={c.id} start={<Avatar name={c.by} person={c.by === "Toi"} busy={!stopped} />} title={stopped ? "En pause" : c.ops[c.at]!.title} text={<>{c.by === "Toi" ? "Infrarium, pour toi" : c.by} · étape {c.at + 1} sur {c.ops.length}<Progress label={c.title} value={(c.at + 0.5) / c.ops.length} /></>} onClick={() => look(c)} />)}
                  {fit && design && helper && fit.at >= -1 && fit.at < design.wires.length && <Line start={<Avatar name={helper.name} busy={!stopped} />} title={`Relie ${design.name}`} text={`${helper.name} · dans ${nameOf(design.place)}`} onClick={() => setLevel(design.place)} />}
                  {work && <Line start={<Avatar name={work.by} busy={!stopped} />} title={stopped ? "En pause" : work.plan!.steps[job!.at]!.title} text={`${work.by} · prépare une proposition`} onClick={() => { setLevel(work.plan!.place); ask(); }} />}
                  {!helper && <Line start={<span className="mark agent"><Plus aria-hidden /></span>} title="Activer l’agent" text="Il lui faut une clé de ton IA" onClick={() => setConnect("inside")} />}
                  {helper && !sync && things.length > 1 && <Line start={<Avatar name={helper.name} busy={!stopped} />} title={stopped ? "En pause" : "Surveille tout"} text={<Fresh />} onClick={() => go("")} />}
                </section>
              ) : <Button icon={Activity} onClick={() => setTray(true)}>En ce moment{ready.length + running.length + failed.length ? <span className="count">{ready.length + running.length + failed.length}</span> : null}</Button>}</div>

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
          : page === "agents" ? <Agents work={work && { by: work.by, title: work.plan!.steps[job!.at]!.title }} model={model} agents={agents} list={changes} running={running} stopped={stopped} onStop={() => setStopped(!stopped)} onSee={look} onConnect={() => setConnect("inside")} onAsk={() => { setSelected(undefined); ask(); }} />
          : <Settings mode={mode} onMode={setMode} ai={ai} model={model} ways={ways} onConnect={setConnect} onRemove={(w) => { setWays((l) => l.filter((x) => x !== w)); toasts.add({ title: `${agentsOf(ai).find((a) => a.id === w)!.name} n’a plus d’accès`, description: "Ce qu’il a déjà fait reste dans Changements." }); }} />}
      </div>
      {drag && <Ghost drag={drag} theme={theme} name={drag.over ? nameOf(drag.over) : ""} near={drag.over && !canDrop(drag.over, drag.have) ? integrate({ id: "x", kind: drag.kind, have: drag.have, place: drag.over, name: "", size: 0, off: [], extra: [], at: 0 }, things).wires.map((w) => nameOf(w.from === "x" ? w.to : w.from)) : []} />}
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <Dialog open={connect === "inside"} onClose={() => setConnect(undefined)} title={helper ? "Changer d’IA ou de modèle" : "Activer l’agent"}><div style={{ paddingTop: 14 }}><Activate ai={helper && ai} model={helper && model} saved={!!helper} linked={ways.includes("program") ? agentsOf(ai)[1]!.name : undefined} verb={helper ? "Enregistrer" : "Activer l’agent"}
        onDone={(next, m) => { setWays((l) => (next.id === ai.id && l.includes("program") ? ["inside", "program"] : ["inside"])); setAi(next); setModel(m); setConnect(undefined); toasts.add({ title: `L’agent utilise ${m}` }); }} /></div></Dialog>
      <Link open={connect === "program"} ai={ai} onClose={() => setConnect(undefined)} onReady={() => { setWays((l) => [...l.filter((w) => w !== "program"), "program"]); setConnect(undefined); toasts.add({ title: `${agentsOf(ai)[1]!.name} est relié`, description: "Exemple." }); }} />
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

function ThingPanel({ thing: t, theme, links, nameOf, where, onVisit, onClose, onAsk, onConvert, changes, onChange }: { onConvert?(): void; thing: Thing; theme: string; links: { from: string; to: string }[]; nameOf(id: string): string; where: string; onVisit(id: string): void; onClose(): void; onAsk(): void; changes: Change[]; onChange(c: Change): void }) {
  const ins = links.filter((l) => l.to === t.id).map((l) => l.from), outs = links.filter((l) => l.from === t.id).map((l) => l.to);
  const names = (ids: string[]) => ids.map((id, i) => <span key={id}>{i > 0 && ", "}<button type="button" className="link" style={{ textDecoration: "underline" }} onClick={() => onVisit(id)}>{nameOf(id)}</button></span>);
  return (
    <Panel title={t.name} sub={`${KINDS[t.kind].name}${t.env ? ` · ${t.env}` : ""}`} start={<Model kind={t.kind} theme={theme} size={48} />} onClose={onClose}
      footer={t.id === "net" ? undefined : <><Button variant="primary" full icon={MessageCircle} onClick={onAsk}>Demander à l’agent</Button></>}>
      <p>{t.role}</p>
      {t.tone && <Banner tone="warn" icon={TriangleAlert}>{t.state}</Banner>}
      <Facts rows={[
        ...(t.state && !t.tone ? [["État", t.state] as [string, string]] : []),
        ...(ins.length ? [["Reçoit de", names(ins)] as [string, React.ReactNode]] : []), ...(outs.length ? [["Envoie à", names(outs)] as [string, React.ReactNode]] : []),
        ...(t.id === "net" ? [] : [["Accès", t.open ? <Badge tone="warn" icon={Globe}>Ouvert à Internet</Badge> : "Fermé à Internet"], ["Coût", t.cost === undefined ? "Prix inconnu" : `≈ ${euro(t.cost)} par mois`], ["Géré", !t.made ? "Vu seulement" : t.made !== "direct" ? `En code, ${t.made}` : <>À la volée{onConvert && <> · <button type="button" className="link" style={{ textDecoration: "underline" }} onClick={onConvert}>Convertir en code</button></>}</>]] as [string, React.ReactNode][]),
      ]} />
      {!!changes.length && <div><h3 className="h-section">Changements</h3>{changes.map((c) => <Line key={c.id} start={<Avatar name={c.by} person={c.by === "Toi"} />} title={c.title} text={`${c.by} · ${c.when.toLowerCase()}`} onClick={() => onChange(c)} />)}</div>}
      {t.id !== "net" && <More title="Détails techniques"><Facts rows={[["Lieu", where], ["Garde des données", t.data ? "Oui" : "Non"], ...(t.code ? [["Code", <span key="c" className="code">{t.code}</span>] as [string, ReactNode]] : [])]} /></More>}
    </Panel>
  );
}

function ChangePanel({ list, onAsk, change: c, ways, root, stopped, onApprove, onRefuse, onClose, onAt, onAlter, onVisit, onFix, onUndo }: { /** The world is not drawn, so the panel says how sure the effect is */ list: boolean; onAsk(): void; change: Change; ways: { value: string; label: string }[]; root: string; stopped: boolean; onApprove(): void; onRefuse(): void; onClose(): void; onAt(id: string): void; onAlter(by: (c: Change) => Change): void; onVisit(id: string): void; onFix(): void; onUndo(): void }) {
  const ready = c.state === "ready", hits = hitsOf(c);
  return (
    <Panel title={c.title} sub={<span className="row" style={{ marginTop: 6 }}><Avatar name={c.by} person={c.by === "Toi"} />{c.by} · {c.when.toLowerCase()}</span>} onClose={onClose}
      footer={ready ? <><Button variant="primary" size="lg" full icon={Check} onClick={onApprove}>{c.script ? "Approuver ce script" : `Approuver pour ${c.env}`}</Button><div className="row"><Button variant="ghost" full onClick={onAsk}>Demander autre chose</Button><Button variant="ghost" full onClick={onRefuse}>Refuser</Button></div></>
        : c.state === "failed" ? <><Button variant="primary" size="lg" full onClick={onFix}>{c.stop!.fix}</Button><Button variant="ghost" full onClick={onUndo}>Remettre comme avant</Button></> : undefined}>
      {c.state === "running" && <Banner tone="agent" icon={Activity}>{stopped ? "En pause. Tous les agents sont arrêtés." : `En cours, étape ${c.at + 1} sur ${c.ops.length}.`}</Banner>}
      {c.state === "failed" ? <Banner tone="danger" icon={TriangleAlert}>{c.stop!.why}</Banner> : <p>{c.why}</p>}
      {ready && list && <p><b>{sureText(c)}</b></p>}
      {ready && hits.map((h) => <Line key={h.id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={`≈ ${THINGS.find((t) => t.id === h.id)!.name}`} text={h.text} onClick={() => onVisit(h.id)} />)}
      {ready && c.keep && <Switch label={c.keep.label} checked={c.keep.on} onChange={(on) => onAlter((x) => ({ ...x, keep: { ...x.keep!, on } }))} />}
      {ready && c.script && <pre className="code box">{c.script}</pre>}
      <div className="stack"><h3 className="h-section">{ready ? "Ce qui va se passer" : "Étapes"}</h3>
        <Steps steps={c.ops.map((o, i) => ({ id: String(i), title: o.title, text: !i && c.keep && !c.keep.on ? c.keep.off : o.text, state: c.state === "done" || i < c.at ? "done" : i === c.at && c.state === "running" ? "now" : i === c.at && c.state === "failed" ? "failed" : "todo", onSelect: () => onAt(o.at) }))} /></div>
      {c.state !== "failed" && <Figures rows={[["Coût", `${/\d/.test(c.cost) ? "≈ " : ""}${c.cost}`], ["Accès", c.access], ["Données", c.data], ["Retour possible", c.undo]]} />}
      {ready && ways.length > 1 && <div className="row"><span className="grow h-section">Méthode</span><Select quiet label="Méthode" value={c.how!} options={ways} onChange={(how) => onAlter((x) => ({ ...x, how }))} /></div>}
      {ready && !c.script && <More title="Commandes exactes"><pre className="code box">{commandsOf(c, root)}</pre></More>}
    </Panel>
  );
}

/** The main way to create and change. It speaks about where the person is, or about the element they chose. */
function AskPanel({ ai, model, onModel, who, talk, job, stopped, state, about, level, empty, onForget, onSend, onLook, onConnect, onClose, onVisit, nameOf }: { ai: Ai; model: string; onModel(m: string): void; who?: Agent; talk: Turn[]; job?: { turn: number; at: number }; stopped: boolean; state(id: string): Change | undefined; about?: Thing; level: string; empty: boolean; onForget(): void; onSend(said: string, who: Agent): void; onLook(c: Change): void; onConnect(): void; onClose(): void; onVisit(id: string): void; nameOf(id: string): string }) {
  const [text, setText] = useState(""), end = useRef<HTMLDivElement>(null), busy = !!job, last = talk.at(-1)?.plan?.change;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [talk.length, job]);
  if (!who) return <Panel title="Demander à l’agent" onClose={onClose}><Empty icon={Bot} title="L’agent n’est pas activé" text="Il lui faut une clé de ton IA." action={<Button variant="primary" onClick={onConnect}>Activer l’agent</Button>} /></Panel>;
  const say = (t: string) => { if (!t.trim() || busy) return; onSend(t.trim(), who); setText(""); };
  return (
    <Panel title="Demander à l’agent" sub={<Select quiet label="Modèle" value={model} onChange={onModel} options={ai.models.map((m) => ({ value: m, label: m }))} />} onClose={onClose}
      footer={<form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); say(text); }}>
        <div className="row small muted">{about ? <>À propos de <b className="ellipsis" style={{ color: "var(--ink)" }}>{about.name}</b><IconButton size="sm" icon={X} label="Ne plus parler de cet élément" onClick={onForget} /></> : <>Ici : <b style={{ color: "var(--ink)" }}>{level ? nameOf(level) : "toute ton infrastructure"}</b></>}</div>
        <textarea className="input" autoFocus aria-label="Ta demande" rows={3} placeholder={about ? "Que veux-tu changer ?" : "Que veux-tu créer, changer ou savoir ?"} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); say(text); } }} />
        <Button type="submit" variant="agent" full disabled={!text.trim() || busy}>Envoyer</Button></form>}>
      {!talk.length && <p className="muted">Dis ce que tu veux. Rien n’est créé avant ton accord.</p>}
      {talk.map((turn, i) => { const c = turn.plan && state(turn.plan.change.id), now = job?.turn === i; return <div key={i} className="stack">
        <p className="said">{turn.said}</p>
        {now && turn.plan ? <Steps steps={turn.plan.steps.map((s, n) => ({ id: String(n), title: s.title, text: n === job.at ? (stopped ? "En pause" : turn.by) : undefined, state: n < job.at ? "done" : n === job.at ? "now" : "todo" }))} />
          : now ? <div className="stack" aria-label="L’agent lit ton monde"><span className="skeleton" /><span className="skeleton" style={{ width: "70%" }} /></div>
          : turn.answer ? <div className="stack" aria-live="polite"><p>{turn.answer.text}</p>{turn.answer.about?.map(([id, t], n) => <Line key={id} start={<span className="ref">{n + 1}</span>} title={nameOf(id)} text={t} onClick={() => onVisit(id)} />)}</div>
          : <div className="stack" aria-live="polite"><p>{turn.plan!.why}</p>{c ? <div className="card stack"><Line start={<Avatar name={turn.by} />} title={c.title} text={c.state === "ready" ? "Rien n’est encore fait" : { running: "En cours", failed: "Arrêté", done: "Terminé et vérifié", refused: "Refusé", undone: "Remis comme avant" }[c.state]} onClick={() => onLook(c)} /><Facts rows={[["Coût", c.cost], ["Accès", c.access], ["Données", c.data]]} />{c.state === "ready" && <Button variant="primary" full onClick={() => onLook(c)}>Voir et décider</Button>}</div> : <p className="muted small">Remplacé par la proposition suivante.</p>}</div>}
      </div>; })}
      {!busy && <div className="stack" style={{ gap: 6 }}>{(!about && last?.adds.length && state(last.id)?.state === "ready" ? ["Plus grand", "Plus petit"] : ideas(about, level, empty)).map((q) => <Button key={q} size="sm" onClick={() => say(q)} style={{ justifyContent: "flex-start" }}>{q}</Button>)}</div>}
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
      end={<StateOf c={c} />} />
  ))}{!l.length && <p className="muted" style={{ padding: 12 }}>{empty}</p>}</div></section> : null);
  return <main className="page"><div><h1 className="h-page">Changements</h1><p className="muted">Qui a changé quoi, et ce qui attend ta décision. Chaque changement s’ouvre dans le monde.</p></div>
    {part("À décider par toi", list.filter((c) => c.state === "ready" || c.state === "failed"), "Rien n’attend ta décision.")}{part("En cours", list.filter((c) => c.state === "running"))}{part("Terminés", list.filter((c) => ["done", "refused", "undone"].includes(c.state)))}</main>;
}

/** One piece of an agent's work, the same wherever it is listed. */
const Work = ({ c, onSee }: { c: Change; onSee(c: Change): void }) => <Line onClick={() => onSee(c)} title={c.title} text={`${c.when} · ${c.env}`}
  end={<StateOf c={c} />} />;

/** Infrarium's own agent is the centre. A program connected by MCP is an extra, there only when connected. How either is connected is in Settings. */
function Agents({ work, model, agents, list, running, stopped, onStop, onSee, onConnect, onAsk }: { work?: { by: string; title: string }; model: string; agents: Agent[]; list: Change[]; running: Change[]; stopped: boolean; onStop(): void; onSee(c: Change): void; onConnect(): void; onAsk(): void }) {
  const [level, setLevel] = useState<Record<string, string>>({ production: "auto", test: "auto" }), [env, setEnv] = useState("production"), rules: [string, boolean[]][] = [["Observer et simuler", [true, true, true]], ["Remplacer un serveur en panne", [false, true, true]], ["Ajouter un élément payant, dans le budget", [false, true, true]], ["Ouvrir un accès à Internet", [false, false, true]], ["Supprimer des données", [false, false, false]]], at = ["strict", "auto", "full"].indexOf(level[env]!);
  const part = (a: Agent) => {
    const inside = a.id === "inside", c = running.find((x) => x.by === a.name || (x.by === "Toi" && inside)), doing = stopped ? "En pause" : work?.by === a.name ? work.title : c ? c.ops[c.at]!.title : inside ? "Surveille tout" : "Attend une demande", his = list.filter((x) => x.by === a.name || (inside && x.by === "Toi" && x.state !== "ready")).slice(0, 3);
    return <div key={a.id} className="card rows">
      <div className="who"><Avatar large name={a.name} busy={!stopped && (!!c || work?.by === a.name || inside)} /><span className="grow"><b>{a.name}</b><small>{inside ? model : "Relié par MCP"}</small></span>
        <Badge tone={doing === "En pause" || doing === "Attend une demande" ? undefined : "agent"}>{doing}</Badge>{inside && <Button variant="agent" icon={MessageCircle} onClick={onAsk}>Lui parler</Button>}</div>
      {his.map((x) => <Work key={x.id} c={x} onSee={onSee} />)}</div>;
  };
  return <main className="page">
    <div className="row wrap"><h1 className="h-page grow">Agents</h1>
      {!!agents.length && <Button variant={stopped ? "agent" : "secondary"} icon={stopped ? Activity : Square} onClick={onStop}>{stopped ? "Reprendre" : "Tout arrêter"}</Button>}</div>
    {stopped && <Banner tone="warn" icon={Square}><b>Agents arrêtés.</b> Ton infrastructure continue de fonctionner.</Banner>}
    {!agents.some((a) => a.id === "inside") && <div className="card"><Empty icon={Bot} title="L’agent n’est pas activé" text="Il lui faut une clé de ton IA." action={<Button variant="primary" onClick={onConnect}>Activer l’agent</Button>} /></div>}
    {agents.map(part)}
    {!!agents.length && <section className="stack"><h2 className="h-section">Ce qu’il peut faire seul</h2><div className="card stack">
      <div className="row wrap"><Segmented label="Environnement" value={env} onChange={setEnv} options={[{ value: "production", label: "Production" }, { value: "test", label: "Test" }]} /><span className="grow" /><Segmented label="Autonomie" value={level[env]!} onChange={(v) => setLevel({ ...level, [env]: v })} options={[{ value: "strict", label: "Strict" }, { value: "auto", label: "Automatique" }, { value: "full", label: "Accès complet" }]} /></div>
      <More title="Voir le détail"><div className="stack" style={{ paddingTop: 8 }}><Facts rows={rules.map(([t, may]) => [t, may[at] ? <Badge key={t} icon={Check}>Seul</Badge> : <Badge key={t} tone="warn" icon={MessageCircle}>Te demande</Badge>])} />
        <Banner icon={ShieldAlert}><b>Interdit partout :</b> ouvrir des données à Internet.</Banner></div></More></div></section>}
  </main>;
}

/** One AI, one key, one model: the same three gestures at first launch and in Settings. Nothing is chosen for the person. */
function Activate({ ai, model, saved, linked, verb, onDone }: { ai?: Ai; model?: string; /** Its key is already there */ saved?: boolean; /** A program that would lose its access */ linked?: string; verb: string; onDone(a: Ai, model: string): void }) {
  const [pick, setPick] = useState(ai?.id), [which, setWhich] = useState(model), next = AIS.find((a) => a.id === pick), same = saved && pick === ai?.id, other = pick === "other";
  const chips = (label: string, options: { value: string; label: string }[], value: string | undefined, on: (v: string) => void) => <div className="stack" style={{ gap: 8 }}><h3 className="h-section">{label}</h3><div className="ais" role="radiogroup" aria-label={label}>{options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="choice" onClick={() => on(o.value)}>{o.label}</button>)}</div></div>;
  return <div className="stack" style={{ gap: 20 }}>
    {chips("Ton IA", AIS.map((a) => ({ value: a.id, label: a.name })), pick, (v) => { setPick(v); setWhich(v === ai?.id ? model : undefined); })}
    {next && <>
      {other && <Field label="Adresse">{(p) => <Input {...p} placeholder="http://localhost:11434/v1" />}</Field>}
      <Field label={other ? "Clé, s’il en faut une" : `Clé ${next.maker}`} hint={same ? undefined : "Prototype : ne colle pas de vraie clé."}>{(p) => <Input {...p} disabled placeholder={same ? "Déjà enregistrée sur cet ordinateur" : ""} />}</Field>
      {chips("Modèle", next.models.map((m) => ({ value: m, label: m })), which, setWhich)}
      {linked && pick !== ai?.id && <Banner tone="warn" icon={TriangleAlert}>{linked} perdra son accès : une seule IA pour toute l’application.</Banner>}
    </>}
    <Button variant="primary" size="lg" full disabled={!next || !which} onClick={() => next && which && onDone(next, which)}>{verb}</Button>
  </div>;
}

function Link({ open, ai, onClose, onReady }: { open: boolean; ai: Ai; onClose(): void; onReady(): void }) {
  const [waiting, setWaiting] = useState(false), copy = ai.line ?? ADDRESS;
  useEffect(() => setWaiting(false), [open]);
  // In the app, this is the program's first call.
  useEffect(() => { if (!waiting) return; const t = setTimeout(onReady, 2600); return () => clearTimeout(t); }, [waiting]); // eslint-disable-line
  return <Dialog open={open} onClose={onClose} title={`Relier ${ai.program ?? "ton programme"}`} text={ai.program ? "Colle cette ligne dans ton terminal." : "Ajoute cette adresse dans ses réglages MCP."}><div className="stack">
    <pre className="code box">{copy}</pre>
    <Button variant="primary" full disabled={waiting} onClick={() => { navigator.clipboard?.writeText(copy).catch(() => {}); setWaiting(true); }}>{waiting ? "Copié, en attente de son premier appel" : "Copier"}</Button>
  </div></Dialog>;
}

/** First launch: one AI, then what exists. Nothing about MCP: it can wait. */
function Welcome({ step, onAI, onRead, onZero, onExample, view }: { step: "ai" | "found"; onAI(a: Ai, model: string): void; onRead(ids: string[]): void; onZero(): void; onExample(): void; view: ReactNode }) {
  const [at, setAt] = useState(step);
  return <div className="welcome"><main>
    <div className="brand"><Boxes aria-hidden />Infrarium</div>
    {at === "found" ? <Reach onRead={onRead} onZero={onZero} /> : <>
      <div><h1 className="h-page">Toute ton infrastructure, dans un seul monde</h1><p className="muted">Un agent y travaille avec toi. Tu vois l’effet, puis tu décides.</p></div>
      <div className="stack" style={{ gap: 10 }}><Activate verb="Continuer" onDone={(a, m) => { onAI(a, m); setAt("found"); }} /><Button variant="ghost" full onClick={onExample}>Voir un exemple</Button></div></>}
  </main><div className="glimpse" aria-hidden inert>{view}</div></div>;
}

function Settings({ mode, onMode, ai, model, ways, onConnect, onRemove }: { ai: Ai; model: string; ways: Way[]; onConnect(w: Way): void; onRemove(w: Way): void; mode: string; onMode(m: "auto" | "light" | "dark"): void }) {
  const [night, setNight] = useState(false), [ok, setOk] = useState(true), on = ways.includes("inside"), linked = ways.includes("program");
  return <main className="page"><h1 className="h-page">Réglages</h1>
    <section className="stack"><h2 className="h-section">Intelligence artificielle</h2><div className="card rows">
      <div className="who"><Avatar large name={on ? ai.name : "?"} /><span className="grow"><b>{on ? called(ai) : "Aucune IA"}</b><small>{on ? model : "L’agent n’est pas activé"}</small></span>
        {on ? <><Button size="sm" onClick={() => onConnect("inside")}>Changer</Button><IconButton size="sm" icon={Trash2} label="Retirer la clé" onClick={() => onRemove("inside")} /></> : <Button size="sm" variant="primary" onClick={() => onConnect("inside")}>Activer</Button>}</div>
    </div></section>
    <section className="stack"><h2 className="h-section">Apparence</h2><div className="card row"><span className="grow">Thème</span><Segmented label="Thème" value={mode as "auto"} onChange={onMode} options={[{ value: "auto", label: "Comme le système" }, { value: "light", label: "Clair" }, { value: "dark", label: "Sombre" }] as { value: "auto" | "light" | "dark"; label: string }[]} /></div></section>
    <section className="stack"><h2 className="h-section">Sources</h2><div className="card rows">{[["boutique", "Code OpenTofu · AWS"], ["interne", "CLI Azure · Azure"], ["site-vitrine", "Serveur par SSH · Hébergeur VPS"]].map(([a, b]) => <div key={a} className="line" style={{ cursor: "default" }}><FileCode2 aria-hidden /><span className="grow"><b>{a}</b><small>{b}</small></span><Menu trigger={<Button size="sm" variant="ghost">Gérer</Button>} items={[{ label: "Relire maintenant", icon: RotateCw, onSelect: () => toasts.add({ title: "Relu à l’instant" }) }, "line", { label: "Retirer d’Infrarium", icon: Trash2, danger: true, onSelect: () => toasts.add({ title: "Rien n’est retiré dans ce prototype" }) }]} /></div>)}</div></section>
    <section className="stack"><h2 className="h-section">Fonctionnement</h2><div className="card stack loose"><Checkbox label="Me prévenir quand une décision m’attend" checked={ok} onChange={setOk} />
      <More title="Avancé"><div className="stack loose" style={{ paddingTop: 12 }}>
        <Switch label="Travailler quand mon ordinateur est éteint" hint="Infrarium s’installe sur un serveur qui t’appartient." checked={night} onChange={setNight} />
        <div className="row"><span className="grow"><b className="h-section">Utiliser aussi {ai.program ?? "un autre programme"}</b><small className="muted" style={{ display: "block" }}>Par MCP, avec les mêmes règles</small></span>{linked ? <Button size="sm" variant="ghost" onClick={() => onRemove("program")}>Retirer son accès</Button> : <Button size="sm" onClick={() => onConnect("program")}>Relier</Button>}</div>
      </div></More></div></section>
  </main>;
}
export { Empty };
