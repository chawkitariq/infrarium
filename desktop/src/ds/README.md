# Infrarium design system

The only source of looks and behaviour for the interface and the 3D world. The app, the prototype and the reference page all use these files, so they cannot drift apart.

| File | What it holds |
|---|---|
| `tokens.css` | Every color, size and duration, light and dark. The 3D scene reads the same variables. |
| `ds.css` | The look of the components. Only tokens, no raw colors. |
| `index.tsx` | The components, with keyboard and screen reader behaviour. |
| `world/World.tsx` | The 3D and 2D world: places, things, links, camera, names. It holds no data of its own. |
| `world/shapes.ts`, `material.ts`, `layout.ts` | The 3D objects, how they are painted, where they stand. |
| `world/Model.tsx` | A small picture of a 3D object, for lists. |

```tsx
import "./ds/tokens.css";
import "./ds/ds.css";
import { Button, Panel, Providers } from "./ds";
import { World } from "./ds/world/World";
```

Put `Providers` once around the app. Theme: `data-theme="light" | "dark"` on `<html>`, or nothing to follow the system.

## Rules

1. One thing at a time. The world names only the level one is in. Detail comes on touch.
2. See before you accept. A change is shown in the world, then in words.
3. Always say who does what: the agent's name stands next to the action.
4. What is normal stays quiet. Only what needs attention gets a color.
5. One primary action per screen or panel. A button starts with a verb.
6. A color with a meaning always comes with a word, a sign or a pattern.
7. No raw color, size or duration outside `tokens.css`. A missing look is added here first, with its state on the reference page.
8. No brand of a provider or an agent.
9. The agent comes first. Creating, enriching and changing starts by asking it, from the place or the element one is looking at. A form is the second way, for whoever wants it.
10. Infrarium's own agent is the centre: first launch, "Ask the agent", dropping a resource and the Agents page are about it. A program connected by MCP is an option in Settings. It shows apart and below, only when connected, and its work follows the same steps, approval and history.
11. A resource is dropped where it should live. The agent connects it live, one link at a time, each with its reason and a switch. It asks one question at most, with its best guess already chosen.
12. Work is shown where it happens, while it happens: a marker with the agent's name, then the hatched object. The person's view moves only when they asked for it themselves; otherwise a line in "En ce moment" leads there.

## The world

`World` takes places (any depth), things, links and the current `level`. Clicking a place, or zooming into it, calls `onLevel`. Clicking a thing calls `onSelect`. Links are summed up to the level. It draws only when something changes.

| Look | Prop | Meaning |
|---|---|---|
| Blue hatching, dashed links | `change: "add"`, link `tone: "agent"` | Simulated, does not exist |
| Wide red bands | `change: "remove"` | Will be removed |
| Orange tint, ring and sign | `tone: "warn"` | Needs attention |
| Faded, no name | outside `level` | Elsewhere |

`eye.at(x, y)` gives the deepest place under a point of the window, to drop something there.

The wheel zooms wherever the pointer is, also over what floats in the same holder as the world, unless that scrolls. The callbacks given to `MapControls` must never change: if they do between press and release, the controls stay deaf to the wheel.

Things must be stable between renders (`useMemo`), or the layout is computed again.

## Prototype and reference page

`npx vite build -c prototype/vite.config.ts` writes one self-contained `out/prototype/index.html`. With `PAGE=design` in the environment it writes `design.html`. The prototype's data is made up (`prototype/data.ts`).

## Libraries, agreed by the owner on 2026-12-26

| Library | Version | License | Why |
|---|---|---|---|
| Base UI (`@base-ui/react`) | 1.10.0 | MIT | Menus, lists, dialogs and focus done right, without any look of its own |
| Lucide (`lucide-react`) | 1.96.0 | ISC | One even family of icons |

No code was copied from another product.

## Not verified

- Speed on a real graphics card, on Windows above all. With software drawing, zooming into 3,000 things in 320 places: 10 draw calls, 233,000 triangles, about 230 ms a frame (530 ms before plates, links and far shapes were joined and simplified). 10,000 things: 10 draw calls, about 360 ms. Nothing is drawn at rest.
- Every component under the app's content security policy. The prototype's pages passed in the real Electron app; still set Base UI's `CSPProvider` with `disableStyleElements`.
- A screen reader.
