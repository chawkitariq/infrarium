import { ArrowLeft, Boxes, Check } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Atlas, picture } from "./atlas";
import { Button } from "./ds";
import { canDraw, World } from "./ds/world/World";
import type { World as Whole } from "./nest";
import { T } from "./text";

export type Step = "welcome" | "infrastructure" | "agent";
export const STEPS: Step[] = ["welcome", "infrastructure", "agent"];

/** One question at a time. Each can be passed, and everything is also in the app afterwards. */
export function Welcome({ step, theme, onStep, onExample, onDone, children }: { step: Step; theme: string; onStep(s: Step): void; onExample(): void; onDone(): void; children: Partial<Record<Step, { title: string; text: string; body: ReactNode; done: boolean }>> }) {
  const at = STEPS.indexOf(step), next = STEPS[at + 1], page = children[step], go = () => (next ? onStep(next) : onDone());
  return (
    <div className="welcome"><div className="bar" />
      {at === 0 ? <main className="first"><div className="words">
        <div className="brand"><Boxes aria-hidden />Infrarium</div>
        <h1 className="h-page">{T.welcome}</h1>
        <p className="muted" style={{ fontSize: "var(--t-lg)" }}>{T.welcomeText}</p>
        <ul className="points">{T.welcomePoints.map((p) => <li key={p}><Check aria-hidden />{p}</li>)}</ul>
        <div className="row"><Button variant="primary" size="lg" onClick={go}>{T.start}</Button><Button variant="ghost" size="lg" onClick={onExample}>{T.seeExample}</Button></div>
      </div><Glimpse theme={theme} /></main> : page && <main>
        <div className="row"><Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => onStep(STEPS[at - 1]!)}>{T.previous}</Button><span className="grow" /><span className="muted small">{T.step(at, STEPS.length - 1)}</span></div>
        <div><h1 className="h-page">{page.title}</h1><p className="muted">{page.text}</p></div>
        {page.body}
        <div className="row"><span className="grow" /><Button variant={page.done ? "primary" : "ghost"} size="lg" onClick={go}>{page.done ? (next ? T.next : T.finish) : T.skip}</Button></div>
      </main>}
    </div>
  );
}

/** A look at a made-up world, beside the first words. It is a picture: nothing in it answers. */
function Glimpse({ theme }: { theme: string }) {
  const [world, setWorld] = useState<Whole>(), atlas = useMemo(() => world && new Atlas(world), [world]);
  useEffect(() => void (canDraw() && import("./example.json").then((x) => setWorld((x.default as unknown as { world: Whole }).world))), []);
  const scene = useMemo(() => atlas && picture(atlas, "simple"), [atlas]);
  return <div className="view" aria-hidden inert>{scene && atlas && <World {...scene} level="" onLevel={() => undefined} onSelect={() => undefined} theme={theme} placeLabel={(id) => ({ icon: atlas.spots.get(id)?.icon ?? Boxes })} />}</div>;
}
