import type { Schemas } from "./client";

export const FORMATS = [
  { id: "chat", name: "Chat Completions" },
  { id: "messages", name: "Messages" },
  { id: "responses", name: "Responses" },
] as const;
export type Format = (typeof FORMATS)[number]["id"];

/** What to call the AI at an address. */
export function aiName(address: string, families: Schemas["AIFamily"][]): string {
  const known = families.find((f) => f.address === address)?.name;
  if (known) return known;
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

/** An answer, cut into text and the ids it names. Each id keeps one number, in the order it first came. */
export function cite(answer: string): { parts: ({ text: string } | { id: string; n: number })[]; ids: string[] } {
  const ids: string[] = [], parts: ({ text: string } | { id: string; n: number })[] = [];
  let from = 0;
  // An id can end with a bracket of its own, such as a[0].
  for (const m of answer.matchAll(/\s?\[\[(.+?)\]\](?!\])/g)) {
    if (m.index > from) parts.push({ text: answer.slice(from, m.index) });
    const id = m[1]!;
    if (!ids.includes(id)) ids.push(id);
    parts.push({ id, n: ids.indexOf(id) + 1 });
    from = m.index + m[0].length;
  }
  if (from < answer.length) parts.push({ text: answer.slice(from) });
  // Some AIs insist on bold text.
  return { ids, parts: parts.map((p) => ("text" in p ? { text: p.text.replaceAll("**", "") } : p)) };
}
