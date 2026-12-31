// The world: one continuous scene. Going into a place moves the camera and changes what is named, never the picture.
import { MapControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ArrowUpRight, ChevronRight, TriangleAlert, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { W } from "../words";
import { arrangeWorld, boundsOf, ROOT, route, THICK, UNIT, type Box, type WLink, type WorldLayout, type WPlace, type WThing } from "./layout";
import { groundMaterial, linkMaterial, objectMaterial, PLATE, plateMaterial, reachMaterial, readPalette, shadowMaterial, type Palette } from "./material";
import { block, HEIGHT, SHAPES, farShapeOf, shapeOf, type ShapeKind } from "./shapes";

export interface PlaceLabel { icon: LucideIcon; text?: string; alert?: string }
export interface Pin { at: string; key: string; body: ReactNode; className?: string; label: string; onClick?(): void }
/** What buttons and keys ask of the camera. */
export interface Eye { zoom(by: number): void; turn(by: number): void; reset(): void; show(id: string): void; /** The deepest place under a point of the window. Nothing when it is outside them all. */ at(x: number, y: number): string | undefined }

export interface WorldProps {
  places: WPlace[]; things: WThing[]; links: WLink[];
  /** The level one is in: its things are named, the rest steps back. */
  level: string; onLevel(id: string): void;
  selected?: string; onSelect(id: string | undefined): void;
  flat?: boolean; theme: string;
  /** Room taken by panels over the picture, in pixels. */
  inset?: { left?: number; right?: number; top?: number; bottom?: number };
  placeLabel(id: string): PlaceLabel; note?(id: string): string | undefined; /** A quiet sign beside the name of a thing */ mark?(id: string): { icon: LucideIcon; label: string } | undefined; pins?: Pin[]; lit?: string[]; eye?: Ref<Eye>;
}

const FOV = 26, TILT = 0.84, TURN = -0.62, reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => 1 - (1 - t) ** 3;

interface Model { layout: WorldLayout; chain: string[]; parent: Map<string, string>; inLevel(id: string): boolean; standIn(id: string): string | undefined }

function useModel(places: WPlace[], things: WThing[], links: WLink[], level: string): Model {
  const layout = useMemo(() => arrangeWorld(places, things, links), [places, things, links]);
  return useMemo(() => {
    const parent = new Map([...places.map((p) => [p.id, p.parent] as const), ...things.map((t) => [t.id, t.place] as const)]);
    const known = new Map<string, string[]>();
    const up = (id: string) => { let out = known.get(id); if (!out) { out = [id]; for (let c = parent.get(id); c !== undefined && !out.includes(c); c = parent.get(c)) out.push(c); known.set(id, out); } return out; };
    const chain = up(level);
    return {
      layout, chain, parent, inLevel: (id) => up(id).includes(level),
      /** What is named here in the place of id: itself, or the place that holds it. */
      standIn: (id) => { const u = up(id), i = u.indexOf(level); return i > 0 ? u[i - 1] : undefined; },
    };
  }, [layout, places, things, level]);
}

/* ---- Objects ---- */

interface Moving { lean: number; x: number; y: number; z: number; s: number; fade: number }
/** Below this width on the screen, in pixels, a thing is drawn with its simple shape. */
const SMALL = 34;

function Objects({ opened, kind, things, model, level, flat, onSelect, onEnter, onHover, palette }: { /** When the world was first drawn: what comes later grows out of the ground */ opened: number; kind: ShapeKind; things: WThing[]; model: Model; level: string; flat: boolean; palette: Palette; onSelect(id: string): void; onEnter(id: string): void; onHover(id?: string): void }) {
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([null, null]), shown = useRef<string[][]>([[], []]), state = useRef(new Map<string, Moving>()), invalidate = useThree((s) => s.invalidate);
  const n = Math.max(things.length, 1);
  // Two shapes, near and far. Each frame shares the things between them and leaves out what is off the screen.
  const geometries = useMemo(() => [shapeOf(kind), farShapeOf(kind)].map((shape) => { const g = shape.clone(); g.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); return g; }), [kind, n]);
  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries]);
  const material = useMemo(objectMaterial, []);
  useEffect(() => { for (const [k, u] of Object.entries(material.uniforms)) u.value = palette[k as keyof Palette]; invalidate(); }, [material, palette, invalidate]);
  const goals = useMemo(() => things.map((t): Moving => {
    const b = model.layout.things.get(t.id)!, here = model.standIn(t.id), away = !model.inLevel(t.id);
    return { lean: flat ? 1 : 0, x: b.x + UNIT / 2, y: b.y, z: b.z + UNIT / 2, s: 1, fade: away ? (t.place === ROOT ? 0.45 : 0.82) : here === t.id ? 0 : level === ROOT ? 0.12 : 0.28 };
  }), [things, model, flat, level]);
  useEffect(() => invalidate(), [goals, invalidate]);
  const tool = useMemo(() => ({ m: new THREE.Matrix4(), size: new THREE.Vector3(), view: new THREE.Matrix4(), frustum: new THREE.Frustum(), ball: new THREE.Sphere(new THREE.Vector3(), 1.8) }), []);
  useFrame(({ camera, size }, dt) => {
    const [near, far] = meshes.current;
    if (!near || !far) return;
    let moving = false;
    const { m, ball, frustum } = tool, k = reduced() ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 9), px = (UNIT * size.height) / (2 * Math.tan((FOV * Math.PI) / 360));
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(tool.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const lists: string[][] = [[], []];
    things.forEach((t, i) => {
      const g = goals[i]!;
      let c = state.current.get(t.id);
      if (!c) state.current.set(t.id, (c = { ...g, s: (t.change === "add" || performance.now() - opened > 600) && !reduced() ? 0.01 : 1 }));
      for (const a of ["lean", "x", "y", "z", "s", "fade"] as const) { const d = g[a] - c[a]; if (Math.abs(d) > 0.002) { c[a] += d * k; moving = true; } else c[a] = g[a]; }
      ball.center.set(c.x, c.y + 0.9, c.z);
      if (!frustum.intersectsSphere(ball)) return;
      const which = px / camera.position.distanceTo(ball.center) < SMALL ? 1 : 0, mesh = which ? far : near, at = lists[which]!.push(t.id) - 1;
      // Seen from above, things lean back to show their front: a roof says nothing.
      mesh.setMatrixAt(at, m.makeRotationX(-1.05 * c.lean).scale(tool.size.setScalar(c.s)).setPosition(c.x, c.y + 0.9 * c.lean, c.z + HEIGHT[kind] * 0.42 * c.lean));
      (mesh.geometry.attributes.look as THREE.InstancedBufferAttribute).setXYZ(at, c.fade, t.change ? { add: t.sure === "calculated" ? 4 : 1, remove: 2, edit: 3 }[t.change] : 0, t.tone === "danger" ? 2 : t.tone ? 1 : 0);
    });
    shown.current = lists;
    [near, far].forEach((mesh, i) => { mesh.count = lists[i]!.length; mesh.visible = mesh.count > 0; mesh.boundingSphere = null; mesh.instanceMatrix.needsUpdate = mesh.geometry.attributes.look!.needsUpdate = true; });
    if (moving) invalidate();
  });
  return geometries.map((geometry, i) => {
    const idOf = (at?: number) => (at === undefined ? undefined : shown.current[i]![at]);
    return (
      <instancedMesh key={`${i}:${n}`} ref={(o) => { meshes.current[i] = o; }} args={[geometry, material, n]} frustumCulled={false}
        onPointerMove={(e) => { e.stopPropagation(); const id = idOf(e.instanceId); onHover(id && (model.standIn(id) ?? id)); }} onPointerOut={() => onHover()}
        onClick={(e) => {
          const id = idOf(e.instanceId);
          if (!id || e.delta > 5) return;
          e.stopPropagation();
          const on = model.standIn(id);
          if (on && on !== id) onEnter(on); else onSelect(id);
        }} />
    );
  });
}

/** The last thing of its kind takes its drawing with it: nobody else would ask for a new picture. */
function Redraw({ on }: { on: readonly unknown[] }) { const invalidate = useThree((s) => s.invalidate); useEffect(() => invalidate(), [...on, invalidate]); return null; }

/* ---- Places ---- */

function Plates({ places, things, model, palette, hot, onEnter, onEmpty, onHover }: { places: WPlace[]; things: WThing[]; model: Model; palette: Palette; hot: string[]; onEnter(id: string): void; onEmpty(): void; onHover(id?: string): void }) {
  const mesh = useRef<THREE.InstancedMesh>(null), state = useRef(new Map<string, { at: THREE.Vector3; fade: number }>()), invalidate = useThree((s) => s.invalidate), n = Math.max(places.length, 1);
  const geometry = useMemo(() => {
    const g = block(PLATE, THICK, PLATE, 0, 0, 0, 0.7, 0, 6);
    g.setAttribute("size", new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    return g;
  }, [n]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(plateMaterial, []), m = useMemo(() => new THREE.Matrix4(), []), to = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => { for (const [k, u] of Object.entries(material.uniforms)) u.value = palette[k as keyof Palette]; invalidate(); }, [material, palette, invalidate]);
  /** Places where all there is does not exist yet. */
  const fresh = useMemo(() => { const out = new Map<string, boolean>(); for (const t of things) out.set(t.place, (out.get(t.place) ?? true) && t.change === "add"); return out; }, [things]);
  useEffect(() => invalidate(), [model, hot, fresh, invalidate]);
  useFrame((_, dt) => {
    if (!mesh.current) return;
    const k = reduced() ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 9), size = geometry.attributes.size as THREE.InstancedBufferAttribute, look = geometry.attributes.look as THREE.InstancedBufferAttribute;
    let moving = false;
    places.forEach((p, i) => {
      const b = model.layout.places.get(p.id)!, goal = model.inLevel(p.id) || model.chain.includes(p.id) ? 0 : 0.72;
      to.set(b.x + b.w / 2, b.y, b.z + b.d / 2);
      let c = state.current.get(p.id);
      if (!c) state.current.set(p.id, (c = { at: to.clone(), fade: goal }));
      if (Math.abs(goal - c.fade) > 0.004 || c.at.distanceTo(to) > 0.004) { c.fade += (goal - c.fade) * k; c.at.lerp(to, k); moving = true; } else { c.fade = goal; c.at.copy(to); }
      mesh.current!.setMatrixAt(i, m.makeTranslation(c.at));
      size.setXY(i, b.w, b.d); look.setXYZW(i, c.fade, hot.includes(p.id) ? 1 : 0, fresh.get(p.id) ? 1 : 0, b.depth % 3);
    });
    mesh.current.count = places.length;
    mesh.current.instanceMatrix.needsUpdate = size.needsUpdate = look.needsUpdate = true;
    if (moving) invalidate();
  });
  /** The plates are stretched while drawn, so the pointer is tested against their boxes. */
  const raycast = useCallback((ray: THREE.Raycaster, hits: THREE.Intersection[]) => {
    const box = new THREE.Box3(), point = new THREE.Vector3();
    if (mesh.current) places.forEach((p, i) => {
      const b = model.layout.places.get(p.id)!;
      box.min.set(b.x, b.y, b.z); box.max.set(b.x + b.w, b.y + THICK, b.z + b.d);
      if (ray.ray.intersectBox(box, point)) hits.push({ distance: ray.ray.origin.distanceTo(point), point: point.clone(), object: mesh.current!, instanceId: i });
    });
  }, [places, model]);
  return (
    <instancedMesh key={n} ref={mesh} args={[geometry, material, n]} frustumCulled={false} raycast={raycast}
      onPointerMove={(e) => { e.stopPropagation(); onHover(model.standIn(places[e.instanceId!]!.id)); }} onPointerOut={() => onHover()}
      onClick={(e) => { if (e.delta > 5) return; e.stopPropagation(); const { id } = places[e.instanceId!]!, on = model.standIn(id); if (on) onEnter(on); else if (!model.chain.includes(id)) onEnter(id); else onEmpty(); }} />
  );
}

function Shadows({ model, things, palette }: { model: Model; things: WThing[]; palette: Palette }) {
  const material = useMemo(shadowMaterial, []);
  material.uniforms.shadow!.value = palette.shadow;
  material.uniforms.force!.value = palette.bg.r < 0.2 ? 0.5 : 0.17;
  const mesh = useMemo(() => {
    const list = [
      ...[...model.layout.places.values()].map((b) => ({ x: b.x + b.w / 2 + 0.15, y: b.y + 0.012, z: b.z + b.d / 2 + 0.3, w: b.w, d: b.d, soft: b.depth ? 0.5 : 1.6, a: b.depth ? 0.6 : 1 })),
      ...things.map((t) => ({ t, b: model.layout.things.get(t.id)! })).map(({ t, b }) => ({ x: b.x + 1.08, y: b.y + 0.02, z: b.z + 1.14, w: 1.7, d: t.kind === "firewall" || t.kind === "app" || t.kind === "gateway" ? 0.8 : 1.6, soft: 0.42, a: model.inLevel(t.id) ? 1.5 : 0.3 })),
    ];
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), box = new Float32Array(list.length * 4), o = new THREE.InstancedMesh(g, material, Math.max(list.length, 1)), m = new THREE.Matrix4();
    list.forEach((s, i) => { box.set([s.w, s.d, s.soft, s.a], i * 4); o.setMatrixAt(i, m.makeScale(s.w + 2 * s.soft, 1, s.d + 2 * s.soft).setPosition(s.x, s.y, s.z)); });
    g.setAttribute("box", new THREE.InstancedBufferAttribute(box, 4));
    o.count = list.length; o.frustumCulled = false; o.raycast = () => {}; o.renderOrder = 1;
    return o;
  }, [model, things, material]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}

/* ---- Links ---- */

/** A flat ribbon with round corners and a head. */
function ribbon(points: [number, number][], y: number, width: number) {
  const curve: [number, number][] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), r = Math.min(0.7, la / 2, lc / 2);
    const p = [b[0] + ((a[0] - b[0]) * r) / (la || 1), b[1] + ((a[1] - b[1]) * r) / (la || 1)], q = [b[0] + ((c[0] - b[0]) * r) / (lc || 1), b[1] + ((c[1] - b[1]) * r) / (lc || 1)];
    for (let t = 0; t <= 6; t++) { const u = t / 6; curve.push([(1 - u) ** 2 * p[0]! + 2 * u * (1 - u) * b[0] + u * u * q[0]!, (1 - u) ** 2 * p[1]! + 2 * u * (1 - u) * b[1] + u * u * q[1]!]); }
  }
  const end = points.at(-1)!, before = curve.at(-1)!, len = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1, ux = (end[0] - before[0]) / len, uz = (end[1] - before[1]) / len, head = width * 3.4;
  curve.push([end[0] - ux * head * 0.9, end[1] - uz * head * 0.9]);
  const pos: number[] = [], along: number[] = [], index: number[] = [];
  let s = 0;
  curve.forEach((p, i) => {
    const a = curve[Math.max(0, i - 1)]!, b = curve[Math.min(curve.length - 1, i + 1)]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / l) * width / 2, nz = ((b[0] - a[0]) / l) * width / 2;
    if (i) s += Math.hypot(p[0] - curve[i - 1]![0], p[1] - curve[i - 1]![1]);
    pos.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz); along.push(s, s);
    if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
  });
  const k = pos.length / 3;
  pos.push(end[0], y, end[1], end[0] - ux * head - uz * head * 0.55, y, end[1] - uz * head + ux * head * 0.55, end[0] - ux * head + uz * head * 0.55, y, end[1] - uz * head - ux * head * 0.55);
  along.push(-1, -1, -1); index.push(k, k + 1, k + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("along", new THREE.Float32BufferAttribute(along, 1)); g.setIndex(index);
  return g;
}

interface Drawn { key: string; from: string; to: string; a: Box; b: Box; y: number; tone?: WLink["tone"]; flow?: number }

/** The links of this level: between things, or between the places that hold them. One line for all that go the same way. */
function linksHere(links: WLink[], model: Model): Drawn[] {
  const out = new Map<string, Drawn>();
  for (const l of links) {
    const from = model.standIn(l.from), to = model.standIn(l.to);
    // What a change would link is seen from above too, inside the place that holds it.
    if (from && from === to && l.tone === "plan") { const a = model.layout.things.get(l.from), b = model.layout.things.get(l.to), key = `${l.from}>${l.to}`; if (a && b) out.set(key, { key, from: l.from, to: l.to, a, b, y: Math.min(a.y, b.y) + 0.035, tone: l.tone }); continue; }
    if (!from || !to || from === to) continue;
    const key = `${from}>${to}`, a = model.layout.things.get(from) ?? model.layout.places.get(from), b = model.layout.things.get(to) ?? model.layout.places.get(to);
    const old = out.get(key), flow = (old?.flow ?? 0) + (l.flow ?? 0) || undefined;
    if (a && b && (!old || l.tone)) out.set(key, { key, from, to, a, b, y: Math.min(a.y, b.y) + 0.035, tone: l.tone, flow }); else if (old) old.flow = flow;
  }
  return [...out.values()];
}

function Links({ links, strong, weak, palette }: { links: Drawn[]; strong?: boolean; weak?: boolean; palette: Palette }) {
  const g = useMemo(() => {
    const all = links.map((l) => {
      const one = ribbon(route(l.a, l.b), l.y + (strong ? 0.01 : 0), strong || l.tone ? 0.12 : 0.085);
      return one.setAttribute("tone", new THREE.BufferAttribute(new Float32Array(one.attributes.position!.count).fill(l.tone ? { agent: 1, warn: 2, plan: 4, cut: 5 }[l.tone] : strong ? 3 : 0), 1));
    });
    const out = all.length ? mergeGeometries(all) : undefined;
    all.forEach((x) => x.dispose());
    return out;
  }, [links, strong]);
  useEffect(() => () => g?.dispose(), [g]);
  const material = useMemo(linkMaterial, []), u = material.uniforms, invalidate = useThree((s) => s.invalidate);
  useEffect(() => { for (const k of ["bg", "link", "agent", "warn", "ink", "danger"] as const) u[k]!.value = palette[k]; u.fade!.value = weak ? 0.65 : 0; invalidate(); }, [u, palette, weak, g, invalidate]);
  return g ? <mesh geometry={g} material={material} raycast={() => null} renderOrder={strong ? 3 : 2} /> : null;
}

const DOTS = 14, SPEED = 5;
/** What passes on the links. The more there is, the closer the dots. They stand still when the person asked for less motion. */
function Flow({ links, palette }: { links: Drawn[]; palette: Palette }) {
  const mesh = useRef<THREE.InstancedMesh>(null), invalidate = useThree((s) => s.invalidate), m = useMemo(() => new THREE.Matrix4(), []), clock = useRef(0);
  const g = useMemo(() => new THREE.SphereGeometry(0.19, 12, 8), []);
  useEffect(() => () => g.dispose(), [g]);
  const paths = useMemo(() => links.filter((l) => l.flow).map((l) => {
    const p = route(l.a, l.b), at = [0];
    for (let i = 1; i < p.length; i++) at.push(at[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
    return { p, at, y: l.y + 0.16, n: Math.max(1, Math.round(DOTS * Math.min(1, l.flow!))) };
  }), [links]);
  useEffect(() => invalidate(), [paths, invalidate]);
  useFrame((_, dt) => {
    if (!mesh.current) return;
    if (!reduced()) clock.current += Math.min(dt, 0.05) * SPEED;
    let k = 0;
    for (const { p, at, y, n } of paths) for (let i = 0; i < n; i++) {
      const long = at.at(-1)!, d = (clock.current + (i * long) / n) % long, j = Math.max(1, at.findIndex((x) => x >= d)), u = (d - at[j - 1]!) / (at[j]! - at[j - 1]! || 1), size = Math.min(1, d / 0.8, (long - d) / 0.8);
      mesh.current.setMatrixAt(k++, m.makeScale(size, size, size).setPosition(p[j - 1]![0] + (p[j]![0] - p[j - 1]![0]) * u, y, p[j - 1]![1] + (p[j]![1] - p[j - 1]![1]) * u));
    }
    mesh.current.count = k;
    mesh.current.instanceMatrix.needsUpdate = true;
    if (k && !reduced()) invalidate();
  });
  const n = Math.max(1, links.length * DOTS);
  return <instancedMesh key={n} ref={mesh} args={[g, undefined, n]} frustumCulled={false} raycast={() => null} renderOrder={4}><meshBasicMaterial color={palette.data} toneMapped={false} /></instancedMesh>;
}

/* ---- The camera ---- */

const from = (turn: number, tilt: number) => new THREE.Vector3(Math.sin(turn) * Math.sin(tilt), Math.cos(tilt), Math.cos(turn) * Math.sin(tilt));

function Camera({ model, level, onLevel, flat, inset: asked, eye, tall }: { model: Model; level: string; onLevel(id: string): void; flat: boolean; inset: Required<NonNullable<WorldProps["inset"]>>; eye?: Ref<Eye>; tall(b: Box): number }) {
  const controls = useRef<ComponentRef<typeof MapControls>>(null), { camera, size, gl, invalidate } = useThree(), cam = camera as THREE.PerspectiveCamera;
  const fly = useRef<{ t: number; long: number; a: number[]; b: number[]; then?(): void }>(undefined), now = useRef<number[]>([0, 0, 0, 60, TURN, TILT, 0, 0]), byHand = useRef<string>(undefined), left = useRef(-1e9);
  // On a narrow stage, the room left beside what lies over it would make the world too small to read.
  const wide = size.width - asked.left - asked.right > 560, inset = { ...asked, left: wide ? asked.left : 0, right: wide ? asked.right : 0 };
  const free = { w: Math.max(200, size.width - inset.left - inset.right - 90), h: Math.max(160, size.height - inset.top - inset.bottom - 90) };

  /** Where to look and how far to stand to see all of b. The whole world is framed by what stands in it, not by the ground between. */
  const frame = useCallback((b: Box, turn: number, tilt: number) => {
    const d = from(turn, tilt), right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(), up = new THREE.Vector3().crossVectors(d, right), t = Math.tan((FOV * Math.PI) / 360);
    const L = model.layout, whole = b.w === boundsOf(L, ROOT).w && L.places.size > 0, list = whole ? [...L.places.values(), ...L.things.values()].filter((x) => !x.depth) : [b];
    const points = list.flatMap((x) => [0, x.w].flatMap((i) => [0, x.d].flatMap((j) => [0, tall(x)].map((h) => new THREE.Vector3(x.x + i, x.y + h, x.z + j)))));
    const at = new THREE.Vector3(b.x + b.w / 2, b.y + 0.5, b.z + b.d / 2);
    if (whole) {
      const u = points.map((p) => p.clone().sub(at).dot(right)), v = points.map((p) => p.clone().sub(at).dot(up)), mid = (l: number[]) => (Math.min(...l) + Math.max(...l)) / 2;
      at.addScaledVector(right, mid(u)).addScaledVector(new THREE.Vector3(-Math.sin(turn), 0, -Math.cos(turn)), mid(v) / Math.cos(tilt));
    }
    let r = 9;
    for (const q of points) { const p = q.sub(at), toward = p.dot(d); r = Math.max(r, toward + Math.abs(p.dot(right)) / (t * (free.w / size.height)), toward + Math.abs(p.dot(up)) / (t * (free.h / size.height))); }
    return { at, r };
  }, [free.w, free.h, size.height, tall, model.layout]);
  const distance = useCallback((b: Box, turn: number, tilt: number) => frame(b, turn, tilt).r, [frame]);
  // As far as the whole world needs, however big it is.
  const far = useMemo(() => Math.max(170, 1.4 * frame(boundsOf(model.layout, ROOT), TURN, TILT).r), [frame, model.layout]);
  useEffect(() => { cam.far = far * 4; cam.near = Math.max(1, far / 400); cam.updateProjectionMatrix(); invalidate(); }, [cam, far, invalidate]);

  const apply = useCallback(() => {
    const [x, y, z, r, turn, tilt, ox, oy] = now.current as [number, number, number, number, number, number, number, number], target = new THREE.Vector3(x, y, z);
    cam.position.copy(target).addScaledVector(from(turn, tilt), r);
    cam.setViewOffset(size.width, size.height, ox, oy, size.width, size.height);
    if (controls.current) { controls.current.target.copy(target); controls.current.update(); } else cam.lookAt(target);
  }, [cam, size]);

  /** Takes note of where the person's own moves have left the camera. */
  const read = useCallback(() => {
    const c = controls.current;
    if (!c || fly.current) return;
    const s = new THREE.Spherical().setFromVector3(cam.position.clone().sub(c.target));
    now.current = [c.target.x, c.target.y, c.target.z, s.radius, s.theta, s.phi, now.current[6]!, now.current[7]!];
  }, [cam]);

  const go = useCallback((to: Partial<{ box: Box; r: number; turn: number; tilt: number }>, quick?: boolean) => {
    read();
    const a = [...now.current], b = [...a];
    if (to.turn !== undefined) b[4] = to.turn;
    if (to.tilt !== undefined) b[5] = to.tilt;
    while (b[4]! - a[4]! > Math.PI) b[4]! -= 2 * Math.PI;
    while (a[4]! - b[4]! > Math.PI) b[4]! += 2 * Math.PI;
    if (to.box) { const f = frame(to.box, b[4]!, b[5]!); [b[0], b[1], b[2], b[3]] = [f.at.x, f.at.y, f.at.z, f.r]; }
    if (to.r !== undefined) b[3] = to.r;
    b[6] = (inset.right - inset.left) / 2; b[7] = (inset.bottom - inset.top) / 2;
    if (quick || reduced()) { now.current = b; fly.current = undefined; apply(); } else fly.current = { t: 0, long: Math.min(0.85, 0.42 + Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) / 90), a, b };
    invalidate();
  }, [read, frame, apply, inset.left, inset.right, inset.top, inset.bottom, invalidate]);

  const started = useRef(false), wasFlat = useRef(flat), last = useRef(""), box = boundsOf(model.layout, level);
  const shape = `${level}|${flat}|${box.x},${box.z},${box.w},${box.d}|${inset.left},${inset.right},${inset.top},${inset.bottom}|${size.width}x${size.height}`;
  useLayoutEffect(() => {
    if (last.current === shape) return;
    last.current = shape;
    // The level followed the person's own zoom: the picture is already right.
    if (byHand.current === level && started.current) { byHand.current = undefined; left.current = performance.now(); return; }
    // Leaving a level closes its panel, and the picture grows: that must not take the camera back from the person.
    if (performance.now() - left.current < 400) { read(); apply(); invalidate(); return; }
    byHand.current = undefined;
    const turn = flat ? 0 : started.current && !wasFlat.current ? undefined : TURN;
    wasFlat.current = flat;
    go({ box, tilt: flat ? 0.001 : TILT, turn }, !started.current);
    started.current = true;
  }, [shape]); // eslint-disable-line

  useFrame((_, dt) => {
    const f = fly.current;
    if (!f) return;
    // The first frame counts the time spent idle before it.
    f.t = Math.min(1, f.t + (f.t ? Math.min(dt, 0.1) : 0.016) / f.long);
    const k = ease(f.t);
    now.current = f.a.map((v, i) => (i === 3 ? Math.exp(Math.log(v) + (Math.log(f.b[3]!) - Math.log(v)) * k) : v + (f.b[i]! - v) * k));
    apply();
    if (f.t === 1) { fly.current = undefined; f.then?.(); }
    invalidate();
  }, -1);

  /** Zooming into a place enters it, zooming out leaves it. */
  const follow = () => {
    const c = controls.current;
    if (!c || fly.current || !started.current) return;
    const r = cam.position.distanceTo(c.target), s = new THREE.Spherical().setFromVector3(cam.position.clone().sub(c.target));
    let best = ROOT, depth = -1;
    const whole = distance(boundsOf(model.layout, level), s.theta, s.phi);
    for (const [id, b] of model.layout.places) {
      const inside = c.target.x > b.x && c.target.x < b.x + b.w && c.target.z > b.z && c.target.z < b.z + b.d;
      if (inside && b.depth > depth && r < (model.chain.includes(id) ? distance(b, s.theta, s.phi) * 1.5 : Math.min(distance(b, s.theta, s.phi) * 1.12, whole * 0.82))) { best = id; depth = b.depth; }
    }
    if (best !== level) { byHand.current = best; onLevel(best); }
  };

  // The controls let go of the pointer whenever these change. One that changes between press and release leaves them
  // waiting for a release for ever, deaf to the wheel. So they never change.
  const latest = useRef(follow);
  latest.current = follow;
  const onChange = useCallback(() => latest.current(), []);
  /** The person's hand always wins over a flight. */
  const onStart = useCallback(() => { fly.current = undefined; }, []);

  useImperativeHandle(eye, () => ({
    zoom: (by) => { const r = controls.current ? cam.position.distanceTo(controls.current.target) : 40; go({ r: Math.min(far, Math.max(7, r / by)) }); if (fly.current) fly.current.then = latest.current; else latest.current(); },
    turn: (by) => { const s = new THREE.Spherical().setFromVector3(cam.position.clone().sub(controls.current!.target)); go({ turn: s.theta + by }); },
    reset: () => go({ box, tilt: flat ? 0.001 : TILT, turn: flat ? 0 : TURN }),
    at: (x, y) => {
      const r = gl.domElement.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return undefined;
      cam.updateMatrixWorld();
      const ray = new THREE.Raycaster(), hit = new THREE.Vector3(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0));
      ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), cam);
      let best: string | undefined, depth = -1;
      for (const [id, b] of model.layout.places) {
        ground.constant = -b.y;
        if (b.depth > depth && ray.ray.intersectPlane(ground, hit) && hit.x > b.x && hit.x < b.x + b.w && hit.z > b.z && hit.z < b.z + b.d) { best = id; depth = b.depth; }
      }
      return best;
    },
    show: (id) => { const b = boundsOf(model.layout, id); go({ box: { ...b, x: b.x - 3, z: b.z - 3, w: b.w + 6, d: b.d + 6 } }); },
  }));

  return <MapControls ref={controls} makeDefault enableDamping dampingFactor={0.16} zoomToCursor enableRotate={!flat} minPolarAngle={flat ? 0 : 0.15} maxPolarAngle={1.3} minDistance={7} maxDistance={far} zoomSpeed={1.1} onChange={onChange} onStart={onStart} />;
}

/* ---- Names over the picture ---- */

interface Anchor { id: string; at: THREE.Vector3; under?: number; box?: Box; above?: boolean; side?: number; rank: number }

function Projector({ anchors, nodes, flat }: { flat: boolean; anchors: Anchor[]; nodes: React.RefObject<Map<string, HTMLElement>> }) {
  const invalidate = useThree((s) => s.invalidate), sizes = useRef(new Map<string, [number, number]>()), v = useMemo(() => new THREE.Vector3(), []);
  useLayoutEffect(() => { sizes.current.clear(); for (const [id, el] of nodes.current) sizes.current.set(id, [el.offsetWidth, el.offsetHeight]); invalidate(); }, [anchors, nodes, invalidate]);
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const taken: number[][] = [], cam = camera as THREE.PerspectiveCamera;
    const at = (p: THREE.Vector3) => { v.copy(p).project(camera); return [((v.x + 1) * size.width) / 2, ((1 - v.y) * size.height) / 2, v.z] as const; };
    for (const a of anchors) {
      const el = nodes.current.get(a.id), [w, h] = sizes.current.get(a.id) ?? [80, 24];
      if (!el) continue;
      let [x, y, z] = at(a.at);
      const px = size.height / (2 * Math.tan((FOV * Math.PI) / 360) * cam.position.distanceTo(a.at));
      if (a.box) { // under the corner of the plate that is the lowest on the screen
        const b = a.box; let low = -1e9;
        for (const cx of [b.x, b.x + b.w]) for (const cz of [b.z, b.z + b.d]) { const p = at(new THREE.Vector3(cx, b.y, cz)); if (p[1] > low) { low = p[1]; x = p[0]; } }
        const c = at(new THREE.Vector3(b.x + b.w / 2, b.y, b.z + b.d / 2)); x = flat ? c[0] : x * 0.55 + c[0] * 0.45; y = flat ? low : low - (low - c[1]) * 0.28 + h * 0.62;
      } else if (a.side) x += a.side * (w / 2 + 4); else y += a.above ? -h / 2 - 8 : px * (a.under ?? 1) + h / 2;
      if (a.side) x = Math.min(size.width - w / 2 - 8, Math.max(w / 2 + 8, x)); // a neighbour stays readable at the edge
      let left = x - w / 2, top = y - h / 2;
      const clash = () => taken.some(([l, t, r, b]) => left < r! + 3 && l! < left + w + 3 && top < b! + 2 && t! < top + h + 2);
      for (const dy of [0, 14, -14, 28, -28, 44]) { top = y - h / 2 + dy; if (!clash()) break; }
      const off = z > 1 || x < -40 || y < -20 || x > size.width + 40 || y > size.height + 20 || (clash() && a.rank > 0);
      el.toggleAttribute("data-off", off);
      if (off) continue;
      taken.push([left, top, left + w, top + h]);
      el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }
  });
  return null;
}

/* ---- All together ---- */

/** Dashed means estimated, unbroken means certain. */
function Ring({ box, color, y = 0.03, dashed }: { box?: Box; color: THREE.Color; y?: number; dashed?: boolean }) {
  const g = useMemo(() => {
    if (dashed) { const n = 14, all = Array.from({ length: n }, (_, i) => new THREE.RingGeometry(1.23, 1.32, 5, 1, (i * 2 * Math.PI) / n, (1.15 * Math.PI) / n)), out = mergeGeometries(all); all.forEach((x) => x.dispose()); return out.rotateX(-Math.PI / 2); }
    return new THREE.RingGeometry(1.245, 1.32, 64).rotateX(-Math.PI / 2);
  }, [dashed]);
  useEffect(() => () => g.dispose(), [g]);
  return box ? <mesh geometry={g} position={[box.x + 1, box.y + y, box.z + 1]} raycast={() => null} renderOrder={3}><meshBasicMaterial color={color} toneMapped={false} /></mesh> : null;
}

/** Everything a command of unknown effect could reach. */
function Reach({ box, color }: { box: Box; color: THREE.Color }) {
  const g = useMemo(() => new THREE.CircleGeometry(2.05, 48).rotateX(-Math.PI / 2), []), material = useMemo(reachMaterial, []);
  material.uniforms.ink!.value = color;
  useEffect(() => () => { g.dispose(); material.dispose(); }, [g, material]);
  return <mesh geometry={g} material={material} position={[box.x + 1, box.y + 0.028, box.z + 1]} raycast={() => null} renderOrder={2} />;
}

/** Whether this computer can draw the world. Without it, offer the list. */
export const canDraw = (() => { let known: boolean | undefined; return () => (known ??= (() => { try { const gl = document.createElement("canvas").getContext("webgl2"); gl?.getExtension("WEBGL_lose_context")?.loseContext(); return !!gl; } catch { return false; } })()); })();

const NONE: string[] = [];
export function World(props: WorldProps) {
  return canDraw() ? <Scene {...props} /> : <div className="world" style={{ display: "grid", placeItems: "center" }}><p>{W.noWorld}</p></div>;
}

function Scene({ places, things, links, level, onLevel, selected, onSelect, flat = false, theme, inset = {}, placeLabel, note, mark, pins = [], lit = NONE, eye }: WorldProps) {
  const model = useModel(places, things, links, level), opened = useRef(performance.now());
  const [hover, setHover] = useState<string>(), [palette, setPalette] = useState(readPalette), nodes = useRef(new Map<string, HTMLElement>());
  useLayoutEffect(() => setPalette(readPalette()), [theme]);
  useEffect(() => setHover(undefined), [level, lit]);
  const byKind = useMemo(() => SHAPES.map((k) => [k, things.filter((t) => t.kind === k)] as const).filter(([, l]) => l.length), [things]);
  const kinds = useMemo(() => new Map(things.map((t) => [t.id, t])), [things]);
  
  const root = useRef<HTMLDivElement>(null);
  // The wheel zooms wherever the pointer is: on a name, and on what floats over the world in the same holder, unless that scrolls.
  useEffect(() => {
    const holder = root.current?.parentElement, canvas = root.current?.querySelector("canvas");
    if (!holder || !canvas) return;
    const wheel = (e: WheelEvent) => {
      if (canvas.parentElement!.contains(e.target as Node)) return;
      for (let el = e.target as Element | null; el && el !== holder; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
      e.preventDefault();
      canvas.dispatchEvent(new WheelEvent("wheel", e));
    };
    holder.addEventListener("wheel", wheel, { passive: false });
    return () => holder.removeEventListener("wheel", wheel);
  }, []);
  const material = useMemo(groundMaterial, []);
  material.uniforms.bg!.value = palette.bg; material.uniforms.dot!.value = palette.dot;
  const tall = useCallback((b: Box) => (b.w > 40 ? 0.5 : 2.2), []);

  const hereThings = things.filter((t) => t.place === level), herePlaces = places.filter((p) => p.parent === level);
  // Where links leave this level: the neighbour's name, at the edge.
  const exits = useMemo(() => {
    const out = new Map<string, { id: string; name: string; to: "to" | "from"; at: { x: number; z: number; y: number }; on: Map<string, WLink["tone"]>; warn: boolean; cut: boolean }>();
    if (level === ROOT) return out;
    const mine = model.layout.places.get(level);
    if (!mine) return out;
    for (const l of links) {
      const a = model.inLevel(l.from), b = model.inLevel(l.to);
      if (a === b) continue;
      const other = a ? l.to : l.from, t = kinds.get(other), up = model.parent.get(level)!;
      // The neighbour as it is named one level up.
      let id = other; while (model.parent.get(id) !== undefined && model.parent.get(id) !== up && !model.chain.includes(model.parent.get(id)!)) id = model.parent.get(id)!;
      const name = places.find((p) => p.id === id)?.name ?? t?.name;
      if (!name) continue;
      const key = `${a ? "to" : "from"}:${id}`, on = model.standIn(a ? l.from : l.to), e = out.get(key) ?? { id, name, to: a ? "to" : "from", at: { x: a ? mine.x + mine.w : mine.x, z: 0, y: mine.y }, on: new Map<string, WLink["tone"]>(), warn: false, cut: false };
      if (on) e.on.set(on, l.tone ?? e.on.get(on));
      e.warn ||= l.tone === "warn"; e.cut ||= l.tone === "cut";
      out.set(key, e);
    }
    for (const side of ["to", "from"]) { const l = [...out.values()].filter((e) => e.to === side); l.forEach((e, i) => { e.at.z = mine.z + mine.d / 2 + (i - (l.length - 1) / 2) * 1.8; }); }
    return out;
  }, [links, model, level, places, kinds]);

  const drawn = useMemo(() => [...linksHere(links, model), ...[...exits].flatMap(([k, e]) => [...e.on].map(([id, tone]): Drawn => {
    const b = model.layout.things.get(id) ?? model.layout.places.get(id)!, edge: Box = { ...e.at, w: 0, d: 0, depth: 0 }, out = e.to === "to";
    return { key: `${k}>${id}`, from: out ? id : `exit:${k}`, to: out ? `exit:${k}` : id, a: out ? b : edge, b: out ? edge : b, y: e.at.y + THICK + 0.035, tone, flow: links.find((l) => (out ? l.from : l.to) === id && l.flow && !model.inLevel(out ? l.to : l.from))?.flow };
  }))], [links, model, exits]);
  const near = hover ?? selected, linked = useMemo(() => new Set(drawn.filter((l) => l.from === near || l.to === near).flatMap((l) => [l.from, l.to])), [drawn, near]);
  const touched = useMemo(() => drawn.filter((l) => l.from === near || l.to === near), [drawn, near]);
  const hot = useMemo(() => [...(hover ? [hover] : []), ...lit], [hover, lit]);
  const pinAt = (id: string) => model.standIn(id);
  const anchors = useMemo<Anchor[]>(() => {
    const out: Anchor[] = [], L = model.layout;
    const mid = (b: Box, y: number) => new THREE.Vector3(b.x + b.w / 2, b.y + y, b.z + b.d / 2);
    pins.forEach((p) => { const on = pinAt(p.at), b = on && (L.things.get(on) ?? L.places.get(on)); if (b) out.push({ id: `pin:${p.key}`, at: mid(b, L.things.has(on!) ? HEIGHT[kinds.get(on!)!.kind] : 2.1), above: true, rank: 0 }); });
    hereThings.filter((t) => t.id === selected).concat(hereThings.filter((t) => t.id !== selected)).forEach((t) => out.push({ id: t.id, at: mid(L.things.get(t.id)!, 0), under: t.kind === "internet" ? 0.8 : 1.12, rank: t.id === selected ? 0 : 1 }));
    herePlaces.forEach((p) => out.push({ id: p.id, at: mid(L.places.get(p.id)!, 0), box: L.places.get(p.id), rank: 0 }));
    const b = L.places.get(level);
    if (b) for (const [k, e] of exits) out.push({ id: `exit:${k}`, at: new THREE.Vector3(e.at.x, e.at.y + THICK, e.at.z), side: e.to === "from" ? -1 : 1, rank: 2 });
    return out;
  }, [model, pins, things, places, level, selected, exits, theme]); // eslint-disable-line
  const node = (id: string) => (el: HTMLElement | null) => { if (el) nodes.current.set(id, el); else nodes.current.delete(id); };
  const change = { add: "new", remove: "gone", edit: "" };

  return (
    <div className="world" ref={root} style={{ cursor: hover ? "pointer" : undefined }}>
      <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ fov: FOV, near: 1, far: 600, position: [30, 40, 30] }} gl={{ antialias: true, powerPreference: "high-performance" }} aria-hidden
        onPointerMissed={(e) => e.type === "click" && onSelect(undefined)}>
        <Camera model={model} level={level} onLevel={onLevel} flat={flat} eye={eye} tall={tall} inset={{ left: 0, right: 0, top: 0, bottom: 0, ...inset }} />
        <mesh rotation-x={-Math.PI / 2} position={[20, -0.02, 0]} material={material} raycast={() => null}><planeGeometry args={[6000, 6000]} /></mesh>
        <Shadows model={model} things={things} palette={palette} />
        <Plates places={places} things={things} model={model} palette={palette} hot={hot} onEnter={onLevel} onEmpty={() => onSelect(undefined)} onHover={setHover} />
        {drawn.some((l) => l.flow) && <Flow links={drawn} palette={palette} />}
        <Links links={drawn} palette={palette} weak={!!near && kinds.has(near)} />
        {!!touched.length && <Links links={touched} palette={palette} strong />}
        {byKind.map(([k, list]) => <Objects key={k} opened={opened.current} kind={k} things={list} model={model} level={level} flat={flat} palette={palette} onSelect={onSelect} onEnter={onLevel} onHover={setHover} />)}
        <Ring box={selected && hereThings.some((t) => t.id === selected) ? model.layout.things.get(selected) : undefined} color={palette.ink} />
        {lit.filter((id) => hereThings.some((t) => t.id === id)).map((id) => <Ring key={id} box={model.layout.things.get(id)} color={palette.agent} y={0.034} />)}
        {hereThings.filter((t) => t.tone && t.sure !== "unknown" && t.id !== selected).map((t) => <Ring key={t.id} box={model.layout.things.get(t.id)} color={t.tone === "danger" ? palette.danger : palette.warn} />)}
        {hereThings.filter((t) => t.sure && t.change !== "remove").map((t) => t.sure === "unknown" ? <Reach key={`sure:${t.id}`} box={model.layout.things.get(t.id)!} color={palette.ink} /> : <Ring key={`sure:${t.id}`} box={model.layout.things.get(t.id)} color={palette.agent} y={0.036} dashed={t.sure === "estimated"} />)}
        <Redraw on={[places, things, links]} />
        <Projector flat={flat} anchors={anchors} nodes={nodes} />
      </Canvas>
      <div className="labels">
        {herePlaces.map((p) => { const l = placeLabel(p.id); return (
          <button key={p.id} ref={node(p.id)} type="button" className="tag place" data-hover={hover === p.id || undefined} aria-label={W.enter(p.name)} onClick={() => onLevel(p.id)} onPointerEnter={() => setHover(p.id)} onPointerLeave={() => setHover(undefined)}>
            <l.icon aria-hidden /><span>{p.name}</span>{l.alert && <TriangleAlert aria-label={l.alert} color="var(--warn)" />}{l.text && <small>{l.text}</small>}<ChevronRight aria-hidden />
          </button>); })}
        {hereThings.map((t) => { const n = note?.(t.id), m = mark?.(t.id); return (
          <button key={t.id} ref={node(t.id)} type="button" className={`tag ${t.change ? change[t.change] : t.tone ? "warn" : ""}`} aria-pressed={selected === t.id} data-hover={hover === t.id || (linked.has(t.id) && near !== t.id) || undefined} onClick={() => onSelect(t.id)} onPointerEnter={() => setHover(t.id)} onPointerLeave={() => setHover(undefined)}>
            {t.tone && <TriangleAlert aria-hidden />}{t.name}{m && <m.icon aria-label={m.label} style={{ opacity: 0.55, width: 12 }} />}{n && <small>{n}</small>}
          </button>); })}
        {[...exits].map(([k, e]) => <button key={k} ref={node(`exit:${k}`)} type="button" className={`tag exit ${e.cut ? "gone" : e.warn ? "warn" : ""}`} onClick={() => places.some((p) => p.id === e.id) ? onLevel(e.id) : onLevel(model.parent.get(e.id) ?? ROOT)}>{W[e.to]} {e.name}{e.cut && <small>{W.cut}</small>}<ArrowUpRight aria-hidden /></button>)}
        {pins.filter((p) => pinAt(p.at)).map((p) => <button key={p.key} ref={node(`pin:${p.key}`)} type="button" className={`pin ${p.className ?? ""}`} aria-label={p.label} onClick={p.onClick}>{p.body}</button>)}
      </div>
    </div>
  );
}
