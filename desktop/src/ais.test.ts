import { expect, it } from "vitest";
import { aiName, cite } from "./ais";

it("names an AI by its family, or by its address", () => {
  const families = [{ id: "x", name: "X", address: "https://x.example", programs: [] }];
  expect(aiName("https://x.example", families)).toBe("X");
  expect(aiName("http://localhost:11434/v1", families)).toBe("localhost:11434");
});

it("turns the ids of an answer into numbers", () => {
  const web = "prj_1:aws_instance.web[0]", db = "prj_1:module.db[\"a\"].x";
  const { ids, parts } = cite(`The **server** [[${web}]] uses [[${db}]].\nSee [[${web}]]`);
  expect(ids).toEqual([web, db]);
  expect(parts).toEqual([{ text: "The server" }, { id: web, n: 1 }, { text: " uses" }, { id: db, n: 2 }, { text: ".\nSee" }, { id: web, n: 1 }]);
  expect(cite("Nothing [here]").parts).toEqual([{ text: "Nothing [here]" }]);
});
