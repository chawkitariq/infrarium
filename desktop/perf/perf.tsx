// Early performance test, described in docs/PERFORMANCE-TEST.md. It draws the same world as the app.
import "@fontsource-variable/inter/wght.css";
import "../src/ds/tokens.css";
import "../src/ds/ds.css";
import { Network } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Providers } from "../src/ds";
import { World, type Eye } from "../src/ds/world/World";
import { generated } from "./generate";

interface PerfBridge { perfMemory(): Promise<number>; perfReport(r: object): Promise<string> }
const bridge = window.infrarium as unknown as PerfBridge;
const short = new URLSearchParams(location.search).has("short");
const SECONDS = short ? 4 : 30, IDLE = short ? 1 : 5, SETTLE = 1.5;
const SIZES = [300, 3000, 10000];

// Counts what is really sent to the graphics card, without changing the world.
let calls = 0;
for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"] as const) {
  const real = WebGL2RenderingContext.prototype[name] as (...a: unknown[]) => void;
  (WebGL2RenderingContext.prototype as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...a: unknown[]) {
    calls++;
    real.apply(this, a);
  };
}
const at = (list: number[], q: number) => +(list[Math.min(list.length - 1, Math.floor(list.length * q))] ?? 0).toFixed(1);
const wait = (s: number) => new Promise((done) => setTimeout(done, s * 1000));

interface Result { things: number; links: number; firstImageMs: number; frames: number; medianMs: number; p95Ms: number; longestMs: number; drawCalls: number; clickToSelectionMs: number; idleFramesPerSecond: number; memoryMB: number }

function Run({ size, done }: { size: number; done(r: Result): void }) {
  const started = useRef(performance.now()), scene = useMemo(() => generated(size), [size]);
  const [level, setLevel] = useState(""), [selected, setSelected] = useState<string>(), eye = useRef<Eye>(null);
  const label = useCallback(() => ({ icon: Network, text: "30" }), []);
  useEffect(() => {
    let watching = true;
    const frames: { at: number; calls: number }[] = [];
    const look = (now: number) => {
      if (calls) frames.push({ at: now, calls });
      calls = 0;
      if (watching) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    void (async () => {
      while (!frames.length) await wait(0.02);
      const firstImageMs = Math.round(frames[0]!.at - started.current);
      await wait(SETTLE);
      // Into a network and back out, turning all the time.
      const from = performance.now(), path = ["c0", "r0", "n0", "r0", "c0", ""];
      let step = -1, clicked = 0, click = 0;
      while (performance.now() - from < SECONDS * 1000) {
        const next = Math.floor(((performance.now() - from) / 1000 / SECONDS) * path.length);
        if (next !== step) { step = next; setLevel(path[Math.min(next, path.length - 1)]!); await wait(0.05); } else eye.current?.turn(0.12);
        if (step === 3 && !clicked) {
          clicked = performance.now();
          setSelected("b0");
          await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
          click = performance.now() - clicked;
        }
        await wait(0.12);
      }
      const until = performance.now(), moving = frames.filter((f) => f.at > from && f.at <= until);
      // Frames that follow each other. A pause between two movements is not a slow frame.
      const times = moving.slice(1).map((f, i) => f.at - moving[i]!.at).sort((a, b) => a - b), drawCalls = Math.max(...moving.map((f) => f.calls));
      await wait(SETTLE);
      const rest = frames.length;
      await wait(IDLE);
      const idle = frames.length - rest;
      watching = false;
      done({ things: size, links: scene.links.length, firstImageMs, frames: moving.length, medianMs: at(times, 0.5), p95Ms: at(times, 0.95), longestMs: at(times, 1), drawCalls, clickToSelectionMs: Math.round(click), idleFramesPerSecond: idle / IDLE, memoryMB: Math.round(await bridge.perfMemory()) });
    })();
    return () => void (watching = false);
  }, []); // eslint-disable-line
  return <World {...scene} level={level} onLevel={setLevel} selected={selected} onSelect={setSelected} theme="light" eye={eye} placeLabel={label} />;
}

const all: Result[] = [];
function Perf() {
  const [n, setN] = useState(0), [file, setFile] = useState<string>();
  const gl = useMemo(() => {
    const g = document.createElement("canvas").getContext("webgl2"), x = g?.getExtension("WEBGL_debug_renderer_info");
    return g && x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : "unknown";
  }, []);
  const size = SIZES[n];
  if (!size) return (
    <main style={{ padding: 40 }} className="stack loose"><h1 className="h-page">Finished</h1>
      <table className="table"><thead><tr><th>Elements</th><th>95% of frames within</th><th>Longest frame</th><th>Draw calls</th></tr></thead>
        <tbody>{all.map((r) => <tr key={r.things}><td>{r.things}</td><td>{r.p95Ms} ms</td><td>{r.longestMs} ms</td><td>{r.drawCalls}</td></tr>)}</tbody></table>
      <p>The goal for 3000 elements: 33 ms or less, and no frame over 200 ms. Graphics: {gl}.</p><p>{file ? `The report was saved as ${file}` : "Saving…"}</p></main>
  );
  return (
    <div style={{ position: "relative", height: "100vh" }}>
      <Run key={n} size={size} done={(r) => {
        all.push(r);
        if (n + 1 === SIZES.length) void bridge.perfReport({ renderer: gl, window: [innerWidth, innerHeight], pixelRatio: devicePixelRatio, secondsPerRun: SECONDS, runs: all }).then(setFile);
        setN(n + 1);
      }} />
      <p className="banner" style={{ position: "absolute", left: 14, top: 14 }}>Performance test {n + 1} of {SIZES.length}: {size} elements. Please leave this window in front.</p>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Providers><Perf /></Providers>);
