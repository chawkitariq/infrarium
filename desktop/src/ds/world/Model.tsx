import { useEffect, useState } from "react";
import * as THREE from "three";
import { objectMaterial, readPalette, type Palette } from "./material";
import { HEIGHT, shapeOf, SHAPES, type ShapeKind } from "./shapes";

let pictures: { theme: string; made: Record<string, string> } | undefined;
function draw(theme: string) {
  if (pictures?.theme === theme) return pictures.made;
  const made: Record<string, string> = {}, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), palette = readPalette(), material = objectMaterial();
  r.setSize(192, 192);
  for (const [k, u] of Object.entries(material.uniforms)) u.value = palette[k as keyof Palette];
  const cam = new THREE.PerspectiveCamera(20, 1, 1, 50), scene = new THREE.Scene();
  for (const kind of SHAPES) {
    const g = shapeOf(kind).clone(), m = new THREE.InstancedMesh(g, material, 1);
    g.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(3), 3));
    m.setMatrixAt(0, new THREE.Matrix4());
    m.frustumCulled = false;
    scene.add(m);
    cam.position.set(-4.6, 5.2 + HEIGHT[kind] / 2, 6.4); cam.lookAt(0, HEIGHT[kind] / 2, 0);
    r.render(scene, cam);
    made[kind] = r.domElement.toDataURL();
    scene.remove(m); g.dispose();
  }
  r.dispose(); r.forceContextLoss();
  pictures = { theme, made };
  return made;
}

/** A small picture of a 3D object, the same as in the world, for lists and menus. */
export function Model({ kind, theme, size = 40 }: { kind: ShapeKind; theme: string; size?: number }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => { try { setSrc(draw(theme)[kind]); } catch { setSrc(undefined); } }, [kind, theme]);
  return src ? <img src={src} width={size} height={size} alt="" style={{ width: size, height: size }} /> : <span style={{ width: size, height: size, flex: "none" }} />;
}
