import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** Stands in for an AI on this computer. It looks at the world, then names what the test chose. */
export async function standIn(key: string, answer: (body: string) => string) {
  const seen: string[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (d) => (body += d));
    request.on("end", () => {
      seen.push(body);
      const send = (status: number, value: unknown) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
      if (request.headers.authorization !== `Bearer ${key}`) return send(401, { error: { message: "no" } });
      if (request.url === "/v1/models") return send(200, { data: [{ id: "small-1" }, { id: "big-1" }] });
      const { model: asked, messages } = JSON.parse(body) as { model: string; messages: { role: string }[] };
      const model = `${asked}-exact`;
      const usage = { total_tokens: 1200 };
      if (messages.at(-1)?.role === "tool") return send(200, { model, choices: [{ message: { role: "assistant", content: answer(body) }, finish_reason: "stop" }], usage });
      send(200, { model, choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "world_overview", arguments: "{}" } }] }, finish_reason: "tool_calls" }], usage });
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen, close: () => server.close() };
}
