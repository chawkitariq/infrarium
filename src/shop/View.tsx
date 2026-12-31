// The made-up shop. Claude moves the world; the person watches, goes back in time, and says yes.
import { ArrowLeft, Boxes, FlaskConical, MessageCircle, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge, Banner, Button, IconButton } from "../design";
import { sayIn } from "../design/words";
import { World, type Pin } from "../design/world/World";
import { waits, type Everything, type Host, type Moment } from "./shown";
import { BUSY, draw, shares, within } from "./scene";
import { wordsIn } from "./words";

/** How often it asks, how long a new thing stays hatched, and how long each step is left on screen when Claude is faster than the eye. */
const EVERY = 200, BUILD = 1700, READ = 2800;

export function View({ host, every = EVERY, aside, head }: { host: Host; every?: number; aside?: ReactNode; /** What stands over the world, before the word that says it is simulated */ head?: ReactNode }) {
  const [context, setContext] = useState(() => host.look()), [all, setAll] = useState<Everything>(), [lost, setLost] = useState(false);
  const [level, setLevel] = useState(""), [selected, setSelected] = useState<string>(), [at, setAt] = useState(0), [follow, setFollow] = useState(true), [building, setBuilding] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string>();
  const known = useRef(""), before = useRef<Everything>(undefined), [pointed, setPointed] = useState(false);

  // The look and the language of the program around it.
  const lang = context.locale.startsWith("fr") ? "fr" : "en", theme = context.theme, W = wordsIn(lang);
  sayIn(lang);
  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = theme;
  useEffect(() => { host.onchange = () => setContext(host.look()); }, [host]);

  const load = useCallback(async () => {
    try {
      const got = host.read(known.current);
      known.current = got.known;
      setLost(false);
      if (!got.all) return;
      const old = before.current, s = got.all.state, was = old?.state;
      before.current = got.all;
      setAll(got.all);
      setProblem(undefined); // Claude went on
      if (s.plan?.seq !== was?.plan?.seq) { // another plan: all of it is seen at once, or its last moment when the page opens
        setAt(old ? 0 : Math.max(0, s.past.length - 1)); setFollow(true); setLevel(""); setSelected(undefined);
      } else if (s.past.length < (was?.past.length ?? 0)) setAt(s.past.length - 1);
      if (s.past.length !== was?.past.length) setPointed(false);
      if (s.shown.seq && s.shown.seq !== was?.shown.seq && s.shown.seq > (s.plan?.seq ?? 0) && s.shown.ids.length) {
        const places = new Set(s.shown.ids.map((id) => s.now.things.find((t) => t.id === id)?.place ?? s.now.places.find((p) => p.id === id)?.parent ?? ""));
        setPointed(true); setSelected(undefined); setFollow(true); setLevel(places.size === 1 ? [...places][0]! : "");
      }
    } catch {
      setLost(true);
    }
  }, [host]);
  useEffect(() => {
    let here = true, t: ReturnType<typeof setTimeout>;
    const again = async () => { if (!document.hidden || !before.current) await load(); if (here) t = setTimeout(() => void again(), every); };
    void again();
    return () => { here = false; clearTimeout(t); };
  }, [load, every]);

  const s = all?.state, plan = s?.plan, past = s?.past, last = (past?.length ?? 1) - 1, active = plan?.state === "proposed" || plan?.state === "running";
  // One moment after the other, even when Claude goes faster. Each is built before the eyes of the person.
  useEffect(() => {
    if (!follow || at >= last) return;
    const t = setTimeout(() => setAt(at + 1), at ? READ : 300);
    return () => clearTimeout(t);
  }, [follow, at, last]);
  useEffect(() => {
    if (!at) return setBuilding(false);
    setBuilding(true);
    const t = setTimeout(() => setBuilding(false), BUILD);
    return () => clearTimeout(t);
  }, [at, plan?.seq]);

  const now: Moment | undefined = all && s && { title: "", text: "", world: s.now, check: all.check, cost: all.cost };
  const seen = pointed || !past?.length ? now : past[Math.min(at, last)], live = at >= last, need = live ? waits(plan) : undefined, prior = at > 0 && !pointed ? past?.[at - 1] : undefined;
  const scene = useMemo(() => {
    if (!seen) return undefined;
    if (!pointed && need === 0) return draw(seen.world, seen.check, plan!.steps.at(-1)!.after);
    if (!pointed && need) return draw(seen.world, seen.check, plan!.steps[need - 1]!.after);
    if (building && prior) {
      const d = draw(prior.world, seen.check, seen.world), gone = new Set(seen.world.things.map((t) => t.id));
      return { ...d, things: d.things.filter((t) => gone.has(t.id)).map((t) => ({ ...t, change: t.change === "add" ? t.change : undefined })), links: d.links.filter((l) => gone.has(l.from) && gone.has(l.to)), places: d.places.filter((p) => seen.world.places.some((q) => q.id === p.id)) };
    }
    return draw(seen.world, seen.check);
  }, [seen?.world, building, need, pointed, plan?.seq]); // eslint-disable-line

  const here = scene?.places.some((p) => p.id === level) ? level : "", thing = seen?.world.things.find((t) => t.id === selected && t.kind !== "visitors");
  const note = useCallback((id: string) => {
    const t = scene?.things.find((x) => x.id === id), load = seen?.check.loads[id] ?? 0;
    return t?.change === "add" ? (need === 0 ? W.planned : W.coming) : t?.change === "remove" ? W.going : t?.change === "edit" ? W.growing : load > BUSY ? W.busy(load) : undefined;
  }, [scene, seen, need, W]);
  const placeLabel = useCallback((id: string) => {
    const l = scene ? within(scene, id) : [], total = seen?.check.visits.visitors || 1, all = (c: string) => l.length > 0 && l.every((t) => t.change === c), doors = l.filter((t) => t.kind === "balancer"), reach = Math.max(0, ...doors.map((t) => (100 * (seen?.check.visits[t.id] ?? 0)) / total));
    return { icon: Boxes, text: !l.length ? W.empty : all("add") ? (need === 0 ? W.planned : W.coming) : all("remove") ? W.going : doors.length && scene!.places.length > 2 ? W.visitors(Math.round(reach)) : undefined };
  }, [scene, seen, need, W]);
  const pins = useMemo<Pin[]>(() => (pointed ? s!.shown.ids.map((id, i) => ({ at: id, key: id, className: "num", label: `${i + 1}`, body: i + 1, onClick: () => setSelected(id) })) : []), [pointed, s?.shown]); // eslint-disable-line
  const lit = useMemo(() => pins.map((p) => p.at), [pins]);

  // So that "this" means something to Claude, without a message.
  const place = seen?.world.places.find((p) => p.id === here)?.name;
  useEffect(() => {
    if (!s) return;
    const t = setTimeout(() => host.watching(`In the 3D world of Infrarium, the person looks at ${place ? `${place} (id ${here})` : "everything"}${thing ? ` and selected ${thing.name} (id ${thing.id})` : ""}.`), 500);
    return () => clearTimeout(t);
  }, [host, !!s, here, place, thing?.id]); // eslint-disable-line

  const say = (text: string) => { if (!host.say(text)) setProblem(W.noMessage); };
  const agree = async (words: string) => {
    setBusy(true); setProblem(undefined);
    try { host.yes(plan!.seq, need!); await load(); say(words); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  };

  if (!s || !seen || !scene) return <div style={{ display: "grid", placeItems: "center", height: "100%" }}><p className="muted">{lost ? W.lost : W.opening}</p></div>;
  const step = need ? plan!.steps[need - 1]! : undefined, words = need === 0 ? W.go : step?.button || W.agree, reach = shares(seen.world, seen.check), costs = plan?.steps.map((x) => x.cost) ?? [];
  const title = pointed ? s.shown.title : seen.title || (plan && need !== 0 && past!.length > 1 ? W.start : ""), text = pointed ? s.shown.text : seen.text;
  return (
    <main className={aside ? "view talks" : "view"}>
      <div className="sky">
        {head ? <div className="head">{head}<Badge icon={FlaskConical}>{W.simulated}</Badge></div> : <Badge icon={FlaskConical}>{W.simulated}</Badge>}
        <div className="corner">
          {here && <IconButton icon={ArrowLeft} label={W.up} side="bottom" onClick={() => setLevel("")} />}
        </div>
        <World {...scene} level={here} onLevel={setLevel} selected={selected} onSelect={setSelected} theme={theme} placeLabel={placeLabel} note={note} pins={pins} lit={lit} inset={{ top: head ? 76 : 34 }} />
      </div>
      <section className="say" aria-live="polite">
        {lost && <Banner tone="warn" icon={TriangleAlert}>{W.lost}</Banner>}
        {thing ? <>
          <div className="go"><IconButton icon={ArrowLeft} label={W.back} side="top" onClick={() => setSelected(undefined)} /><h1>{thing.name}</h1></div>
          {thing.why && <p>{thing.why}</p>}
          <div className="share">
            <div className="row2"><span>{W.month}</span><b>{W.perMonth(thing.cost)}</b></div>
            {seen.check.loads[thing.id] !== undefined && <div className="row2"><span>{W.load}</span><b>{seen.check.loads[thing.id]} %</b></div>}
            {thing.data && <div className="row2"><span>{W.data}</span><b>{thing.backup ? W.backup : W.noBackup}</b></div>}
          </div>
          <div className="end"><Button full icon={MessageCircle} onClick={() => say(W.tell(thing.name))}>{W.ask}</Button></div>
        </> : <>
          {!pointed && need === 0 ? <>
            <h1>« {plan!.request} »</h1>
            <dl>{([[W.understood, plan!.understood], [W.stays, plan!.mustStayTrue], [W.how, plan!.how], [W.cost, W.costFrom(seen.cost, costs.at(-1)!, Math.max(...costs))], [W.assumed, plan!.assumed]]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </> : <>
            <h1>{step && !pointed ? step.title : title || W.home}</h1>
            <p>{step && !pointed ? step.text : text || (title ? "" : W.homeText)}</p>
            <div className="share">
              {reach.length > 1 && <><div className="row2">{reach.slice(0, 3).map((x) => <span key={x.id}>{x.name} <b>{x.share} %</b></span>)}</div><div className="bar" aria-hidden>{reach.map((x, i) => <i key={x.id} style={{ flexGrow: x.share, marginLeft: i && x.share && reach.slice(0, i).some((y) => y.share) ? 3 : 0 }} />)}</div></>}
              {/* What Claude points at may be about another moment than now. */}
              {!pointed && <><div className="row2"><span>{W.errors}</span><b>{seen.check.errors.toLocaleString(lang)} %</b></div>
              <div className="row2"><span>{W.page}</span><b>{(seen.check.ms / 1000).toLocaleString(lang)} s</b></div></>}
              <div className="row2"><span>{W.month}</span><b>{W.perMonth(seen.cost)}</b></div>
            </div>
          </>}
          <div className="end">
            {problem && <Banner tone="warn">{problem}</Banner>}
            {need !== undefined && !pointed && <><Button full variant={step?.asks.some((a) => a.what === "delete" || a.what === "cut") ? "danger" : "primary"} busy={busy} onClick={() => void agree(words)}>{words}</Button><p style={{ fontSize: 13 }}>{W.correct}</p></>}
            {pointed && active && <Button full onClick={() => setPointed(false)}>{W.back}</Button>}
            {!pointed && past!.length > 1 && <div className="go">
              <input type="range" min={0} max={last} value={at} aria-label={W.moment} aria-valuetext={title} onChange={(e) => { const n = Number(e.target.value); setAt(n); setFollow(n >= last); }} />
              {!live && !follow && <Button size="sm" onClick={() => { setAt(last); setFollow(true); }}>{W.follow}</Button>}
            </div>}
          </div>
        </>}
      </section>
      {aside}
    </main>
  );
}
