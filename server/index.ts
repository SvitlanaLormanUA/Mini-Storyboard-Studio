import { watchFile } from "node:fs";
import { createApp } from "./app.ts";
import { Auth } from "./auth.ts";
import { DATA_FILE, ENV_FILE, readConfig } from "./config.ts";
import { openDatabase } from "./database.ts";
import { createFakeGenerator } from "./generator.ts";
import { createLlmClient, type Llm } from "./llm/client.ts";
import { createDemoLlm } from "./llm/demo.ts";
import { createMailer } from "./mailer.ts";
import { Workspaces } from "./workspaces.ts";

function setUp() {
  const { llm, llmInfo, mail, port } = readConfig();
  const client: Llm = llmInfo.demo ? createDemoLlm() : createLlmClient(llm);
  console.log(`LLM: ${llmInfo.provider} (${llmInfo.model})`);
  if (!llmInfo.ready) {
    console.log("Немає LLM_API_KEY: додайте ключ у .env або поставте LLM_PROVIDER=demo.");
  }
  return { client, info: llmInfo, mailer: createMailer(mail), port };
}

let current = setUp();
const db = openDatabase(DATA_FILE);
const workspaces = new Workspaces({
  db,
  llm: { complete: (messages) => current.client.complete(messages) },
  generate: createFakeGenerator(),
});
const app = createApp({
  auth: new Auth(db, () => current.mailer),
  workspaces,
  llmInfo: () => current.info,
});

// `tsx watch` ignores dotfiles even with --include, so pick up a new key here.
// Everything except PORT applies at once, without interrupting generation.
watchFile(ENV_FILE, { interval: 1000 }, () => {
  try {
    current = setUp();
    workspaces.notifyAll();
  } catch (error) {
    console.error("Не вдалося перечитати .env, працюємо з попередніми налаштуваннями.", error);
  }
});

await app.listen({ port: current.port, host: "127.0.0.1" });
console.log(`API: http://127.0.0.1:${current.port}`);
