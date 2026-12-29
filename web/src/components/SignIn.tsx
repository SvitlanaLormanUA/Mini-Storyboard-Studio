import { useState } from "react";
import { MIN_PASSWORD } from "../../../shared/types.ts";
import { requestReset, signIn, signUp } from "../auth.ts";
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
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const { title, submit, question, other } = MODES[mode];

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
          : "Ваші сцени й персонажів бачите лише ви."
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
      {mode === "login" && (
        <Button
          type="button"
          variant="link"
          className="h-auto justify-self-start p-0"
          onClick={() => switchTo("forgot")}
        >
          Забули пароль?
        </Button>
      )}
      <p className="text-muted-foreground">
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
