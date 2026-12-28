// How the world is painted: flat tones by direction, no lights to compute, no shadow maps. Colors come from tokens.css.
import * as THREE from "three";

const NAMES = { bg: "--w-ground", dot: "--w-dot", plate0: "--w-plate-0", plate1: "--w-plate-1", plate2: "--w-plate-2", side: "--w-plate-side", line: "--w-plate-line", body: "--w-body", bodySide: "--w-body-side", detail: "--w-detail", data: "--w-data", link: "--w-link", shadow: "--w-shadow", agent: "--agent", agentSoft: "--agent-soft", warn: "--warn", danger: "--danger", ink: "--ink" } as const;
export type Palette = Record<keyof typeof NAMES, THREE.Color>;

/** Reads the tokens as they are now, in the theme of the page. */
export function readPalette(): Palette {
  const probe = document.createElement("i"), cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  document.body.append(probe);
  const out = {} as Palette;
  for (const [k, v] of Object.entries(NAMES)) {
    probe.style.color = `var(${v})`;
    cv.fillStyle = getComputedStyle(probe).color;
    cv.fillRect(0, 0, 1, 1);
    const [r, g, b] = cv.getImageData(0, 0, 1, 1).data;
    out[k as keyof Palette] = new THREE.Color().setRGB(r! / 255, g! / 255, b! / 255, THREE.SRGBColorSpace);
  }
  probe.remove();
  return out;
}

/** The side of the plate geometry before it is stretched. */
export const PLATE = 1.8;

const out = "gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>";

/** Objects. `look` per instance: x fades towards the ground, y is the change (0 none, 1 new and estimated, 2 removed, 3 edited, 4 new and calculated), z is the tone (1 warn, 2 danger). */
export const objectMaterial = () => new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(["bg", "body", "bodySide", "detail", "data", "agent", "agentSoft", "warn", "danger"].map((k) => [k, { value: new THREE.Color() }])),
  vertexShader: /* glsl */ `
    attribute float part; attribute vec3 look; varying vec3 vN; varying vec3 vP; varying float vPart; varying vec3 vLook;
    void main() {
      vPart = part; vLook = look; vN = normal; vP = position;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 bg, body, bodySide, detail, data, agent, agentSoft, warn, danger; varying vec3 vN; varying vec3 vP; varying float vPart; varying vec3 vLook;
    void main() {
      vec3 n = normalize(vN);
      float lit = clamp(n.y * 0.62 + n.z * 0.2 - n.x * 0.06 + 0.38, 0.0, 1.0);
      vec3 top = body, low = bodySide; bool guess = vLook.y > 0.5 && vLook.y < 1.5, fresh = guess || vLook.y > 3.5;
      if (fresh) { top = agentSoft; low = mix(agentSoft, agent, 0.42); }
      if (vLook.z > 1.5) { top = mix(body, danger, 0.4); low = mix(bodySide, danger, 0.6); } else if (vLook.z > 0.5) { top = mix(body, warn, 0.3); low = mix(bodySide, warn, 0.5); }
      vec3 c = vPart > 1.5 ? data * (0.78 + 0.3 * lit) : vPart > 0.5 ? detail * (0.8 + 0.5 * lit) : mix(low, top, smoothstep(0.1, 0.95, lit));
      if (vPart < 0.5) c *= mix(0.93, 1.0, smoothstep(0.0, 0.5, vP.y));
      if (vPart > 0.5 && fresh) c = agent;
      float s = fract((vP.x + vP.y + vP.z) * 2.4), w = fwidth((vP.x + vP.y + vP.z) * 2.4);
      if (guess) c = mix(c, agent, 0.35 * (1.0 - smoothstep(0.16, 0.16 + w, s)));
      if (vLook.y > 1.5 && vLook.y < 2.5) c = mix(mix(c, danger, 0.25), danger, 1.0 - smoothstep(0.42, 0.42 + w, s));
      c = mix(c, bg, vLook.x);
      ${out}
    }`,
});

/** Every plate, in one draw. `size` stretches the plate between its corners, `look` is fade, touched, new and which tone of plate.
 *  The border is drawn in pixels, so it is as fine from afar as from near. */
export const plateMaterial = () => new THREE.ShaderMaterial({
  uniforms: Object.fromEntries(["bg", "plate0", "plate1", "plate2", "side", "line", "ink", "agent"].map((k) => [k, { value: new THREE.Color() }])),
  vertexShader: /* glsl */ `
    attribute vec2 size; attribute vec4 look; varying vec3 vN; varying vec3 vP; varying vec2 vSize; varying vec4 vLook;
    void main() {
      vec3 p = position; p.xz += sign(p.xz) * (size * 0.5 - ${PLATE / 2});
      vN = normal; vP = p; vSize = size; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 bg, plate0, plate1, plate2, side, line, ink, agent; varying vec3 vN; varying vec3 vP; varying vec2 vSize; varying vec4 vLook;
    void main() {
      vec3 top = vLook.w > 1.5 ? plate2 : vLook.w > 0.5 ? plate1 : plate0; float hot = vLook.y, fresh = vLook.z;
      vec3 c = vN.y > 0.5 ? top : mix(side, top, vN.z > 0.5 ? 0.42 : 0.1);
      if (vN.y > 0.5) {
        vec2 q = abs(vP.xz) - vSize * 0.5 + 0.7; float d = -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.7), w = fwidth(d);
        float along = fract((vP.x + vP.z) * 0.9);
        c = mix(c, mix(line, mix(ink, agent, fresh), max(hot, fresh)), (1.0 - smoothstep(w * (1.0 + hot), w * (2.0 + hot), d)) * (fresh > 0.5 && along > 0.55 ? 0.0 : 1.0));
      }
      c = mix(c, bg, vLook.x);
      ${out}
    }`,
});

/** One soft patch under each object and each place, in place of shadow maps. */
export const shadowMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { shadow: { value: new THREE.Color() }, force: { value: 0.16 } },
  vertexShader: /* glsl */ `attribute vec4 box; varying vec2 vP; varying vec4 vB; void main() { vB = box; vP = position.xz * (box.xy + 2.0 * box.z); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `uniform vec3 shadow; uniform float force; varying vec2 vP; varying vec4 vB;
    void main() { vec2 q = abs(vP) - vB.xy * 0.5 + vB.z * 0.6; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); gl_FragColor = vec4(shadow, force * vB.w * pow(1.0 - smoothstep(-vB.z * 0.3, vB.z * 1.2, d), 1.6)); }`,
});

export const groundMaterial = () => new THREE.ShaderMaterial({
  uniforms: { bg: { value: new THREE.Color() }, dot: { value: new THREE.Color() } },
  vertexShader: `varying vec2 vP; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xz; gl_Position = projectionMatrix * viewMatrix * p; }`,
  fragmentShader: `uniform vec3 bg, dot; varying vec2 vP; void main() { vec2 g = vP / 2.4; float w = max(fwidth(g.x), fwidth(g.y)); float d = length(fract(g) - 0.5); vec3 c = mix(bg, dot, (1.0 - smoothstep(0.022, 0.022 + w, d)) * (1.0 - smoothstep(0.03, 0.09, w)));\n${out} }`,
});

/** All the links of a level, in one draw. `tone` per point: 0 plain, 1 estimated, 2 warn, 3 touched, 4 calculated, 5 cut. */
export const linkMaterial = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: { ...Object.fromEntries(["bg", "link", "agent", "warn", "ink", "danger"].map((k) => [k, { value: new THREE.Color() }])), fade: { value: 0 } },
  vertexShader: `attribute float along; attribute float tone; varying float vA; varying float vT; void main() { vA = along; vT = tone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 bg, link, agent, warn, ink, danger; uniform float fade; varying float vA; varying float vT;
    void main() { bool cut = vT > 4.5; if ((cut || (vT > 0.5 && vT < 1.5)) && vA >= 0.0 && fract(vA * (cut ? 2.6 : 1.3)) > (cut ? 0.5 : 0.55)) discard; vec3 c = mix(cut ? danger : vT > 3.5 ? agent : vT > 2.5 ? ink : vT > 1.5 ? warn : vT > 0.5 ? agent : link, bg, fade);\n${out} }`,
});

/** What a command could reach when nobody knows its effect: a hatched patch around the thing. */
export const reachMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { ink: { value: new THREE.Color() } },
  vertexShader: `varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 ink; varying vec2 vP; void main() { float d = length(vP), s = fract((vP.x + vP.y) * 2.2), w = fwidth((vP.x + vP.y) * 2.2), e = fwidth(d); if (d > 2.0) discard; float a = max(0.55 * (1.0 - smoothstep(0.3, 0.3 + w, s)), 1.0 - smoothstep(e, 2.0 * e, abs(d - 1.96))); vec3 c = ink; gl_FragColor = vec4(c, a);\n#include <colorspace_fragment>\n}`,
});
