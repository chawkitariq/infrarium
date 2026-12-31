import "@fontsource-variable/inter/wght.css";
import "./design/tokens.css";
import "./design/ds.css";
import "./shop/look.css";
import "./shop/view.css";
import "./app.css";
import { StrictMode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { View } from "./shop/View";
import { Button, Providers, Segmented } from "./design";
import { Chat } from "./Chat";
import { hostFor } from "./host";
import { icon } from "./icon";
import { openPc, type Pc } from "./pc";
import { draw } from "./real";
import { RealView, type Access } from "./RealView";
import { accounts, shop } from "./rooms";
import { Talk } from "./talk";
import { langOf, wordsIn, type Words } from "./words";

const use = async <T,>(f: () => Promise<T | null> | undefined): Promise<T | null> => { try { return (await f()) ?? null; } catch { return null; } };
const sample = use(() => window.claude?.use("sample")), desktop = use(() => window.claude?.use("desktop"));
let box: Storage | undefined;
try { box = localStorage; } catch { /* not allowed here */ }
// One set of words that everything shares. It follows the language in which the person writes.
let lang: "fr" | "en" = box?.getItem("infrarium-lang") === "fr" || (!box?.getItem("infrarium-lang") && [navigator.language, ...navigator.languages].some((l) => l.startsWith("fr"))) ? "fr" : "en";
const W: Words = { ...wordsIn(lang) };

let pc: Promise<Pc> | undefined;
/** Never asks: the access is given by a button. */
const computer = async (): Promise<Pc | undefined> => {
  const d = await desktop;
  if (!d?.childProcess || (await d.permissions?.state("full-access")) !== "granted") { pc = undefined; return undefined; }
  return (pc ??= openPc(d).catch((e: unknown) => { pc = undefined; throw e; }));
};
const play = shop(() => shopTalk.tell()), mine = accounts(computer, W, () => realTalk.tell());
const shopTalk = new Talk(() => sample, box, play.room), realTalk = new Talk(() => sample, box, mine.room), host = hostFor(shopTalk, play.desk, () => lang);
const follow = () => {
  const said = [shopTalk, realTalk].flatMap((t) => t.turns.filter((x) => x.who === "person" && !x.app).slice(-3).map((x) => langOf(x.text))).filter(Boolean), now = said.at(-1);
  if (now && now !== lang) { lang = now; try { box?.setItem("infrarium-lang", lang); } catch { /* the next opening guesses again */ } Object.assign(W, wordsIn(lang)); host.onchange?.(); }
};

void desktop.then((d) => {
  d?.app?.dock.setIcon(icon()).catch(() => undefined);
  d?.window?.setOptions({ width: 1240, height: 800, minWidth: 380, minHeight: 560 }).catch(() => undefined);
});

type Where = "real" | "shop";
function Infrarium() {
  useSyncExternalStore(realTalk.subscribe, realTalk.snapshot); useSyncExternalStore(shopTalk.subscribe, shopTalk.snapshot);
  useMemo(follow, [realTalk.turns.length, shopTalk.turns.length]);
  const [install, setInstall] = useState<{ open: boolean; run(): void }>(), [access, setAccess] = useState<Access>("elsewhere"), { accounts: list } = mine.real.state, [where, setWhere] = useState<Where>(list.length ? "real" : "shop");
  useEffect(() => {
    void desktop.then(async (d) => {
      if (d?.childProcess && d.permissions) { setAccess(await d.permissions.state("full-access").catch(() => "unavailable" as const)); setWhere("real"); return; }
      if (!d?.install || d.window) return;
      const offer = async () => {
        const s = await d.install!.state().catch(() => "unavailable" as const), open = s === "installed" && !!d.install!.open;
        setInstall(open || s === "available" ? { open, run: () => void (open ? d.install!.open!() : d.install!.request()).then(offer, () => undefined) } : undefined);
      };
      await offer();
    });
  }, []);
  const ask = useCallback(async (manage?: boolean) => {
    const p = (await desktop)?.permissions;
    if (!p) return;
    await (manage ? p.manage() : p.request(["full-access"])).catch(() => undefined);
    const now = await p.state("full-access").catch(() => "unavailable" as const);
    setAccess(now);
    // Claude was stopped by it: it goes on by itself.
    if (now === "granted" && mine.real.wanted) { mine.real.wanted = false; void realTalk.report(W.accessDone); }
  }, []);
  const gate = (access === "prompt" || access === "denied") && (list.length > 0 || realTalk.turns.length > 0) && <div className="banner warn gate"><p>{W.noAccess}</p><Button size="sm" variant="primary" onClick={() => void ask(access === "denied")}>{access === "denied" ? W.change : W.allow}</Button></div>;
  const { change } = mine.real.state, named = list.map((a) => `${a.id}${a.readAt}${a.reading.items.length}`).join() + `${change?.seq}${change?.state}`, names = useMemo(() => [...new Set([...draw(list, W, change).seen.values()].map((s) => s.item.name))], [named]); // eslint-disable-line
  const head = <Segmented label={W.worlds} value={where} onChange={(v) => setWhere(v as Where)} options={[{ value: "real", label: W.mine }, { value: "shop", label: W.shop }]} />;
  return where === "shop"
    ? <View host={host} head={head} aside={<Chat W={W} key="shop" talk={shopTalk} install={install} starts={W.starts} sureText={W.sure} />} />
    : <RealView host={host} real={mine.real} talk={realTalk} W={W} lang={lang} access={access} onAccess={(m) => void ask(m)} install={install} head={head} aside={<Chat W={W} gate={gate} names={names} onName={(n) => mine.real.point(n, W)} key="real" talk={realTalk} starts={list.length ? W.realStarts : []} sureText={W.realSure} />} />;
}
createRoot(document.getElementById("root")!).render(<StrictMode><Providers><Infrarium /></Providers></StrictMode>);
