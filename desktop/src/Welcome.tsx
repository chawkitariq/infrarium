import { T } from "./text";

export type Step = "welcome" | "infrastructure" | "agent";
export const STEPS: Step[] = ["welcome", "infrastructure", "agent"];

/** One question at a time. Each can be passed, and everything is also in the app afterwards. */
export function Welcome({ step, onStep, onExample, onDone, children }: { step: Step; onStep(s: Step): void; onExample(): void; onDone(): void; children: Partial<Record<Step, { title: string; text: string; body: React.ReactNode; done: boolean }>> }) {
  const at = STEPS.indexOf(step), next = STEPS[at + 1];
  const page = children[step];
  const go = () => (next ? onStep(next) : onDone());
  return (
    <main className="sheet welcome">
      {at === 0 ? (
        <>
          <p className="brand">Infrarium</p>
          <h1>{T.welcome}</h1>
          <p className="lead">{T.welcomeText}</p>
          <ul className="points">{T.welcomePoints.map((p) => <li key={p}>{p}</li>)}</ul>
          <div className="row">
            <button className="main" onClick={go}>{T.start}</button>
            <button onClick={onExample}>{T.seeExample}</button>
          </div>
        </>
      ) : page && (
        <>
          <div className="steps"><button className="link" onClick={() => onStep(STEPS[at - 1]!)}>‹ {T.previous}</button><span className="small">{T.step(at, STEPS.length - 1)}</span></div>
          <h1>{page.title}</h1>
          <p className="lead">{page.text}</p>
          {page.body}
          <div className="row"><button className={page.done ? "main" : ""} onClick={go}>{page.done ? (next ? T.next : T.finish) : T.skip}</button></div>
        </>
      )}
    </main>
  );
}
