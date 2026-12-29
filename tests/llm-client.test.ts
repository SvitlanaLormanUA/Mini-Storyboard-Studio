import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { createLlmClient } from "../server/llm/client.ts";

let server: Server | undefined;
afterEach(() => server?.close());

async function stub(status: number, body: string, delayMs = 0) {
  const seen: { auth?: string; body?: unknown; url?: string } = {};
  server = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    Object.assign(seen, { auth: req.headers.authorization, body: JSON.parse(data), url: req.url });
    setTimeout(() => res.writeHead(status).end(body), delayMs);
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { seen, baseUrl: `http://127.0.0.1:${port}/v1` };
}
const ask = (baseUrl: string, timeoutMs = 2000, apiKey = "key") =>
  createLlmClient({ baseUrl, apiKey, model: "m", timeoutMs }).complete([
    { role: "user", content: "hi" },
  ]);

it("sends an OpenAI-style request and returns the text", async () => {
  const { baseUrl, seen } = await stub(200, '{"choices":[{"message":{"content":"{}"}}]}');
  expect(await ask(baseUrl)).toBe("{}");
  expect(seen).toMatchObject({
    url: "/v1/chat/completions",
    auth: "Bearer key",
    body: { model: "m", response_format: { type: "json_object" } },
  });
});

it.each([
  [401, "не прийняв ключ"],
  [404, "недоступна"],
  [429, "ліміт"],
  [503, "перевантажений"],
])("explains HTTP %i", async (status, text) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { baseUrl } = await stub(status, "{}");
  await expect(ask(baseUrl)).rejects.toThrow(text);
  log.mockRestore();
});

it("explains an empty answer, a timeout and a missing key", async () => {
  const empty = await stub(200, '{"choices":[]}');
  await expect(ask(empty.baseUrl)).rejects.toThrow("порожню");
  server?.close();
  const slow = await stub(200, "{}", 300);
  await expect(ask(slow.baseUrl, 50)).rejects.toThrow("не відповів");
  await expect(ask(slow.baseUrl, 50, "")).rejects.toThrow("Немає ключа");
});

it("waits as long as the rate limit asks and tries once more", async () => {
  let calls = 0;
  server = createServer((_req, res) => {
    calls++;
    if (calls === 1) res.writeHead(429, { "retry-after": "0.05" }).end("{}");
    else res.writeHead(200).end('{"choices":[{"message":{"content":"{}"}}]}');
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  expect(await ask(`http://127.0.0.1:${port}/v1`)).toBe("{}");
  expect(calls).toBe(2);
});

it("passes on an answer that the provider rejected as not JSON", async () => {
  const error = { code: "json_validate_failed", failed_generation: "Sure! Here are" };
  const { baseUrl } = await stub(400, JSON.stringify({ error }));
  expect(await ask(baseUrl)).toBe("Sure! Here are");
});
