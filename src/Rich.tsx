// What Claude writes, made usable: links open, what is to be copied is copied, and what is in the world shows itself there.
// The text stays text: nothing in it is ever read as HTML, and only https links open.
import { Check, Copy, ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import type { Words } from "./words";

export type Piece = { text: string } | { link: string; text: string } | { copy: string } | { strong: string } | { name: string };
const short = (u: URL) => { const p = u.pathname.replace(/\/$/, ""), last = p.slice(p.lastIndexOf("/") + 1); return u.host.replace(/^www\./, "") + (p ? `/…/${last}`.replace("/…/" + p.slice(1), p) : ""); };
const web = (s: string) => { try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password ? u : undefined; } catch { return undefined; } };

export function pieces(text: string, names: string[]): Piece[] {
  const known = names.filter((n) => n.length > 2).sort((a, b) => b.length - a.length).slice(0, 400).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), out: Piece[] = [];
  const all = new RegExp(["\\[([^\\]\\n]{1,200})\\]\\((https:\\/\\/[^\\s)]+)\\)", "(https:\\/\\/[^\\s<>\"«»`]+)", "```(?:\\w*\\n)?([\\s\\S]+?)```", "`([^`\\n]+)`", "\\*\\*([^*\\n]+)\\*\\*", ...(known.length ? [`(?<![\\p{L}\\p{N}_.-])(${known.join("|")})(?![\\p{L}\\p{N}_]|[.-][\\p{L}\\p{N}])`] : [])].join("|"), "gu");
  const plain = (t: string) => { if (!t) return; const last = out.at(-1); if (last && "text" in last && !("link" in last)) last.text += t; else out.push({ text: t }); };
  let at = 0;
  for (const m of text.matchAll(all)) {
    plain(text.slice(at, m.index)); at = m.index + m[0].length;
    const [whole, label, target, bare, block, code, strong, name] = m;
    if (target || bare) {
      // The end of a sentence is not the end of an address.
      const end = bare ? (/[.,;:!?)\]]+$/.exec(bare)?.[0] ?? "") : "", u = web(target ?? bare!.slice(0, bare!.length - end.length));
      // A name that shows one site and leads to another is shown as what it is.
      const says = label && /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/|$)/.test(label.trim());
      if (u) out.push({ link: u.href, text: label && !says ? label : short(u) }); else plain(whole.slice(0, whole.length - end.length));
      plain(end);
    } else if (block ?? code) { const c = (block ?? code)!.trim(); out.push(names.includes(c) ? { name: c } : web(c) ? { link: c, text: short(web(c)!) } : { copy: c }); } else if (strong) out.push(names.includes(strong) ? { name: strong } : { strong }); else out.push({ name: name! });
  }
  plain(text.slice(at));
  return out;
}

export function CopyIt({ text, W }: { text: string; W: Words }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="copy" title={W.copy} aria-label={`${W.copy} : ${text}`} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => undefined)}><code>{text}</code>{done ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}<span role="status" className="hush">{done ? W.copied : ""}</span></button>;
}
export function Rich({ text, names, onName, W }: { text: string; names: string[]; onName?(name: string): void; W: Words }) {
  const list = useMemo(() => pieces(text, names), [text, names]);
  return <>{list.map((p, i) => "link" in p ? <a key={i} href={p.link} title={p.link} target="_blank" rel="noopener noreferrer">{p.text}<ExternalLink size={13} aria-hidden /></a>
    : "copy" in p ? <CopyIt key={i} text={p.copy} W={W} /> : "strong" in p ? <strong key={i}>{p.strong}</strong> : "name" in p ? <button key={i} type="button" className="thing" title={W.seeIt} onClick={() => onName?.(p.name)}>{p.name}</button> : p.text)}</>;
}
