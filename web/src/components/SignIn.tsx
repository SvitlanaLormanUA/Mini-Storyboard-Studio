import { useEffect, useState } from "react";
import { MIN_PASSWORD } from "../../../shared/types.ts";
import {
  getSignInOptions,
  requestReset,
  signIn,
  signInWithGoogle,
  signUp,
  takeGoogleError,
} from "../auth.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { Input } from "../ui/shadcn/input.tsx";
import { AccountPage } from "./AccountPage.tsx";

const MODES = {
  login: { title: "Вхід", submit: "Увійти", question: "Ще немає акаунта?", other: "Створити" },
  register: {
    title: "Новий акаунт",
    submit: "Створити акаунт",
    question: "Уже є акаунт?",
    other: "Увійти",
  },
  forgot: {
    title: "Відновлення пароля",
    submit: "Надіслати лист",
    question: "Згадали пароль?",
    other: "Увійти",
  },
} as const;

export function SignIn({ onSignIn }: { onSignIn: () => void }) {
  const [mode, setMode] = useState<keyof typeof MODES>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(takeGoogleError);
  const [google, setGoogle] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const { title, submit, question, other } = MODES[mode];

  useEffect(() => {
    // The error has been read: a reload must not show it again.
    if (location.search) history.replaceState(null, "", `/${location.hash}`);
    // Without an answer there is just no button; the password form reports a dead server.
    getSignInOptions().then(
      (options) => setGoogle(options.google),
      () => {},
    );
  }, []);

  const switchTo = (next: keyof typeof MODES) => {
    setMode(next);
    setError(null);
    setSent(null);
  };

  return (
    <AccountPage
      title={title}
      hint={
        mode === "forgot"
          ? "Надішлемо посилання, за яким можна задати новий пароль."
          : "Ваші сцени й персонажів бачите лише ви й ті, з ким поділитеся."
      }
    >
      <form
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setSending(true);
          try {
            if (mode === "forgot") {
              await requestReset(email);
              // Says the same whether or not there is such an account.
              setSent(
                "Якщо акаунт із цією поштою є, лист уже в дорозі. Перевірте й спам. Якщо пошту на сервері не налаштовано, посилання буде в його терміналі.",
              );
              setError(null);
              setSending(false);
              return;
            }
            await (mode === "login" ? signIn : signUp)({ email, password });
            onSignIn();
          } catch (cause) {
            setSent(null);
            setError((cause as Error).message);
            setSending(false);
          }
        }}
      >
        <label className="grid gap-1.5">
          <span className="font-medium">Пошта</span>
          <Input
            type="email"
            autoComplete="username"
            maxLength={254}
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {mode !== "forgot" && (
          <label className="grid gap-1.5">
            <span className="font-medium">
              Пароль
              {mode === "register" && (
                <span className="font-normal text-muted-foreground">
                  , щонайменше {MIN_PASSWORD} символів
                </span>
              )}
            </span>
            <Input
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              maxLength={128}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        <div className="min-h-6">
          <p className="text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
          <p role="status">{sent}</p>
        </div>
        <Button type="submit" disabled={sending}>
          {submit}
        </Button>
      </form>
      {google && mode !== "forgot" && (
        <Button
          type="button"
          variant="outline"
          onClick={() => signInWithGoogle().catch((cause: Error) => setError(cause.message))}
        >
          <GoogleLogo /> Увійти через Google
        </Button>
      )}
      {mode === "login" && (
        <Button
          type="button"
          variant="link"
          className="h-auto justify-self-center p-0"
          onClick={() => switchTo("forgot")}
        >
          Забули пароль?
        </Button>
      )}
      <p className="text-center text-muted-foreground">
        {question}{" "}
        <Button
          type="button"
          variant="link"
          className="h-auto p-0"
          onClick={() => switchTo(mode === "login" ? "register" : "login")}
        >
          {other}
        </Button>
      </p>
    </AccountPage>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8a10.1 10.1 0 0 1-4.4 6.6v5.5h7.1c4.200-3.800 6.600-9.500 6.600-16.100z"
      />
      <path
        fill="#34A853"
        d="M24 46c5.900 0 10.900-2 14.500-5.400l-7.100-5.500c-2 1.300-4.500 2.100-7.400 2.100-5.700 0-10.500-3.800-12.300-9H4.300v5.700A22 22 0 0 0 24 46z"
      />
      <path
        fill="#FBBC05"
        d="M11.700 28.200a13.200 13.200 0 0 1 0-8.400v-5.700H4.300a22 22 0 0 0 0 19.800l7.400-5.700z"
      />
      <path
        fill="#EA4335"
        d="M24 10.800c3.200 0 6.100 1.100 8.400 3.300l6.300-6.300A22 22 0 0 0 4.300 14.100l7.400 5.700c1.800-5.200 6.600-9 12.300-9z"
      />
    </svg>
  );
}
