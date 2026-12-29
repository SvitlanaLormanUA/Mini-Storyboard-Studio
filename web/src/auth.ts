import { createAuthClient } from "better-auth/client";
import { MIN_PASSWORD, type SignInOptions } from "../../shared/types.ts";

const client = createAuthClient();

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Неправильна пошта або пароль.",
  INVALID_EMAIL: "Перевірте пошту: має бути як name@example.com.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Акаунт із цією поштою вже є. Увійдіть.",
  PASSWORD_TOO_SHORT: `Пароль закороткий: потрібно щонайменше ${MIN_PASSWORD} символів.`,
  PASSWORD_TOO_LONG: "Пароль задовгий: не більше 128 символів.",
  INVALID_TOKEN: "Посилання вже використано або воно застаріло. Попросіть новий лист.",
  TOKEN_EXPIRED: "Посилання застаріло. Попросіть новий лист.",
};

interface Failure {
  code?: string | undefined;
  status: number;
}

/** Better Auth answers in English and in its own shape: turns that into an Error for Anya. */
async function check(request: Promise<{ error: Failure | null }>): Promise<void> {
  let error: Failure | null;
  try {
    ({ error } = await request);
  } catch {
    throw new Error("Сервер не відповідає. Перевірте, чи запущено npm run dev.");
  }
  if (!error) return;
  if (error.status === 429)
    throw new Error("Забагато спроб. Зачекайте хвилину і спробуйте ще раз.");
  throw new Error(MESSAGES[error.code ?? ""] ?? "Не вдалося. Перевірте дані і спробуйте ще раз.");
}

type Credentials = { email: string; password: string };

export const signIn = (input: Credentials) => check(client.signIn.email(input));
/** Better Auth requires a name, but the studio has no use for it. */
export const signUp = (input: Credentials) =>
  check(client.signUp.email({ ...input, name: input.email }));
export const signOut = () => check(client.signOut());
export const requestReset = (email: string) => check(client.requestPasswordReset({ email }));
export const resetPassword = (token: string, newPassword: string) =>
  check(client.resetPassword({ token, newPassword }));
export const verifyEmail = (token: string) => check(client.verifyEmail({ query: { token } }));
export const sendVerification = (email: string) => check(client.sendVerificationEmail({ email }));

/** Leaves for Google; it brings the user back to the same address. */
export const signInWithGoogle = () =>
  check(
    client.signIn.social({
      provider: "google",
      callbackURL: `/${location.hash}`,
      errorCallbackURL: "/",
    }),
  );

export async function getSignInOptions(): Promise<SignInOptions> {
  const response = await fetch("/api/sign-in-options");
  return (await response.json()).data;
}

/** Why Google has brought the user back without signing them in; shown once. */
export function takeGoogleError(): string | null {
  const code = new URLSearchParams(location.search).get("error");
  if (!code) return null;
  if (code === "account_not_linked") {
    return "Акаунт із цією поштою вже є, але пошту не підтверджено. Увійдіть із паролем і відкрийте посилання з листа, тоді працюватиме й Google.";
  }
  if (code === "access_denied") return "Вхід через Google скасовано.";
  return "Не вдалося увійти через Google. Спробуйте ще раз або увійдіть із паролем.";
}
