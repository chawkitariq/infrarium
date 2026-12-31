# Design system

The only source of looks and behaviour for the app and its 3D world.

| File | What it holds |
|---|---|
| `tokens.css` | Every color, size and duration, light and dark. The 3D scene reads the same variables. `../shop/look.css` gives them the colors of Claude |
| `ds.css` | The look of the components. Only tokens |
| `index.tsx` | The components, with keyboard and screen reader behaviour from Base UI |
| `world/World.tsx` | The world: places, things, links, camera, names. It holds no data of its own |
| `world/shapes.ts`, `material.ts`, `layout.ts` | The 3D objects, how they are painted, where they stand |
| `words.ts` | The few words the world says itself |

## Rules

1. One thing at a time. The world names only the level one is in. Detail comes on touch.
2. See before you accept. A change is shown in the world, then in words, with its cost.
3. What is normal stays quiet. Only what needs attention gets a color.
4. A color with a meaning always comes with a word, a sign or a pattern.
5. One primary action per screen. A button starts with a verb.
6. No raw color or duration outside `tokens.css` and `look.css`.
7. No brand of a provider.
8. Show the result, not the workings. Something added to a screen means something removed or folded.
9. How sure something is always shows: simulated, estimated, or read, and how old.
10. A failure says what exists and what does not, and offers one correction and one way back.
11. The world moves only when something real happens, or when Claude points at it.

## The world

`World` takes places (any depth), things, links and the current `level`. Clicking a place, or zooming into it, calls `onLevel`. Clicking a thing calls `onSelect`. Links are summed up to the level. It draws only when something changes.

| Look | Prop | Meaning |
|---|---|---|
| Clear blue, unbroken ring and links | `change: "add"`, `sure: "calculated"`, link `tone: "plan"` | Does not exist yet, or will change, calculated by the tool |
| Blue hatching, dashed ring and links, "≈" | `sure: "estimated"`, link `tone: "agent"` | Proposed before its code is written, or something else that will feel the change: estimated |
| Hatched patch around the thing | `sure: "unknown"` | Everything a script could reach |
| Short red dashes, "coupé" | link `tone: "cut"` | Will no longer pass |
| Wide red bands | `change: "remove"` | Will be removed |
| Orange tint, ring and sign | `tone: "warn"` | Needs attention |
| Faded, no name | outside `level` | Elsewhere |

`eye.at(x, y)` gives the deepest place under a point of the window, to drop something there.

The wheel zooms wherever the pointer is, also over what floats in the same holder as the world, unless that scrolls. The callbacks given to `MapControls` must never change: if they do between press and release, the controls stay deaf to the wheel.

Things must be stable between renders (`useMemo`), or the layout is computed again.

## Libraries

| Library | License | Why |
|---|---|---|
| Base UI (`@base-ui/react`) | MIT | Behaviour done right, without any look of its own |
| Lucide (`lucide-react`) | ISC | One even family of icons |

## Not verified

A screen reader, and the speed with thousands of things on a real graphics card.
