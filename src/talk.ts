// A conversation, the room it is about, and what is kept between two openings. The screen only follows it.
import type { Tool } from "./tools";

/** What a button of the app wrote for the person says nothing of their language. */
export interface Turn { app?: true; who: "person" | "claude"; text: string; cut?: boolean; }
export type Trouble = "none" | "refused" | "limit" | "session" | "broken" | "empty";
/** What a conversation is about: the made-up shop, or the real accounts. */
export interface Room {
  key: string; rules: string;
  /** What Claude reads before each answer. */
  describe(): string;
  tools(): Tool[];
  hear?(said: string): void;
  save(): unknown; load(kept: unknown): void; reset(): void;
  /** Work that outlives one answer: how to wait for it, and what to tell Claude at the end. */
  pending?(): Promise<string | undefined> | undefined;
}
interface Kept { state: unknown; turns: Turn[] }

const RECENT = 30, TIMES = 3;

export class Talk {
  turns: Turn[] = [];
  /** What Claude writes now, and what it is doing. */
  draft?: string; doing?: string; trouble?: Trouble; tier?: string; looking = "";
  version = 0;
  private listeners = new Set<() => void>();
  private stopper?: AbortController;

  constructor(private sample: () => Promise<Sample | null>, private box: Pick<Storage, "getItem" | "setItem"> | undefined, readonly room: Room) {
    try {
      const k = JSON.parse(this.box?.getItem(room.key) ?? "null") as Kept | null;
      if (k && Array.isArray(k.turns)) { room.load(k.state); this.turns = k.turns; }
    } catch { /* a new one then */ }
  }
  get busy() { return this.draft !== undefined; }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  snapshot = () => this.version;
  tell = () => {
    this.version++;
    try { this.box?.setItem(this.room.key, JSON.stringify({ state: this.room.save(), turns: this.turns } satisfies Kept)); } catch { /* it works without a memory */ }
    for (const f of this.listeners) f();
  };

  stop = () => this.stopper?.abort();
  again = () => { this.stop(); this.stopper = undefined; this.draft = this.doing = undefined; this.room.reset(); this.turns = []; this.trouble = undefined; this.tell(); };

  send = async (said: string, app?: true): Promise<void> => {
    if (this.busy || !said.trim()) return;
    this.room.hear?.(said);
    const mine = (this.stopper = new AbortController());
    this.turns = [...this.turns, { who: "person", text: said.trim(), ...(app && { app }) }];
    this.draft = ""; this.trouble = undefined;
    this.tell();
    await this.answer(`Message de la personne :\n${said.trim()}`, mine);
    // One answer lasts a few minutes at most. Longer work goes on, and Claude is called again when it ends: a few times, never more.
    for (let n = 0; n < TIMES && this.stopper === mine && !mine.signal.aborted && !this.trouble; n++) {
      const what = await this.room.pending?.();
      if (!what || this.busy || this.stopper !== mine || mine.signal.aborted) return;
      this.draft = ""; this.tell();
      await this.answer(`Message automatique de l'app, pas de la personne :\n${what}`, mine);
    }
  };

  /** Something happened that the person started with a button: Claude says what came of it. */
  report = async (what: string): Promise<void> => {
    if (this.busy) return;
    const mine = (this.stopper = new AbortController());
    this.draft = ""; this.trouble = undefined; this.tell();
    await this.answer(`Message automatique de l'app, pas de la personne :\n${what}`, mine);
  };

  private async answer(ask: string, mine: AbortController) {
    let used = false;
    // After a new start, a late answer has nothing to change any more.
    const current = () => this.stopper === mine && !mine.signal.aborted;
    const end = (text: string, trouble?: Trouble, cut = false) => {
      if (this.stopper !== mine) return;
      if (text && this.turns.length) this.turns = [...this.turns, { who: "claude", text, ...(cut && { cut }) }];
      this.draft = this.doing = undefined; this.trouble = trouble;
      this.tell();
    };
    try {
      const sample = await this.sample();
      if (!sample) return end("", "none");
      const before = this.turns, recent = (before.at(-1)?.who === "person" ? before.slice(0, -1) : before).slice(-RECENT).map((t) => ({ role: t.who === "person" ? ("user" as const) : ("assistant" as const), content: t.text }));
      const r = await sample([{ role: "user", content: this.room.rules }, ...recent, { role: "user", content: `<monde>\n${this.room.describe()}\n${this.looking}\n</monde>\n\n${ask}` }], {
        cache: false, modelTier: "complex", signal: mine.signal,
        onText: ({ text }) => { if (current()) { this.draft = text; this.doing = undefined; this.tell(); } },
        tools: this.room.tools().map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, execute: async (input, context) => {
          if (!current()) throw new Error("stopped");
          used = true; this.doing = t.doing; this.tell();
          try { return await t.run(input ?? {}, context?.signal); } finally { if (current()) this.tell(); }
        } })),
      });
      if (this.stopper === mine) this.tier = r.modelTierApplied;
      end(r.text, undefined, r.truncated);
    } catch (e) {
      const { code, text = "" } = (e ?? {}) as { code?: string; text?: string };
      const trouble: Trouble | undefined = code === "cancelled" || mine.signal.aborted ? undefined : code === "empty_completion" ? (used ? undefined : "empty") : code === "refused" || code === "prompt_too_large" ? "empty" : code === "rate_limited" ? "limit" : code === "session_expired" ? "session" : ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed", "tools_unavailable"].includes(code ?? "") ? "refused" : "broken";
      end(text, trouble, !!text);
    }
  }
}
