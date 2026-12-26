// Early performance test, described in docs/PERFORMANCE-TEST.md.
import "@fontsource-variable/inter/wght.css";
import "../src/style.css";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { arrange } from "../src/layout";
import { World } from "../src/World";
import { nest } from "../src/nest";
import { generated, generatedWorld } from "./generate";

interface PerfBridge { perfMemory(): Promise<number>; perfReport(r: object): Promise<string> }
const bridge = window.infrarium as unknown as PerfBridge;
const short = new URLSearchParams(location.search).has("short");
const SECONDS = short ? 4 : 30, IDLE = short ? 1 : 5;

const RUNS = [
  { name: "S", size: 300, mode: "instanced" }, { name: "M", size: 3000, mode: "instanced" },
  { name: "L", size: 10000, mode: "instanced" }, { name: "M", size: 3000, mode: "instanced, many places" }, { name: "M", size: 3000, mode: "one mesh per block" },
] as const;

const at = (list: number[], q: number) => +(list[Math.min(list.length - 1, Math.floor(list.length * q))] ?? 0).toFixed(1);

/** The naive way, for comparison: one mesh for each block. */
function Meshes({ blocks }: { blocks: ReturnType<typeof arrange>["blocks"] }) {
  const [box, look] = useMemo(() => [new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: "#d9dde2" })], []);
  return blocks.map((b) => <mesh key={b.thing.id} geometry={box} material={look} position={[b.x + b.w / 2, 0.3 + b.h / 2, b.z + b.d / 2]} scale={[b.w, b.h, b.d]} />);
}

function Probe({ started, select, done }: { started: number; select(id: string): void; done(r: object): void }) {
  const { gl, camera, controls, invalidate } = useThree();
  const state = useMemo(() => ({ frames: [] as number[], first: 0, begin: 0, last: 0, phase: "wait", drawn: 0, calls: 0, zoom: 1, clicked: 0, click: 0 }), []);
  useEffect(() => invalidate(), [invalidate]);
  useFrame(() => {
    const now = performance.now(), s = state, cam = camera as THREE.OrthographicCamera;
    const c = controls as unknown as { target: THREE.Vector3; update(): void } | null;
    if (s.phase === "idle") return void s.drawn++;
    if (!c) return invalidate();
    if (s.phase === "wait") {
      // Two frames later, the first image is on the screen.
      if (!s.first) s.first = now;
      else {
        s.first = now - started;
        s.phase = "move";
        s.begin = s.last = now;
        s.zoom = cam.zoom;
      }
      return invalidate();
    }
    s.frames.push(now - s.last);
    s.last = now;
    s.calls = Math.max(s.calls, gl.info.render.calls);
    const t = (now - s.begin) / 1000 / SECONDS;
    if (s.clicked && !s.click) s.click = now - s.clicked;
    if (t > 0.5 && !s.clicked) {
      s.clicked = now;
      select("b7");
    }
    if (t >= 1) {
      s.phase = "idle";
      s.drawn = 0;
      setTimeout(async () => {
        const f = [...s.frames].sort((a, b) => a - b);
        done({ firstImageMs: Math.round(s.first), frames: f.length, medianMs: at(f, 0.5), p95Ms: at(f, 0.95), longestMs: at(f, 1), drawCalls: s.calls,
          triangles: gl.info.render.triangles, clickToSelectionMs: Math.round(s.click), idleFramesPerSecond: s.drawn / IDLE, memoryMB: Math.round(await bridge.perfMemory()) });
      }, IDLE * 1000);
      return;
    }
    // Overview, dive, turn, then back out.
    cam.zoom = s.zoom * (1 + 9 * Math.sin(Math.PI * t) ** 2);
    const turn = t * Math.PI * 4;
    cam.position.set(c.target.x + Math.sin(turn) * 1500, 1200, c.target.z + Math.cos(turn) * 1500);
    cam.updateProjectionMatrix();
    c.update();
    invalidate();
  }, -1);
  useLayoutEffect(() => {
    gl.info.autoReset = true;
  }, [gl]);
  return null;
}

function Run({ run, done }: { run: (typeof RUNS)[number]; done(r: Result): void }) {
  const [started] = useState(() => performance.now());
  const [selected, setSelected] = useState<string>();
  const layout = useMemo(() => (run.mode === "instanced, many places" ? nest(generatedWorld(run.size)) : arrange(generated(run.size))), [run]);
  const naive = run.mode === "one mesh per block";
  const shown = useMemo(() => (naive ? { ...layout, blocks: [] } : layout), [layout, naive]);
  return (
    <World layout={shown} view="3d" access={false} selected={selected} onSelect={setSelected} flow>
      {naive && <Meshes blocks={layout.blocks} />}
      <Probe started={started} select={setSelected} done={(r) => done({ blocks: run.size, links: layout.paths.length, mode: run.mode, ...(r as Omit<Result, "blocks" | "links" | "mode">) })} />
    </World>
  );
}

interface Result { links: number; blocks: number; mode: string; p95Ms: number; longestMs: number; drawCalls: number }
const all: Result[] = [];
function Perf() {
  const [n, setN] = useState(0);
  const [file, setFile] = useState<string>();
  const gl = useMemo(() => {
    const g = document.createElement("canvas").getContext("webgl2");
    const x = g?.getExtension("WEBGL_debug_renderer_info");
    return g && x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : "unknown";
  }, []);
  const run = RUNS[n];
  if (!run)
    return <main className="start"><h1>Finished</h1>
      <table><thead><tr><th>Blocks</th><th>Way of drawing</th><th>95% of frames within</th><th>Longest frame</th><th>Draw calls</th></tr></thead>
        <tbody>{all.map((r, i) => <tr key={i}><td>{r.blocks}</td><td>{r.mode}</td><td>{r.p95Ms} ms</td><td>{r.longestMs} ms</td><td>{r.drawCalls}</td></tr>)}</tbody></table>
      <p>The goal for 3000 blocks, instanced: 33 ms or less, and no frame over 200 ms. Graphics: {gl}.</p><p>{file ? `The report was saved as ${file}` : "Saving…"}</p></main>;
  return (
    <>
      <header><strong>Performance test {n + 1} of {RUNS.length}</strong><span>{run.size} blocks, {run.mode}. Please leave this window in front.</span></header>
      <Run key={n} run={run} done={(r) => {
        all.push(r);
        if (n + 1 === RUNS.length)
          void bridge.perfReport({ renderer: gl, window: [innerWidth, innerHeight], pixelRatio: devicePixelRatio, secondsPerRun: SECONDS, runs: all }).then(setFile);
        setN(n + 1);
      }} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Perf />);
