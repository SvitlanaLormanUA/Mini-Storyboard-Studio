import { useState } from "react";
import { MIN_PASSWORD } from "../../../shared/types.ts";
import { call } from "../api.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { Input } from "../ui/shadcn/input.tsx";
import { ThemeButton } from "./ThemeButton.tsx";

const MODES = {
  login: { title: "Вхід", submit: "Увійти", question: "Ще немає акаунта?", other: "Створити" },
  register: {
    title: "Новий акаунт",
    submit: "Створити акаунт",
    question: "Уже є акаунт?",
    other: "Увійти",
  },
} as const;

export function SignIn({ onSignIn }: { onSignIn: () => void }) {
  const [mode, setMode] = useState<keyof typeof MODES>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { title, submit, question, other } = MODES[mode];

  return (
    <>
      <header className="flex min-h-14 items-center justify-between px-4 py-2 md:px-7">
        <span className="font-semibold">Mini Storyboard Studio</span>
        <ThemeButton />
      </header>
      <main className="mx-auto grid max-w-sm gap-6 px-4 pt-16">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-muted-foreground">Ваші сцени й персонажів бачите лише ви.</p>
        </div>
        <form
          className="grid gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setSending(true);
            try {
              await call(mode, {}, { email, password });
              onSignIn();
            } catch (cause) {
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
              maxLength={200}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <p className="min-h-6 text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
          <Button type="submit" disabled={sending}>
            {submit}
          </Button>
        </form>
        <p className="text-muted-foreground">
          {question}{" "}
          <Button
            type="button"
            variant="link"
            className="h-auto p-0"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setError(null);
            }}
          >
            {other}
          </Button>
        </p>
      </main>
    </>
  );
}
