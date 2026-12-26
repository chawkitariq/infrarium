// The family of 3D objects. Each kind has its own outline, so it is known without color or text.
// All stand on a square of side 2, are made in code, and share one material. `part` says how a face is painted.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type ShapeKind = "server" | "database" | "storage" | "balancer" | "firewall" | "app" | "gateway" | "internet" | "other";
export const SHAPES: ShapeKind[] = ["server", "database", "storage", "balancer", "firewall", "app", "gateway", "internet", "other"];
/** How high each stands, for what is placed above it. */
export const HEIGHT: Record<ShapeKind, number> = { server: 1.9, database: 1.75, storage: 1.4, balancer: 0.95, firewall: 1.35, app: 1.65, gateway: 1.6, internet: 1.9, other: 1.2 };

const BODY = 0, DETAIL = 1, DATA = 2;

function paint(g: THREE.BufferGeometry, part: number) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(n.attributes)) if (name !== "position" && name !== "normal") n.deleteAttribute(name);
  n.setAttribute("part", new THREE.BufferAttribute(new Float32Array(n.attributes.position!.count).fill(part), 1));
  return n;
}

export function roundedRect(w: number, d: number, r: number) {
  const s = new THREE.Shape(), x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y).lineTo(x + w - r, y).quadraticCurveTo(x + w, y, x + w, y + r).lineTo(x + w, y + d - r).quadraticCurveTo(x + w, y + d, x + w - r, y + d).lineTo(x + r, y + d).quadraticCurveTo(x, y + d, x, y + d - r).lineTo(x, y + r).quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A box with soft corners, its base at y. */
export function block(w: number, h: number, d: number, x = 0, y = 0, z = 0, r = 0.14, bevel = 0.04, curve = 3) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - 2 * bevel, d - 2 * bevel, r), { depth: h - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: curve });
  return g.rotateX(-Math.PI / 2).translate(x, y + bevel, z);
}
const disc = (r: number, h: number, y: number, n = 28) => new THREE.CylinderGeometry(r, r, h, n).translate(0, y + h / 2, 0);

function make(kind: ShapeKind): THREE.BufferGeometry[] {
  switch (kind) {
    case "server": return [ // three machines in a rack
      paint(block(1.5, 0.14, 1.5), DETAIL),
      ...[0, 1, 2].flatMap((i) => [paint(block(1.5, 0.5, 1.5, 0, 0.17 + i * 0.57), BODY), paint(block(0.72, 0.1, 0.03, -0.24, 0.37 + i * 0.57, 0.755, 0.01, 0), DETAIL), paint(block(0.1, 0.1, 0.03, 0.52, 0.37 + i * 0.57, 0.755, 0.01, 0), DATA)]),
    ];
    case "database": return [0, 1, 2].flatMap((i) => [paint(disc(0.86, 0.46, 0.04 + i * 0.57), BODY), paint(disc(0.8, 0.13, i ? i * 0.57 - 0.08 : 0), i ? DATA : DETAIL)]); // stacked disks
    case "storage": return [ // two drawers
      ...[0, 1].flatMap((i) => [paint(block(1.7, 0.6, 1.4, 0, 0.06 + i * 0.68), BODY), paint(block(0.6, 0.13, 0.05, 0, 0.32 + i * 0.68, 0.71, 0.02, 0), DATA)]), paint(block(1.6, 0.8, 1.3), DETAIL),
    ];
    case "balancer": return [ // one way in, three ways out
      paint(block(1.8, 0.2, 1.8), DETAIL), paint(disc(0.36, 0.5, 0.2, 24), BODY), paint(disc(0.2, 0.08, 0.7, 20), DATA),
      ...[-0.62, 0, 0.62].flatMap((z) => [paint(block(0.46, 0.72, 0.42, 0.62, 0.2, z, 0.06, 0.03), BODY), paint(new THREE.BoxGeometry(0.62, 0.12, 0.12).rotateY(-Math.atan2(z, 0.62)).translate(0.31, 0.42, z / 2), DATA)]),
      paint(block(0.46, 0.72, 0.62, -0.62, 0.2, 0, 0.06, 0.03), BODY), paint(new THREE.BoxGeometry(0.5, 0.12, 0.12).translate(-0.35, 0.42, 0), DATA),
    ];
    case "firewall": return [0, 1, 2].flatMap((r) => (r % 2 ? [[-0.72, 0.42], [-0.02, 0.86], [0.7, 0.44]] : [[-0.48, 0.9], [0.48, 0.9]]).map(([x, w]) => paint(block(w!, 0.4, 0.6, x, r * 0.45, 0, 0.05, 0.025, 1), r === 1 ? DETAIL : BODY))); // a wall of bricks
    case "app": return [ // a window on its foot
      paint(block(1.3, 0.1, 0.8), DETAIL), paint(block(1.8, 1.45, 0.24, 0, 0.16, 0, 0.05, 0.03), BODY), paint(block(1.72, 0.2, 0.05, 0, 1.36, 0.12, 0.02, 0), DETAIL),
      paint(block(0.62, 0.6, 0.03, -0.45, 0.42, 0.135, 0.01, 0), DATA), paint(block(0.74, 0.1, 0.03, 0.4, 0.92, 0.135, 0.01, 0), DETAIL), paint(block(0.74, 0.1, 0.03, 0.4, 0.68, 0.135, 0.01, 0), DETAIL), paint(block(0.5, 0.1, 0.03, 0.28, 0.44, 0.135, 0.01, 0), DETAIL),
    ];
    case "gateway": { // a door
      const s = roundedRect(1.7, 1.6, 0.12), hole = new THREE.Path();
      hole.moveTo(-0.42, -0.8).lineTo(-0.42, 0).absarc(0, 0, 0.42, Math.PI, 0, true).lineTo(0.42, -0.8).lineTo(-0.42, -0.8);
      s.holes.push(hole);
      return [paint(new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false, curveSegments: 6 }).translate(0, 0.8, -0.3), BODY), paint(block(0.84, 0.06, 1.7, 0, 0, 0, 0.03, 0), DETAIL)];
    }
    case "internet": return [ // a globe
      paint(new THREE.SphereGeometry(0.86, 28, 18).translate(0, 1, 0), BODY), paint(disc(0.5, 0.12, 0), DETAIL),
      ...[0, Math.PI / 2].map((a) => paint(new THREE.TorusGeometry(0.865, 0.028, 5, 36).rotateY(a + 0.4).translate(0, 1, 0), DETAIL)),
      ...[[0, 0.865], [0.45, 0.74], [-0.45, 0.74]].map(([y, r]) => paint(new THREE.TorusGeometry(r, 0.028, 5, 36).rotateX(Math.PI / 2).translate(0, 1 + y!, 0), DETAIL)),
    ];
    default: return [paint(block(1.3, 1.1, 1.3), BODY), paint(block(1.34, 0.14, 1.34, 0, 0.46), DETAIL)];
  }
}

const cache = new Map<ShapeKind, THREE.BufferGeometry>();
/** The shared geometry of a kind. Clone it before adding per-instance data. */
export function shapeOf(kind: ShapeKind) {
  let g = cache.get(kind);
  if (!g) cache.set(kind, (g = mergeGeometries(make(kind))!));
  return g;
}

const far = new Map<ShapeKind, THREE.BufferGeometry>();
/** The same outline in a few faces, for things too small on the screen to show more. */
export function farShapeOf(kind: ShapeKind) {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, part: number) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), part);
  const can = (r: number, h: number, y: number, part: number) => paint(new THREE.CylinderGeometry(r, r, h, 10, 1).translate(0, y + h / 2, 0), part);
  const simple = (): THREE.BufferGeometry[] => {
    switch (kind) {
      case "server": return [box(1.5, 0.16, 1.5, 0, 0, 0, DETAIL), box(1.5, 1.67, 1.5, 0, 0.16, 0, BODY), ...[0, 1, 2].map((i) => box(0.8, 0.12, 0.04, -0.2, 0.37 + i * 0.57, 0.75, DETAIL))];
      case "database": return [can(0.86, 1.64, 0, BODY), can(0.875, 0.12, 0.49, DATA), can(0.875, 0.12, 1.06, DATA)];
      case "storage": return [box(1.7, 1.34, 1.4, 0, 0, 0, BODY), ...[0, 1].map((i) => box(0.7, 0.15, 0.05, 0, 0.32 + i * 0.68, 0.7, DATA))];
      case "balancer": return [box(1.8, 0.2, 1.8, 0, 0, 0, DETAIL), can(0.36, 0.55, 0.2, DATA), box(0.46, 0.72, 0.62, -0.62, 0.2, 0, BODY), ...[-0.62, 0, 0.62].map((z) => box(0.46, 0.72, 0.42, 0.62, 0.2, z, BODY))];
      case "firewall": return [0, 1, 2].map((r) => box(1.9, 0.44, 0.6, 0, r * 0.45, 0, r === 1 ? DETAIL : BODY));
      case "app": return [box(1.3, 0.12, 0.8, 0, 0, 0, DETAIL), box(1.8, 1.45, 0.24, 0, 0.16, 0, BODY), box(1.72, 0.2, 0.05, 0, 1.36, 0.12, DETAIL), box(0.62, 0.6, 0.03, -0.45, 0.42, 0.135, DATA)];
      case "gateway": return [...[-0.64, 0.64].map((x) => box(0.42, 1.6, 0.6, x, 0, 0, BODY)), box(0.86, 0.38, 0.6, 0, 1.22, 0, BODY), box(0.84, 0.06, 1.7, 0, 0, 0, DETAIL)];
      case "internet": return [paint(new THREE.SphereGeometry(0.88, 10, 6).translate(0, 1, 0), BODY), can(0.5, 0.12, 0, DETAIL), can(0.9, 0.06, 0.97, DETAIL)];
      default: return [box(1.3, 1.1, 1.3, 0, 0, 0, BODY), box(1.34, 0.14, 1.34, 0, 0.46, 0, DETAIL)];
    }
  };
  let g = far.get(kind);
  if (!g) far.set(kind, (g = mergeGeometries(simple())!));
  return g;
}
