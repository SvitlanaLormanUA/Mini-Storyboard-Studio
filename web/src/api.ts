import { ROUTES, type Action, type Api, type ApiResult } from "../../shared/api.ts";

const NO_SERVER = "Сервер не відповідає. Перевірте, чи запущено npm run dev.";

/** Runs any action from the shared contract; throws an Error with a text for Anya. */
export async function call<A extends Action>(
  action: A,
  params: Api[A]["params"],
  body: Api[A]["body"],
): Promise<Api[A]["data"]> {
  const { method, path } = ROUTES[action];
  const values: Record<string, string> = params;
  const url = path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(values[name] ?? ""));

  let result: ApiResult<Api[A]["data"]>;
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    result = await response.json();
  } catch {
    throw new Error(NO_SERVER);
  }
  if ("error" in result) throw new Error(result.error.message);
  return result.data;
}
