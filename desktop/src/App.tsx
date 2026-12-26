import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Add } from "./Add";
import { call, type Schemas } from "./client";
import { Tree, type World } from "./nest";
import { Settings } from "./Settings";
import { speak, T, type Lang } from "./text";
import { Welcome, type Step } from "./Welcome";
import { WorldPage, type Seen } from "./WorldPage";

const Example = lazy(() => import("./Example"));

export type Page = "world" | "settings" | "add";
/** start is the step of the first launch that comes next, until it is over. */
interface Kept { page: Page; lang: Lang; seen: Seen; start?: Step }

const KEY = "infrarium.view";
const START: Kept = { page: "world", lang: navigator.language.startsWith("fr") ? "fr" : "en", seen: { level: "", view: "3d", access: false, filter: {} }, start: "welcome" };

/** The app opens as it was left. */
function kept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Kept>;
    return { page: k.page === "settings" ? "settings" : "world", lang: k.lang === "fr" || k.lang === "en" ? k.lang : START.lang, seen: { ...START.seen, ...k.seen }, start: "seen" in k ? k.start : START.start };
  } catch {
    return START;
  }
}

const ICON = {
  world: <><rect x="3" y="4" width="18" height="16" rx="2" /><rect x="6.5" y="8" width="4.5" height="4.5" /><rect x="13" y="11.5" width="4.5" height="4.5" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
};

export function App() {
  const [state, setState] = useState(kept);
  const [status, setStatus] = useState<Schemas["Status"]>();
  const [world, setWorld] = useState<World>();
  const [problem, setProblem] = useState<string>();
  const [example, setExample] = useState(false);
  const tree = useMemo(() => world && new Tree(world), [world]);
  const { page, lang, seen, start } = state;
  speak(lang);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(state)), [state]);
  const go = useCallback((p: Page) => setState((s) => ({ ...s, page: p })), []);
  const see = useCallback((change: Partial<Seen>) => setState((s) => ({ ...s, page: "world", seen: { ...s.seen, ...change } })), []);

  const load = useCallback(async () => {
    try {
      setWorld(await call<World>("GET", "/world"));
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

  const item = (p: "world" | "settings") => (
    <button aria-current={page === p || (page === "add" && p === "world") ? "page" : undefined} onClick={() => go(p)} title={T[p]}>
      <svg viewBox="0 0 24 24" aria-hidden>{ICON[p]}</svg><span>{T[p]}</span>
    </button>
  );
  const adding = tree && <Add tree={tree} reload={async () => {
    await load();
    // What was just added is seen on the way back.
    setState((s) => ({ ...s, seen: { ...s.seen, level: "", selected: undefined, filter: {} } }));
  }} />;
  const empty = world && !world.places.length && !world.things.length && !world.sources.length;
  const step = (s?: Step) => setState((x) => ({ ...x, page: "world", start: s }));
  if (example) return <Suspense><Example onLeave={() => { setExample(false); step("infrastructure"); }} /></Suspense>;
  if (!world || !tree) return problem ? <p role="alert" className="alert">{problem}</p> : null;
  // Someone who already has a world does not start again, unless they ask to.
  if (start && (start !== "welcome" || empty)) return (
    <div className="page">
      <Welcome step={start} onStep={step} onExample={() => setExample(true)} onDone={() => step(undefined)}>
        {{ infrastructure: { title: T.whereIs, text: T.whereText, body: adding, done: !empty } }}
      </Welcome>
    </div>
  );
  return (
    <div className="app">
      <nav aria-label={T.menu}>
        <strong>Infrarium</strong>
        {item("world")}
        <span className="space" />
        <span className="pill">{T.readOnly}</span>
        {item("settings")}
      </nav>
      <div className="page">
        {problem && <p role="alert" className="alert">{problem}</p>}
        {page === "settings" && <Settings world={world} status={status} lang={lang} onLang={(l) => setState((s) => ({ ...s, lang: l }))} onAgain={() => step("infrastructure")} onSee={see} />}
        {page === "add" && (
          <main className="sheet">
            <button className="link" onClick={() => go("world")}>‹ {T.back}</button>
            <h1>{T.addTitle}</h1>
            {adding}
          </main>
        )}
        {page === "world" && <WorldPage world={world} seen={seen} see={see} status={status} reload={load} onAdd={() => go("add")} />}
      </div>
    </div>
  );
}
