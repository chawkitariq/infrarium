import { expect, it } from "vitest";
import { byStarting, overHTTP } from "./programs";

const id = "agt_0123456789abcdef", url = "http://127.0.0.1:47810/mcp", PROGRAMS = ["antigravity", "claude-code", "codex", "gemini"];

it("gives each program an address and a key, in the form of its own documentation", () => {
  for (const program of [...PROGRAMS, ""]) {
    const { text } = overHTTP({ program, command: "/opt/infrarium", args: ["mcp", id], url }, "K");
    expect(text).toContain(url);
    expect(text).toMatch(/Authorization.*Bearer K/s);
    expect(text).not.toContain("/opt/infrarium");
  }
  expect(overHTTP({ program: "claude-code", command: "", args: [], url }, "K").text).toBe(`claude mcp add --transport http --scope user infrarium ${url} --header "Authorization: Bearer K"`);
});

it("can also start the command of Infrarium", () => {
  for (const program of PROGRAMS) expect(byStarting({ program, command: "/opt/infrarium", args: ["mcp", id] }).text).toMatch(new RegExp(`/opt/infrarium mcp ${id}$`));
  expect(JSON.parse(byStarting({ program: "", command: "C:\\a b\\i.exe", args: ["mcp", id] }).text)).toEqual({ mcpServers: { infrarium: { command: "C:\\a b\\i.exe", args: ["mcp", id] } } });
});

it("keeps a folder with a space in one piece, on each system", () => {
  expect(byStarting({ program: "codex", command: "C:\\Program Files\\Infrarium\\infrarium.exe", args: ["mcp", id] }).text).toBe(`codex mcp add infrarium "--" "C:\\Program Files\\Infrarium\\infrarium.exe" mcp ${id}`);
  expect(byStarting({ program: "codex", command: "/home/it's me/infrarium", args: ["mcp", id] }).text).toBe(`codex mcp add infrarium -- '/home/it'\\''s me/infrarium' mcp ${id}`);
  expect(byStarting({ program: "gemini", command: "/opt/infrarium", args: ["--data-dir", "/x y", "mcp", id] }).text).toBe(`gemini mcp add -s user infrarium /opt/infrarium -- --data-dir '/x y' mcp ${id}`);
});
