import type { Schemas } from "./client";

/** Agent programs whose own documentation gives a command, in alphabetical order. */
export const PROGRAMS = [
  { id: "antigravity", name: "Antigravity CLI", tested: false },
  { id: "claude-code", name: "Claude Code", tested: true },
  { id: "codex", name: "Codex", tested: true },
  { id: "gemini", name: "Gemini CLI", tested: true },
] as const;

/** Quotes for the terminals people use: PowerShell and cmd on Windows, a shell elsewhere. */
export function quote(arg: string, windows: boolean): string {
  if (/^[\w@%+=:,./\\-]+$/.test(arg) && (windows || !arg.includes("\\"))) return arg;
  return windows ? `"${arg}"` : `'${arg.replaceAll("'", `'\\''`)}'`;
}

export function commandFor(agent: Pick<Schemas["Agent"], "program" | "command" | "args">): string {
  const windows = /^[a-z]:\\|^\\\\/i.test(agent.command);
  const q = (a: string) => quote(a, windows);
  const [program, args] = [q(agent.command), agent.args.map(q).join(" ")];
  switch (agent.program) {
    case "antigravity": return `agy mcp add infrarium -- ${program} ${args}`;
    case "claude-code": return `claude mcp add --transport stdio --scope user infrarium -- ${program} ${args}`;
    case "codex": return `codex mcp add infrarium -- ${program} ${args}`;
    // Its own options come first; a dash after the program would be taken for one of them.
    case "gemini": return `gemini mcp add -s user infrarium ${program} ${agent.args[0]?.startsWith("-") ? "-- " : ""}${args}`;
    default: return JSON.stringify({ mcpServers: { infrarium: { command: agent.command, args: agent.args } } }, null, 2);
  }
}
