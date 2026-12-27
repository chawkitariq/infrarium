import { expect, it } from "vitest";
import { cite } from "./ais";

it("turns the ids of an answer into numbers", () => {
  const web = "prj_1:aws_instance.web[0]", db = "prj_1:module.db[\"a\"].x";
  const { ids, parts } = cite(`The **server** [[${web}]] uses [[${db}]].\nSee [[${web}]]`);
  expect(ids).toEqual([web, db]);
  expect(parts).toEqual([{ text: "The server" }, { id: web, n: 1 }, { text: " uses" }, { id: db, n: 2 }, { text: ".\nSee" }, { id: web, n: 1 }]);
  expect(cite("Nothing [here]").parts).toEqual([{ text: "Nothing [here]" }]);
});
