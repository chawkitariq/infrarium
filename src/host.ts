// What the world may ask of the page around it: its colours, its language, and the shop kept by the desk.
import type { Host } from "./shop/shown";
import { agree, check, costOf } from "./sim";
import type { Talk } from "./talk";
import type { Desk } from "./tools";

export function hostFor(talk: Talk, desk: Desk, lang: () => string): Host {
  const root = document.documentElement, dark = matchMedia("(prefers-color-scheme: dark)");
  let asked = root.dataset.theme, drawn = "";
  const theme = () => (asked === "dark" || asked === "light" ? asked : dark.matches ? "dark" : "light") as "dark" | "light";
  const host: Host = {
    look: () => { drawn = theme(); return { theme: drawn as "dark" | "light", locale: lang() }; },
    read: (known) => { const s = desk.state; return { known: `${s.seq}`, ...(known !== `${s.seq}` && { all: { state: s, check: check(s.now), cost: costOf(s.now) } }) }; },
    yes: (plan, step) => { const n = structuredClone(desk.state); agree(n, plan, step, "the button"); n.seq++; desk.state = n; desk.changed(); },
    watching: (text) => { talk.looking = text; },
    say: (text) => { if (talk.busy) return false; void talk.send(text); return true; },
  };
  // The program around the page changes its colours by itself.
  new MutationObserver(() => { if (root.dataset.theme !== drawn) { asked = root.dataset.theme; host.onchange?.(); } }).observe(root, { attributeFilter: ["data-theme"] });
  dark.addEventListener("change", () => host.onchange?.());
  return host;
}
