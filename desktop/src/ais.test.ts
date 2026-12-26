import { expect, it } from "vitest";
import { AIS, aiName, cite } from "./ais";

it("offers every AI in alphabetical order", () => {
  expect(AIS.map((a) => a.name)).toEqual(AIS.map((a) => a.name).sort((a, b) => a.localeCompare(b)));
  expect(AIS.every((a) => a.address.startsWith("https://") && !a.address.endsWith("/"))).toBe(true);
  expect(aiName("http://localhost:11434/v1")).toBe("localhost:11434");
});

it("turns the ids of an answer into numbers", () => {
  const web = "prj_1:aws_instance.web[0]", db = "prj_1:module.db[\"a\"].x";
  const { ids, parts } = cite(`The **server** [[${web}]] uses [[${db}]].\nSee [[${web}]]`);
  expect(ids).toEqual([web, db]);
  expect(parts).toEqual([{ text: "The server" }, { id: web, n: 1 }, { text: " uses" }, { id: db, n: 2 }, { text: ".\nSee" }, { id: web, n: 1 }]);
  expect(cite("Nothing [here]").parts).toEqual([{ text: "Nothing [here]" }]);
});
