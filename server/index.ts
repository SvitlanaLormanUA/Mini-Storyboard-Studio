import { watchFile } from "node:fs";
import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import { DATA_FILE, ENV_FILE, readConfig } from "./config.ts";
import { openDatabase } from "./database.ts";
import { createFakeGenerator } from "./generator.ts";
import { createLlmClient, type Llm } from "./llm/client.ts";
import { createDemoLlm } from "./llm/demo.ts";
import { createMailer } from "./mailer.ts";
import { Sharing } from "./sharing.ts";
import { Workspaces } from "./workspaces.ts";

function setUp() {
  const { llm, llmInfo, mail, mailReady, port, appUrl, authSecret, google } = readConfig();
  const client: Llm = llmInfo.demo ? createDemoLlm() : createLlmClient(llm);
  console.log(`LLM: ${llmInfo.provider} (${llmInfo.model})`);
  if (!llmInfo.ready) {
    console.log("Немає LLM_API_KEY: додайте ключ у .env або поставте LLM_PROVIDER=demo.");
  }
  return {
    client,
    info: llmInfo,
    mailer: createMailer(mail),
    mailReady,
    port,
    appUrl,
    authSecret,
    google,
  };
}

let current = setUp();
const db = openDatabase(DATA_FILE);
const workspaces = new Workspaces({
  db,
  llm: { complete: (messages) => current.client.complete(messages) },
  generate: createFakeGenerator(),
});
const { appUrl, google } = current;
const mailReady = () => current.mailReady;
const sharing = new Sharing({ db, appUrl, mailReady, mailer: () => current.mailer });
const auth = await createAuth({
  db,
  secret: current.authSecret,
  appUrl,
  google,
  onVerified: (email) => sharing.notify(email),
  mailReady,
  mailer: () => current.mailer,
});
const app = createApp({
  auth,
  workspaces,
  sharing,
  signInOptions: { google: google !== undefined },
  llmInfo: () => current.info,
  mailReady,
});

// `tsx watch` ignores dotfiles even with --include, so pick up a new key here.
// Everything except PORT, APP_URL, BETTER_AUTH_SECRET and GOOGLE_* applies at once, without interrupting generation.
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
