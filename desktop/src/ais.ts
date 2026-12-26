/** AI providers whose own documentation gives an address, in alphabetical order. None is chosen for the person. */
export const AIS = [
  { id: "claude", name: "Claude (Anthropic)", format: "messages", address: "https://api.anthropic.com" },
  { id: "deepseek", name: "DeepSeek", format: "chat", address: "https://api.deepseek.com" },
  { id: "gemini", name: "Gemini (Google)", format: "chat", address: "https://generativelanguage.googleapis.com/v1beta/openai" },
  { id: "gpt", name: "GPT (OpenAI)", format: "responses", address: "https://api.openai.com/v1" },
] as const;

export const FORMATS = [
  { id: "chat", name: "Chat Completions" },
  { id: "messages", name: "Messages" },
  { id: "responses", name: "Responses" },
] as const;
export type Format = (typeof FORMATS)[number]["id"];

export function aiName(address: string): string {
  const known = AIS.find((a) => a.address === address)?.name;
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
