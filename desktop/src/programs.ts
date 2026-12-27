import type { Schemas } from "./client";

type Agent = Pick<Schemas["Agent"], "program" | "command" | "args" | "url">;

/** Programs that were really tried, each with its own way in. */
export const TRIED = { http: ["claude-code", "gemini"], start: ["claude-code", "codex", "gemini"] };

/** Quotes for the terminals people use: PowerShell and cmd on Windows, a shell elsewhere. */
export function quote(arg: string, windows: boolean): string {
  if (/^[\w@%+=:,./\\-]+$/.test(arg) && (windows || !arg.includes("\\"))) return arg;
  return windows ? `"${arg}"` : `'${arg.replaceAll("'", `'\\''`)}'`;
}

export interface HowTo { text: string; /** Run in a terminal, or added to a file. */ command: boolean; file?: string }

/** How a program connects over HTTP, from its own documentation. */
export function overHTTP(agent: Agent, key: string): HowTo {
  const url = agent.url!, header = `"Authorization: Bearer ${key}"`;
  switch (agent.program) {
    case "antigravity": return { command: true, text: `agy mcp add --type http -H ${header} infrarium ${url}` };
    case "claude-code": return { command: true, text: `claude mcp add --transport http --scope user infrarium ${url} --header ${header}` };
    // Its command only takes the name of a variable for the key, so the file is simpler.
    case "codex": return { command: false, file: "~/.codex/config.toml", text: `[mcp_servers.infrarium]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${key}" }` };
    case "gemini": return { command: true, text: `gemini mcp add --transport http --scope user --header ${header} infrarium ${url}` };
    default: return { command: false, text: JSON.stringify({ mcpServers: { infrarium: { type: "http", url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2) };
  }
}

/** For a program that cannot use HTTP: it starts Infrarium's own command. */
export function byStarting(agent: Agent): HowTo {
  const windows = /^[a-z]:\\|^\\\\/i.test(agent.command);
  const q = (a: string) => quote(a, windows);
  // Without quotes, PowerShell keeps it for itself when a program was installed by npm.
  const rest = windows ? `"--"` : "--";
  const [program, args] = [q(agent.command), agent.args.map(q).join(" ")];
  const run = (text: string) => ({ command: true, text });
  switch (agent.program) {
    case "antigravity": return run(`agy mcp add infrarium ${rest} ${program} ${args}`);
    case "claude-code": return run(`claude mcp add --transport stdio --scope user infrarium ${rest} ${program} ${args}`);
    case "codex": return run(`codex mcp add infrarium ${rest} ${program} ${args}`);
    // Its own options come first; a dash after the program would be taken for one of them.
    case "gemini": return run(`gemini mcp add -s user infrarium ${program} ${agent.args[0]?.startsWith("-") ? `${rest} ` : ""}${args}`);
    default: return { command: false, text: JSON.stringify({ mcpServers: { infrarium: { command: agent.command, args: agent.args } } }, null, 2) };
  }
}
