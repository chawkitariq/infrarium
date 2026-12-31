// The two things one can talk about.
import { describe as tellReal, realTools } from "./real-tools";
import { REAL } from "./real-rules";
import { Real, type Accounts } from "./real";
import { RULES } from "./rules";
import { fresh, waits, type State } from "./sim";
import type { Pc } from "./pc";
import type { Room } from "./talk";
import { read, toolsFor, type Desk } from "./tools";
import type { Words } from "./words";

export function shop(tell: () => void) {
  const desk: Desk = { state: fresh(), said: "", changed: tell };
  const room: Room = {
    key: "infrarium-app-1", rules: RULES, describe: () => read(desk.state), tools: () => toolsFor(desk),
    hear: (said) => { const step = waits(desk.state.plan); desk.said = said; desk.asked = step === undefined ? undefined : { plan: desk.state.plan!.seq, step }; },
    save: () => desk.state, load: (k) => { const s = k as State; if (s?.now?.things.length) desk.state = s; }, reset: () => { desk.state = { ...fresh(), seq: desk.state.seq + 1 }; },
  };
  return { room, desk };
}

export function accounts(computer: () => Promise<Pc | undefined>, W: Words, tell: () => void) {
  const real = new Real(computer, tell);
  const room: Room = {
    key: "infrarium-real-1", rules: REAL, describe: () => tellReal(real, W), tools: () => realTools(real, W, tell),
    save: () => real.state, load: (k) => { const s = k as Accounts; if (Array.isArray(s?.accounts)) { real.state = s; if (s.change?.state === "running") s.change.state = "interrupted"; if (s.command?.state === "running") s.command.state = "interrupted"; if (s.door?.state === "open") { s.door.state = "offered"; delete s.door.code; }
      // Stopped before the app kept what it needs to finish or undo.
      const c = s.change; if (!s.stopped && c?.coded?.trouble && c.yesAt && c.account) s.stopped = { account: c.account, at: c.yesAt, key: c.key, before: c.coded.before, why: c.coded.trouble };
      if (!s.stopped && c?.coded && c.account && c.state === "interrupted") s.stopped = { account: c.account, at: c.yesAt ?? Date.now(), key: c.key, before: c.coded.before, why: "the app was closed on the way" };
     } }, reset: () => real.forget(),
    pending: () => {
      const jobs = [...real.awaited].flatMap((k) => real.jobs.get(k) ?? []);
      real.awaited.clear();
      const w = real.work;
      if (w?.awaited) { w.awaited = false; return w.done.then(() => `Le travail sur le code est terminé. Résultat :\n${w.said}\nTermine ta réponse à la dernière demande de la personne. Si le code est refusé, corrige-le et propose de nouveau.`); }
      return jobs.length ? Promise.all(jobs.map((j) => j.done)).then(() => `Les lectures demandées sont terminées (${jobs.map((j) => `${j.account.provider} ${j.account.name}`).join(", ")}). Le monde ci-dessus est à jour. Termine ta réponse à la dernière demande de la personne, sans relire ces comptes.`) : undefined;
    },
  };
  return { room, real };
}
