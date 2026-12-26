import { expect, it } from "vitest";
import { commandFor, PROGRAMS } from "./programs";

const id = "agt_0123456789abcdef";

it("offers programs in alphabetical order, each with a command", () => {
  expect(PROGRAMS.map((p) => p.name)).toEqual(PROGRAMS.map((p) => p.name).toSorted());
  for (const p of PROGRAMS) expect(commandFor({ program: p.id, command: "/opt/infrarium", args: ["mcp", id] })).toMatch(new RegExp(`/opt/infrarium mcp ${id}$`));
});

it("keeps a folder with a space in one piece, on each system", () => {
  expect(commandFor({ program: "codex", command: "C:\\Program Files\\Infrarium\\infrarium.exe", args: ["mcp", id] })).toBe(`codex mcp add infrarium "--" "C:\\Program Files\\Infrarium\\infrarium.exe" mcp ${id}`);
  expect(commandFor({ program: "codex", command: "/home/it's me/infrarium", args: ["mcp", id] })).toBe(`codex mcp add infrarium -- '/home/it'\\''s me/infrarium' mcp ${id}`);
  expect(commandFor({ program: "gemini", command: "/opt/infrarium", args: ["--data-dir", "/x y", "mcp", id] })).toBe(`gemini mcp add -s user infrarium /opt/infrarium -- --data-dir '/x y' mcp ${id}`);
});

it("gives any other program the usual configuration", () => {
  expect(JSON.parse(commandFor({ program: "", command: "C:\\a b\\i.exe", args: ["mcp", id] }))).toEqual({ mcpServers: { infrarium: { command: "C:\\a b\\i.exe", args: ["mcp", id] } } });
});
