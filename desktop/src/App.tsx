import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Add, type Way } from "./Add";
import { Check } from "lucide-react";
import { Banner } from "./ds";
import { Activate } from "./OwnAI";
import { useTalks } from "./Ask";
import { Atlas } from "./atlas";
import { call, type Schemas } from "./client";
import { Bill } from "./costs";
import { Everything, Problem, type Shared } from "./common";
import type { World } from "./nest";
import type { Mode } from "./Settings";
import { Shell, START_SEEN, type Seen } from "./Shell";
import { speak, T, type Lang } from "./text";
import { Welcome, type Step } from "./Welcome";

/** start is the step of the first launch that comes next, until it is over. closed is the last thing pointed at that was put away. */
interface Kept { lang: Lang; mode: Mode; seen: Seen; start?: Step; closed?: string }

const KEY = "infrarium.view";
const START: Kept = { lang: navigator.language.startsWith("fr") ? "fr" : "en", mode: "auto", seen: START_SEEN, start: "welcome" };
const one = <X extends string>(x: unknown, of: readonly X[], or: X) => (of.includes(x as X) ? (x as X) : or);

/** The app opens as it was left. */
function kept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Kept>, s = (k.seen ?? {}) as Partial<Seen>;
    return {
      lang: one(k.lang, ["fr", "en"], START.lang), mode: one(k.mode, ["auto", "light", "dark"], "auto"), start: "seen" in k ? k.start : START.start, closed: k.closed,
      seen: { page: one(s.page, ["world", "changes", "agents", "settings"], "world"), level: s.level ?? "", view: one(s.view, ["3d", "2d", "list"], "3d"), lens: one(s.lens, ["simple", "access", "cost", "state"], "simple"), filter: s.filter ?? {}, agent: s.agent, tray: s.tray ?? true },
    };
  } catch {
    return START;
  }
}

/** The theme in use, following the system when asked to. */
function useTheme(mode: Mode) {
  const dark = useMemo(() => matchMedia("(prefers-color-scheme: dark)"), []), [system, setSystem] = useState(dark.matches);
  useEffect(() => {
    const f = () => setSystem(dark.matches);
    dark.addEventListener("change", f);
    return () => dark.removeEventListener("change", f);
  }, [dark]);
  // Set before the world reads its colors.
  if (mode === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = mode;
  const theme = mode === "auto" ? (system ? "dark" : "light") : mode;
  useEffect(() => void window.infrarium.look(theme), [theme]);
  return theme;
}

export function App() {
  const [state, setState] = useState(kept), [status, setStatus] = useState<Schemas["Status"]>(), [world, setWorld] = useState<World>();
  const [agents, setAgents] = useState<Schemas["Agent"][]>([]), [ai, setAI] = useState<Schemas["AIChoice"]>({ families: [] }), [requests, setRequests] = useState<Schemas["Request"][]>([]), [shown, setShown] = useState<Schemas["Shown"]>(), [work, setWork] = useState<Schemas["Work"][]>([]), [events, setEvents] = useState<Schemas["Event"][]>([]), [changes, setChanges] = useState<Schemas["Change"][]>([]), [costs, setCosts] = useState<Schemas["Costs"]>();
  const [problem, setProblem] = useState<string>(), { talks, ask, reset } = useTalks(), [example, setExample] = useState<{ world: World; costs: Schemas["Costs"] }>();
  const [way, setWay] = useState<Way>(), [place, setPlace] = useState("");
  const { lang, mode, seen, start, closed } = state;
  const [clock, setClock] = useState(Date.now), [talk, setTalk] = useState(false);
  useEffect(() => { setClock(Date.now()); if (!work.length) return; const t = setInterval(() => setClock(Date.now()), 30_000); return () => clearInterval(t); }, [work]);
  speak(lang);
  const theme = useTheme(mode);
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(state)), [state]);

  const load = useCallback(async () => {
    try {
      const [w, a, r, s, e, i, k, c, m] = await Promise.all([call<World>("GET", "/world"), call<Schemas["Agent"][]>("GET", "/agents"), call<Schemas["Request"][]>("GET", "/requests"), call<Schemas["Shown"]>("GET", "/shown"), call<Schemas["Event"][]>("GET", "/activity?limit=100"), call<Schemas["AIChoice"]>("GET", "/ai"), call<Schemas["Work"][]>("GET", "/work"), call<Schemas["Change"][]>("GET", "/changes"), call<Schemas["Costs"]>("GET", "/costs")]);
      // What did not change keeps its identity, so that the world is not laid out again.
      setWorld((old) => (old && JSON.stringify(old) === JSON.stringify(w) ? old : w));
      setAgents(a);
      setAI(i);
      setWork(k);
      setRequests(r);
      setShown((old) => (old?.at === s.at ? old : s));
      setEvents(e);
      setChanges((old) => (JSON.stringify(old) === JSON.stringify(c) ? old : c));
      setCosts((old) => (old && JSON.stringify(old) === JSON.stringify(m) ? old : m));
      setProblem(undefined);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, []);
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    void load();
    call<Schemas["Status"]>("GET", "/status").then(setStatus, (e: Error) => setProblem(e.message));
    // Something else, such as an agent on the command line, may change the world.
    const stop = window.infrarium.onEvent(() => {
      clearTimeout(soon.current);
      soon.current = setTimeout(() => void load(), 150);
    });
    return () => {
      clearTimeout(soon.current);
      stop();
    };
  }, [load]);

  // The names in it depend on the language.
  const atlas = useMemo(() => world && new Atlas(world), [world, lang]), sample = useMemo(() => example && new Atlas(example.world), [example, lang]);
  const bill = useMemo(() => costs && atlas && new Bill(costs, atlas), [costs, atlas]), sampleBill = useMemo(() => example && sample && new Bill(example.costs, sample), [example, sample]);
  const step = (s?: Step) => { setWay(undefined); setState((x) => ({ ...x, seen: { ...x.seen, page: "world" }, start: s })); };
  if (example && sample) {
    const nothing = () => Promise.resolve(false);
    return <Everything value={{ world: example.world, atlas: sample, bill: sampleBill, changes: [], tree: sample.tree, theme, status, agents: [], ai, requests: [], work: [], events: [], talks: {}, example: true, reload: () => Promise.resolve(), onAsk: nothing, onReset: () => undefined }}>
      <Example onLeave={() => { setExample(undefined); step("infrastructure"); }} /></Everything>;
  }
  if (!world || !atlas) return problem ? <Problem>{problem}</Problem> : null;
  // A program that stopped cannot say so: what it said fades. The agent of Infrarium works only while it answers.
  const works = work.filter((w) => (agents.find((a) => a.id === w.agent)?.ai ? talks[w.agent]?.busy : clock - Date.parse(w.at) < 300_000));
  const shared: Shared = { world, atlas, tree: atlas.tree, theme, status, agents, ai, changes, bill, requests, work: works, events, talks, example: false, reload: load, onAsk: ask, onReset: reset };
  const empty = !world.places.length && !world.things.some((t) => t.id !== "internet") && !world.sources.length;
  // Someone who already has a world does not start again, unless they ask to.
  if (start && (start !== "welcome" || empty)) return (
    <Everything value={shared}>
      <Welcome step={start} theme={theme} onStep={step} onExample={() => void import("./example.json").then((x) => setExample(x.default as unknown as { world: World; costs: Schemas["Costs"] }))} onDone={() => { setTalk(agents.some((a) => a.ai)); step(undefined); }}>{{
        infrastructure: { title: T.whereIs, text: T.whereText, done: !empty, body: <div className="card"><Add way={way} onWay={setWay} place={place} onPlace={setPlace} onAdded={() => setWay(undefined)} /></div> },
        agent: { title: T.firstAgent, text: T.noHelperText, done: agents.some((a) => a.ai), body: agents.some((a) => a.ai) ? <Banner tone="ok" icon={Check}>{T.aiReady(agents.find((a) => a.ai)!.name)}</Banner> : <Activate onMade={() => undefined} /> },
      }}</Welcome>
    </Everything>
  );
  return (
    <Everything value={shared}>
      <Shell seen={seen} see={(change) => setState((s) => ({ ...s, seen: { ...s.seen, ...change } }))} talk={talk} problem={problem} empty={empty}
        shown={shown?.at && shown.at !== closed ? shown : undefined} onPutAway={() => setState((s) => ({ ...s, closed: shown?.at }))}
        settings={{ lang, onLang: (l) => setState((s) => ({ ...s, lang: l })), mode, onMode: (m) => setState((s) => ({ ...s, mode: m })), onAgain: () => step("infrastructure") }} />
    </Everything>
  );
}

/** The made-up company, read from the fixtures by the same engine. It never reaches the real one. */
function Example({ onLeave }: { onLeave(): void }) {
  const [seen, setSeen] = useState(START_SEEN);
  return <Shell seen={seen} see={(change) => setSeen((s) => ({ ...s, ...change }))} onLeave={onLeave} />;
}
