import { MapControls, OrthographicCamera } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import * as THREE from "three";
import { titles, type Block, type Layout, type Path, type Zone } from "./layout";

export const COLOR = { ink: "#1B1F24", grey: "#8A929C", line: "#C5CAD0", blue: "#1D4ED8", orange: "#B04A08" };

export type View = "3d" | "2d";

/** Neutral signs, one for each kind of thing, the same for every provider. */
const GLYPH: Record<string, number> = { compute: 1, database: 2, storage: 3, balancer: 4, gateway: 5, network: 6, identity: 7, policy: 7, zone: 8 };

/** What a change does, in a sign as well as a color. */
export const SIGN: Record<string, string> = { create: "+ ", update: "~ ", replace: "± ", delete: "− " };

const boxVertex = /* glsl */ `
  attribute vec3 fill; attribute vec3 edge; attribute float dashed; attribute float solid; attribute float glyph;
  varying vec3 vAt; varying vec3 vSize; varying vec3 vFace; varying vec3 vFill; varying vec3 vEdge; varying float vDashed; varying float vSolid; varying float vGlyph;
  void main() {
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vAt = (position + 0.5) * vSize;
    vFace = normal; vFill = fill; vEdge = edge; vDashed = dashed; vSolid = solid; vGlyph = glyph;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

// Edges are drawn in the shader, so thousands of boxes stay one draw call.
const boxFragment = /* glsl */ `
  varying vec3 vAt; varying vec3 vSize; varying vec3 vFace; varying vec3 vFill; varying vec3 vEdge; varying float vDashed; varying float vSolid; varying float vGlyph;
  float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return max(d.x, d.y); }
  float ring(vec2 p, float r) { return abs(length(p) - r); }
  // How far p is from the drawing of a sign that fits in a square of side 1.
  float sign_(vec2 p, float g) {
    if (g < 1.5) { // server: a rack
      float d = abs(box(p, vec2(0.36, 0.4)));
      return min(d, min(box(p - vec2(0.0, 0.13), vec2(0.36, 0.0)), box(p + vec2(0.0, 0.13), vec2(0.36, 0.0))));
    }
    if (g < 2.5) { // database: a cylinder
      vec2 s = vec2(1.0, 2.4);
      float top = ring((p + vec2(0.0, 0.27)) * s, 0.34) / 1.6;
      float low = p.y > 0.0 ? min(p.y > 0.27 ? ring((p - vec2(0.0, 0.27)) * s, 0.34) / 1.6 : 1.0, ring((p - vec2(0.0, 0.0)) * s, 0.34) / 1.6) : 1.0;
      return min(min(top, low), abs(p.y) < 0.27 ? abs(abs(p.x) - 0.34) : 1.0);
    }
    if (g < 3.5) // storage: a box with a lid
      return min(abs(box(p, vec2(0.38, 0.32))), min(box(p + vec2(0.0, 0.12), vec2(0.38, 0.0)), box(p - vec2(0.0, 0.02), vec2(0.1, 0.0))));
    if (g < 4.5) { // balancer: one way in, two ways out
      float d = min(ring(p + vec2(0.3, 0.0), 0.09), min(ring(p - vec2(0.3, 0.26), 0.09), ring(p - vec2(0.3, -0.26), 0.09)));
      vec2 q = vec2(p.x, abs(p.y));
      return min(d, p.x > -0.2 && p.x < 0.22 ? abs(q.y - (q.x + 0.2) * 0.55) * 0.88 : 1.0);
    }
    if (g < 5.5) { // gateway: an arrow through a door
      float d = p.x > 0.0 ? abs(box(p, vec2(0.36, 0.4))) : 1.0;
      d = min(d, box(p + vec2(0.1, 0.0), vec2(0.28, 0.0)));
      return min(d, p.x > 0.02 && p.x < 0.18 ? abs(abs(p.y) + p.x - 0.18) * 0.7 : 1.0);
    }
    if (g < 6.5) // network: a globe
      return min(min(ring(p, 0.4), length(p) < 0.4 ? min(abs(p.x), abs(p.y)) : 1.0), ring(p * vec2(2.1, 1.0), 0.4) / 1.5);
    if (g < 7.5) // identity: a lock
      return min(abs(box(p - vec2(0.0, 0.14), vec2(0.3, 0.24))), p.y < -0.1 ? ring(p + vec2(0.0, 0.1), 0.2) : 1.0);
    return min(abs(box(p, vec2(0.44, 0.4))), min(abs(box(p + vec2(0.17, 0.12), vec2(0.13, 0.13))), abs(box(p - vec2(0.17, 0.1), vec2(0.13, 0.16))))); // a place: things inside
  }
  float near(float at, float size) { float w = max(fwidth(at), 1e-5); return min(at, size - at) / w; }
  void main() {
    vec3 n = abs(vFace);
    float shade = n.y > 0.5 ? 1.0 : (n.x > 0.5 ? 0.85 : 0.92);
    vec2 p = n.y > 0.5 ? vAt.xz : (n.x > 0.5 ? vAt.zy : vAt.xy);
    vec2 s = n.y > 0.5 ? vSize.xz : (n.x > 0.5 ? vSize.zy : vSize.xy);
    vec2 e = vec2(near(p.x, s.x), near(p.y, s.y));
    float along = e.x < e.y ? p.y : p.x;
    float line = 1.0 - smoothstep(0.9, 1.7, min(e.x, e.y));
    if (vDashed > 0.5 && fract(along * 1.8) > 0.55) line = 0.0;
    if (vSolid < 0.5 && n.y < 0.5) line = 0.0; // zones are thin plates
    vec3 body = vFill * mix(1.0, shade, vSolid);
    if (vGlyph > 0.5 && n.y > 0.5) {
      vec2 at = (p - s * 0.5) / 1.5;
      float d = max(sign_(at, vGlyph), 0.0), w = max(fwidth(at.x) + fwidth(at.y), 1e-5) * 0.5;
      line = max(line, (1.0 - smoothstep(0.022, 0.022 + 1.4 * w, d)) * (abs(at.x) < 0.6 && abs(at.y) < 0.6 ? 0.8 : 0.0));
    }
    gl_FragColor = vec4(mix(body, vEdge, line), 1.0);
    #include <colorspace_fragment>
  }`;

const lineVertex = /* glsl */ `
  attribute vec3 edge; attribute vec2 size; attribute float dash;
  varying vec2 vAt; varying vec2 vSize; varying vec3 vEdge; varying float vDash;
  void main() {
    vAt = vec2(position.x + 0.5, position.z + 0.5) * size; vSize = size; vEdge = edge; vDash = dash;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const lineFragment = /* glsl */ `
  uniform float time;
  varying vec2 vAt; varying vec2 vSize; varying vec3 vEdge; varying float vDash;
  void main() {
    float left = vSize.x - vAt.x, side = abs(vAt.y - vSize.y * 0.5);
    float head = min(0.7, vSize.x * 0.5);
    if (vDash > 1.5) { if (side > vSize.y * 0.14) discard; } // a connection has no direction
    else if (left < head) { if (side > left / head * vSize.y * 0.5) discard; }
    else if (side > vSize.y * 0.14 || (vDash > 0.5 && vDash < 1.5 && fract(vAt.x * 1.4 - time) > 0.6)) discard;
    gl_FragColor = vec4(vEdge, 1.0);
    #include <colorspace_fragment>
  }`;

interface Look { fill: string; edge: string; dashed: boolean }

function lookOf(b: Block, selected: boolean): Look {
  if (b.toward) return { fill: "#FFFFFF", edge: selected ? COLOR.blue : COLOR.grey, dashed: true };
  if (selected) return { fill: "#A9C0F5", edge: COLOR.blue, dashed: false };
  switch (b.thing.lifecycle) {
    case "create": return { fill: "#F5F8FF", edge: COLOR.blue, dashed: true };
    case "update": return { fill: "#FFF8F2", edge: COLOR.orange, dashed: false };
    case "replace": case "delete": return { fill: "#FBE9DC", edge: COLOR.orange, dashed: true };
    case "present": return { fill: "#FFFFFF", edge: COLOR.ink, dashed: false };
    default: return { fill: "#FFFFFF", edge: COLOR.grey, dashed: false }; // only read from the code
  }
}

const PLATE = { place: { fill: "#FFFFFF", edge: COLOR.ink }, source: { fill: "#FFFFFF", edge: COLOR.line } };
const ZONE_LOOK = [{ fill: "#F8F9FA", edge: COLOR.grey }, { fill: "#FFFFFF", edge: COLOR.grey }, { fill: "#F3F4F6", edge: COLOR.line }];

const cube = new THREE.BoxGeometry(1, 1, 1);
const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** Copies a shared shape, so that each mesh owns its per-instance data. */
function shape(base: THREE.BufferGeometry, data: Record<string, [Float32Array, number]>) {
  const g = base.clone();
  for (const [name, [array, n]] of Object.entries(data)) g.setAttribute(name, new THREE.InstancedBufferAttribute(array, n));
  return g;
}

const idOf = (r?: Block | Zone) => r?.thing?.id ?? r?.place?.id;

function Boxes({ layout, selected, onSelect, onOpen }: { layout: Layout; selected?: string; onSelect(id: string | undefined): void; onOpen?(id: string): void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const items = useMemo<(Block | Zone)[]>(() => [...layout.zones, ...layout.blocks], [layout]);
  const geometry = useMemo(() => {
    const n = items.length;
    return shape(cube, { fill: [new Float32Array(n * 3), 3], edge: [new Float32Array(n * 3), 3], dashed: [new Float32Array(n), 1], solid: [new Float32Array(n), 1], glyph: [new Float32Array(n), 1] });
  }, [items]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    items.forEach((r, i) => {
      const block = "h" in r;
      const base = block ? r.base ?? 0.3 : r.level * 0.1, h = block ? r.h : 0.1;
      m.makeScale(r.w, h, r.d).setPosition(r.x + r.w / 2, base + h / 2, r.z + r.d / 2);
      mesh.current!.setMatrixAt(i, m);
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
    mesh.current!.computeBoundingSphere();
  }, [items]);

  useLayoutEffect(() => {
    const c = new THREE.Color();
    items.forEach((r, i) => {
      const look: Look = "h" in r
        ? lookOf(r, r.thing.id === selected)
        : { ...(r.plate ? PLATE[r.plate] : ZONE_LOOK[r.look ?? r.level]!), dashed: false, ...(r.id === selected && { edge: COLOR.blue, fill: "#E4ECFD" }) };
      c.set(look.fill).toArray(geometry.attributes.fill!.array as Float32Array, i * 3);
      c.set(look.edge).toArray(geometry.attributes.edge!.array as Float32Array, i * 3);
      geometry.attributes.dashed!.array[i] = look.dashed ? 1 : 0;
      geometry.attributes.solid!.array[i] = "h" in r ? 1 : 0;
      geometry.attributes.glyph!.array[i] = "h" in r ? GLYPH[r.thing.kind] ?? 0 : 0;
    });
    for (const a of ["fill", "edge", "dashed", "solid", "glyph"]) geometry.attributes[a]!.needsUpdate = true;
    invalidate();
  }, [items, geometry, selected, invalidate]);

  return (
    <instancedMesh key={items.length} ref={mesh} args={[geometry, undefined, items.length]} frustumCulled={false}
      onClick={(e) => {
        if (e.delta > 4 || e.instanceId === undefined) return; // it was a drag
        e.stopPropagation();
        onSelect(idOf(items[e.instanceId]));
      }}
      onDoubleClick={(e) => {
        const id = e.instanceId === undefined ? undefined : idOf(items[e.instanceId]);
        if (id) onOpen?.(id);
        e.stopPropagation();
      }}>
      <shaderMaterial vertexShader={boxVertex} fragmentShader={boxFragment} />
    </instancedMesh>
  );
}

function Lines({ paths, selected, flow }: { paths: Path[]; selected?: string; flow?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const uniforms = useMemo(() => ({ time: { value: 0 } }), []);
  const invalidate = useThree((s) => s.invalidate);
  const geometry = useMemo(() => {
    const n = paths.length, edge = new Float32Array(n * 3), size = new Float32Array(n * 2), dash = new Float32Array(n);
    const c = new THREE.Color();
    paths.forEach((p, i) => {
      const on = selected !== undefined && (p.link.from === selected || p.link.to === selected);
      c.set(on ? COLOR.blue : p.link.kind === "allows" ? COLOR.orange : COLOR.ink).toArray(edge, i * 3);
      size.set([Math.hypot(p.to[0] - p.from[0], p.to[1] - p.from[1]), 0.5], i * 2);
      dash[i] = p.link.kind === "routes_to" ? 1 : p.link.kind === "connects" ? 2 : 0;
    });
    return shape(flat, { edge: [edge, 3], size: [size, 2], dash: [dash, 1] });
  }, [paths, selected]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(() => {
    if (!mesh.current) return; // a project without any path
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    paths.forEach((p, i) => {
      const dx = p.to[0] - p.from[0], dz = p.to[1] - p.from[1];
      m.compose(new THREE.Vector3(p.from[0] + dx / 2, p.link.kind === "allows" ? 0.36 : 0.34, p.from[1] + dz / 2),
        q.setFromAxisAngle(up, -Math.atan2(dz, dx)), new THREE.Vector3(Math.max(Math.hypot(dx, dz), 0.01), 1, 0.5));
      mesh.current!.setMatrixAt(i, m);
    });
    mesh.current!.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [paths, geometry, invalidate]);
  useFrame((_, dt) => {
    if (flow) uniforms.time.value += dt;
  });
  if (!paths.length) return null;
  return (
    <instancedMesh key={paths.length} ref={mesh} args={[geometry, undefined, paths.length]} frustumCulled={false} raycast={() => null}>
      <shaderMaterial vertexShader={lineVertex} fragmentShader={lineFragment} uniforms={uniforms} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

interface Label { id: string; text: string; kind: "block" | "zone" | "port"; at: THREE.Vector3; or?: THREE.Vector3; half?: [number, number]; front?: THREE.Vector3; pick?: string; look?: string }

/** Real buttons over the picture, at most `limit`, never on top of each other. */
function Labels({ layout, paths, selected, onSelect, onOpen, nameOf, host, limit = 50 }: {
  layout: Layout; paths: Path[]; selected?: string; onSelect(id: string): void; onOpen?(id: string): void; nameOf?(b: Block, title: string): string; host: HTMLDivElement; limit?: number;
}) {
  const labels = useMemo<Label[]>(() => {
    const title = titles(layout.blocks.map((b) => b.thing));
    return [
    ...paths.filter((p) => p.link.kind === "allows" && p.link.label).map((p, i) => ({
      id: `p${i}`, text: p.link.label!, kind: "port" as const, at: new THREE.Vector3((p.from[0] + p.to[0]) / 2, 0.4, (p.from[1] + p.to[1]) / 2),
    })),
    ...layout.blocks.map((b) => ({
      id: b.thing.id, text: (SIGN[b.thing.lifecycle] ?? "") + (nameOf ? nameOf(b, title.get(b.thing.id)!) : title.get(b.thing.id)), kind: "block" as const, pick: b.thing.id,
      look: b.thing.lifecycle + (b.place ? " place" : ""), half: [b.w / 2, b.d / 2] as [number, number], at: new THREE.Vector3(b.x + b.w / 2, (b.base ?? 0.3) + b.h, b.z + b.d / 2),
    })),
    ...layout.zones.map((z) => ({ id: z.id, text: z.label, kind: "zone" as const, pick: z.plate === "place" ? z.id : undefined, look: z.plate, front: z.plate === "place" ? new THREE.Vector3(z.x + z.w, z.level * 0.1, z.z + z.d) : undefined, at: new THREE.Vector3(z.x + 0.4, z.level * 0.1 + 0.1, z.z + z.d - 0.4),
      or: new THREE.Vector3(z.x + 0.4, z.level * 0.1 + 0.1, z.z + 0.7) })),
    ];
  }, [layout, paths, nameOf]);
  const pool = useRef<HTMLButtonElement[]>([]);
  const act = useRef({ onSelect, onOpen });
  act.current = { onSelect, onOpen };
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    pool.current = Array.from({ length: limit }, () => {
      const b = document.createElement("button");
      b.type = "button";
      b.hidden = true;
      b.addEventListener("click", () => b.dataset.pick && act.current.onSelect(b.dataset.pick));
      b.addEventListener("dblclick", () => b.dataset.pick && act.current.onOpen?.(b.dataset.pick));
      host.append(b);
      return b;
    });
    invalidate();
    return () => pool.current.forEach((b) => b.remove());
  }, [host, limit, invalidate]);
  useEffect(() => invalidate(), [labels, selected, invalidate]);

  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    const cx = size.width / 2, cy = size.height / 2;
    // How far a step along x or z moves things up the screen, to put a name above its block.
    const [ux, uz] = ([[1, 0], [0, 1]] as const).map(([x, z]) => Math.abs(v.set(x, 0, z).transformDirection(camera.matrixWorldInverse).y) * (camera as THREE.OrthographicCamera).zoom);
    const seen: { l: Label; x: number; y: number; rank: number }[] = [];
    const deep = ux! > 0.01 * uz!; // seen from the side, not from above
    for (const l of labels) {
      const front = deep && l.front;
      v.copy(front || l.at).project(camera);
      const x = (v.x + 1) * cx, y = (1 - v.y) * cy + (front ? 13 : 0) - (l.half ? l.half[0] * ux! + l.half[1] * uz! + 5 : 0);
      if (x < 0 || y < 0 || x > size.width || y > size.height) continue;
      const first = l.id === selected ? -3e6 : l.kind === "port" ? -2e6 : l.look === "place" ? -1e6 : l.kind === "block" ? 0 : 1e6;
      seen.push({ l, x, y, rank: first + Math.hypot(x - cx, y - cy) });
    }
    seen.sort((a, b) => a.rank - b.rank);
    const taken: [number, number, number, number][] = [];
    const shown: { l: Label; left: number; top: number }[] = [];
    for (const { l, x, y } of seen) {
      if (shown.length === pool.current.length) break;
      const w = l.text.length * 7.4 + 20, h = l.kind === "zone" ? 18 : 28;
      const free = (left: number, top: number) => !taken.some(([a, b, c, d]) => left < c && a < left + w && top < d && b < top + h);
      let left = l.kind === "zone" && !(deep && l.front) ? x : x - w / 2, top = y - h / 2;
      if (!free(left, top)) {
        if (l.or) {
          v.copy(l.or).project(camera); // the other corner of the zone
          [left, top] = [(v.x + 1) * cx, (1 - v.y) * cy - h / 2];
        } else {
          // The nearest free place around the block: above, below, then beside.
          const near = [[0, -h], [0, h], [w / 2, 0], [-w / 2, 0], [w / 2, -h], [-w / 2, -h], [w / 2, h], [-w / 2, h], [0, -2 * h], [0, 2 * h]].find(([dx, dy]) => free(left + dx!, top + dy!));
          if (near) [left, top] = [left + near[0]!, top + near[1]!];
        }
        if (!free(left, top)) continue;
      }
      taken.push([left, top, left + w, top + h]);
      shown.push({ l, left, top });
    }
    // A name keeps its button, so that the keyboard stays on it when another is chosen.
    const mine = new Map(pool.current.map((b) => [b.dataset.id, b]));
    const kept = new Set(shown.map(({ l }) => mine.get(l.id)));
    const spare = pool.current.filter((b) => !kept.has(b));
    for (const { l, left, top } of shown) {
      const b = mine.get(l.id) ?? spare.pop()!;
      b.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      if (b.dataset.id !== l.id || b.textContent !== l.text) {
        b.textContent = l.text;
        b.dataset.id = l.id;
        b.dataset.pick = l.pick ?? "";
      }
      b.className = `label ${l.kind} ${l.look ?? ""}`;
      b.disabled = !l.pick;
      b.setAttribute("aria-pressed", String(l.id === selected));
      b.hidden = false;
    }
    for (const b of spare) b.hidden = true;
  });
  return null;
}

/** What the buttons and the keyboard can ask of the camera. */
export interface Eye {
  /** Answers false when the whole picture is already in view. */
  zoom(by: number): boolean;
  overview(): void;
}

function Camera({ layout, view, eye }: { layout: Layout; view: View; eye?: React.Ref<Eye> }) {
  const controls = useRef<ComponentRef<typeof MapControls>>(null);
  const { size, camera, invalidate } = useThree();
  const { bounds } = layout;
  const fit = useRef(1);
  const overview = useCallback(() => {
    const c = controls.current;
    if (!c) return;
    const target = new THREE.Vector3(bounds.x + bounds.w / 2, 0, bounds.z + bounds.d / 2);
    const dir = view === "3d" ? new THREE.Vector3(1, 0.82, 1).normalize() : new THREE.Vector3(0, 1, 0.0001).normalize();
    const cam = camera as THREE.OrthographicCamera;
    cam.position.copy(target).addScaledVector(dir, 2000);
    // Fit what the camera sees of the four corners, with room for tall blocks.
    c.target.copy(target);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    let wide = 1, high = 1;
    for (const x of [bounds.x, bounds.x + bounds.w]) for (const z of [bounds.z, bounds.z + bounds.d]) {
      const p = cam.worldToLocal(new THREE.Vector3(x, 0, z));
      wide = Math.max(wide, Math.abs(p.x));
      high = Math.max(high, Math.abs(p.y));
    }
    cam.zoom = fit.current = Math.min(size.width / (2 * wide + 5), size.height / (2 * high + 8), 60);
    cam.updateProjectionMatrix();
    c.update();
    invalidate();
  }, [bounds, view, camera, size, invalidate]);
  const latest = useRef(overview);
  latest.current = overview;
  // A new level or view starts from the overview. Resizing keeps the place.
  const { x, z, w, d } = bounds;
  useEffect(() => latest.current(), [x, z, w, d, view, camera]);
  useImperativeHandle(eye, () => ({
    overview,
    zoom(by) {
      const cam = camera as THREE.OrthographicCamera;
      if (by < 1 && cam.zoom <= fit.current * 1.01) return false;
      cam.zoom = by < 1 ? Math.max(cam.zoom * by, fit.current) : Math.min(cam.zoom * by, 120);
      cam.updateProjectionMatrix();
      controls.current?.update();
      invalidate();
      return true;
    },
  }), [overview, camera, invalidate]);
  return (
    <>
      <OrthographicCamera makeDefault near={1} far={5000} />
      <MapControls ref={controls} makeDefault enableDamping={false} enableRotate={view === "3d"} maxPolarAngle={1.35} minZoom={0.5} maxZoom={120} />
    </>
  );
}

export function World({ layout, view, access, selected, onSelect, onOpen, nameOf, eye, flow, children }: {
  layout: Layout; view: View; access: boolean; selected?: string; onSelect(id: string | undefined): void; onOpen?(id: string): void;
  nameOf?(b: Block, title: string): string; eye?: React.Ref<Eye>; flow?: boolean; children?: React.ReactNode;
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const paths = useMemo(() => layout.paths.filter((p) => (p.link.kind === "allows") === access), [layout, access]);
  return (
    <div className="world">
      <Canvas flat frameloop="demand" dpr={[1, 2]} gl={{ antialias: true, powerPreference: "high-performance" }} aria-hidden onPointerMissed={(e) => e.type === "click" && onSelect(undefined)}>
        <Camera layout={layout} view={view} eye={eye} />
        <Boxes layout={layout} selected={selected} onSelect={onSelect} onOpen={onOpen} />
        <Lines paths={paths} selected={selected} flow={flow} />
        {host && <Labels layout={layout} paths={paths} selected={selected} onSelect={onSelect} onOpen={onOpen} nameOf={nameOf} host={host} />}
        {children}
      </Canvas>
      <div ref={setHost} className="labels" />
    </div>
  );
}

/** A computer that cannot draw the world still gets the list. */
export class WithoutWorld extends Component<{ fallback: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render = () => (this.state.failed ? this.props.fallback : this.props.children);
}
