import { expect, it } from "vitest";
import { together } from "./Changes";

it("puts together what one agent did in a row, and nothing else", () => {
  const e = (seq: number, agent: string | undefined, undo: "possible" | "done" | undefined, minutes: number) => ({ seq, agent, undo, actor: agent ? "agent" as const : "human" as const, type: "item.added", time: new Date(minutes * 60_000).toISOString() });
  const list = [e(9, "a", "possible", 20), e(8, "a", "possible", 19), e(7, "a", "done", 19), e(6, "b", "possible", 19), e(5, undefined, "possible", 19), e(4, undefined, "possible", 19), e(3, "b", "possible", 9), e(2, "b", "possible", 1), e(1, "b", undefined, 1)];
  expect(together(list).map((l) => l.map((x) => x.seq))).toEqual([[9, 8], [7], [6], [5], [4], [3], [2], [1]]);
});
