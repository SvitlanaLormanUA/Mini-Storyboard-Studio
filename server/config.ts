import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import type { LlmInfo } from "../shared/types.ts";
import type { MailConfig } from "./mailer.ts";

const ROOT = join(import.meta.dirname, "..");
export const ENV_FILE = join(ROOT, ".env");
export const DATA_FILE = join(ROOT, "data", "studio.db");
const SECRET_FILE = join(ROOT, "data", "auth-secret");

/** All three speak the OpenAI chat-completions protocol, so one client is enough. */
const PROVIDERS = {
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-3.8-flash",
  },
  groq: { baseUrl: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openrouter/free" },
} as const;

/** Reads .env anew on every call; real environment variables win over the file. */
export function readConfig() {
  const file = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, "utf8")) : {};
  const get = (name: string) => (process.env[name] ?? file[name])?.trim() || undefined;

  const provider = get("LLM_PROVIDER")?.toLowerCase() ?? "gemini";
  const preset = PROVIDERS[provider as keyof typeof PROVIDERS];
  const demo = provider === "demo";
  if (!preset && !demo) {
    throw new Error(
      `LLM_PROVIDER="${provider}" не підтримується. Можна: ${Object.keys(PROVIDERS).join(", ")}, demo.`,
    );
  }

  const apiKey = get("LLM_API_KEY") ?? "";
  const model = demo ? "demo" : (get("LLM_MODEL") ?? preset.model);
  return {
    port: Number(get("PORT")) || 3001,
    llm: { baseUrl: get("LLM_BASE_URL") ?? preset?.baseUrl ?? "", apiKey, model },
    mail: {
      smtpUrl: get("SMTP_URL") ?? "",
      from: get("MAIL_FROM") ?? "Mini Storyboard Studio <noreply@localhost>",
    } satisfies MailConfig,
    mailReady: get("SMTP_URL") !== undefined,
    appUrl: (get("APP_URL") ?? "http://localhost:5173").replace(/\/+$/, ""),
    google:
      get("GOOGLE_CLIENT_ID") && get("GOOGLE_CLIENT_SECRET")
        ? { clientId: get("GOOGLE_CLIENT_ID")!, clientSecret: get("GOOGLE_CLIENT_SECRET")! }
        : undefined,
    authSecret: get("BETTER_AUTH_SECRET") ?? ownSecret(),
    llmInfo: { provider, model, demo, ready: demo || apiKey !== "" } satisfies LlmInfo,
  };
}

/** Made up on the first start and kept, so a restart doesn't sign everyone out. */
function ownSecret(): string {
  if (!existsSync(SECRET_FILE)) {
    mkdirSync(dirname(SECRET_FILE), { recursive: true });
    writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(SECRET_FILE, "utf8");
}
