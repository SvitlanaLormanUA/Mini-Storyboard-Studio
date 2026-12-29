import { UserError } from "../errors.ts";

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Llm {
  complete(messages: Message[]): Promise<string>;
}

interface Options {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

/** Seconds. A longer wait means a daily limit: better to say so at once. */
const MAX_RATE_LIMIT_WAIT = 60;

export function createLlmClient({ baseUrl, apiKey, model, timeoutMs = 90_000 }: Options): Llm {
  return {
    async complete(messages) {
      if (!apiKey) {
        throw new UserError(
          503,
          "Немає ключа LLM. Додайте LLM_API_KEY у файл .env і спробуйте ще раз.",
        );
      }

      const send = () =>
        fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages, response_format: { type: "json_object" } }),
          signal: AbortSignal.timeout(timeoutMs),
        });

      let response: Response;
      let body: string;
      try {
        response = await send();
        // Free plans count tokens per minute, and a repair easily hits that limit.
        const wait = Number(response.headers.get("retry-after"));
        if (response.status === 429 && wait > 0 && wait <= MAX_RATE_LIMIT_WAIT) {
          await response.body?.cancel();
          await new Promise((resolve) => setTimeout(resolve, wait * 1000));
          response = await send();
        }
        body = await response.text();
      } catch (error) {
        const timedOut = error instanceof Error && error.name === "TimeoutError";
        throw new UserError(
          502,
          timedOut
            ? `LLM не відповів за ${timeoutMs / 1000} с. Спробуйте ще раз.`
            : "Не вдалося з'єднатися з LLM. Перевірте інтернет і спробуйте ще раз.",
        );
      }

      const rejected = readRejectedJson(body);
      if (rejected !== null) return rejected;

      if (!response.ok) {
        console.error(`LLM HTTP ${response.status}: ${body.slice(0, 500)}`);
        throw new UserError(502, explainStatus(response.status, model));
      }

      const content = readContent(body);
      if (!content) throw new UserError(502, "LLM повернув порожню відповідь. Спробуйте ще раз.");
      return content;
    },
  };
}

/**
 * Groq checks JSON itself and answers 400 when the model wrote something else. That is a
 * bad answer, not a bad request, so it goes to our validation and gets a repair try.
 */
function readRejectedJson(body: string): string | null {
  try {
    const error = JSON.parse(body)?.error;
    if (error?.code !== "json_validate_failed") return null;
    return error.failed_generation || "(no JSON)";
  } catch {
    return null;
  }
}

function readContent(body: string): string | null {
  try {
    const content = JSON.parse(body)?.choices?.[0]?.message?.content;
    return typeof content === "string" && content.trim() ? content : null;
  } catch {
    return null;
  }
}

function explainStatus(status: number, model: string): string {
  if (status === 401 || status === 403) {
    return "LLM не прийняв ключ. Перевірте LLM_API_KEY у файлі .env.";
  }
  if (status === 404) {
    return `Модель «${model}» недоступна. Вкажіть іншу в LLM_MODEL у файлі .env.`;
  }
  if (status === 429) {
    return "Вичерпано безкоштовний ліміт LLM. Зачекайте хвилину і спробуйте ще раз.";
  }
  if (status >= 500) return "Сервіс LLM зараз перевантажений. Спробуйте ще раз за хвилину.";
  return `LLM відхилив запит (код ${status}). Перевірте LLM_API_KEY і LLM_MODEL у файлі .env.`;
}
