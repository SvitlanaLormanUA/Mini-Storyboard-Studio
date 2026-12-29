import { useState } from "react";
import { MIN_PASSWORD } from "../../../shared/types.ts";
import { call } from "../api.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { Input } from "../ui/shadcn/input.tsx";
import { AccountPage } from "./AccountPage.tsx";

/** What a link from a letter opens, or null for any other address. */
export function readEmailLink(hash: string) {
  const match = hash.match(/^(verify|reset)=([\w-]+)$/);
  return match && { kind: match[1] as "verify" | "reset", token: match[2] as string };
}

/** Loads the page anew without the used link, with whatever session there is now. */
const openStudio = () => location.replace("/");

export function EmailLink({ kind, token }: NonNullable<ReturnType<typeof readEmailLink>>) {
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    try {
      if (kind === "reset") {
        await call("resetPassword", {}, { token, password });
        openStudio();
      } else {
        await call("verifyEmail", {}, { token });
        setDone(true);
      }
    } catch (cause) {
      setError((cause as Error).message);
      setSending(false);
    }
  };

  if (done) {
    return (
      <AccountPage title="Пошту підтверджено" hint="Тепер ви зможете відновити пароль.">
        <Button type="button" onClick={openStudio}>
          До студії
        </Button>
      </AccountPage>
    );
  }

  // A button even for confirming: mail scanners open links on their own.
  return (
    <AccountPage
      title={kind === "reset" ? "Новий пароль" : "Підтвердження пошти"}
      hint={
        kind === "reset"
          ? "Після зміни ви вийдете з акаунта на всіх інших пристроях."
          : "Натисніть кнопку, щоб підтвердити, що ця пошта ваша."
      }
    >
      <form className="grid gap-4" onSubmit={submit}>
        {kind === "reset" && (
          <label className="grid gap-1.5">
            <span className="font-medium">
              Пароль
              <span className="font-normal text-muted-foreground">
                , щонайменше {MIN_PASSWORD} символів
              </span>
            </span>
            <Input
              type="password"
              autoComplete="new-password"
              maxLength={200}
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        <p className="min-h-6 text-red-700 dark:text-red-400" role="alert">
          {error}
        </p>
        <Button type="submit" disabled={sending}>
          {kind === "reset" ? "Зберегти й увійти" : "Підтвердити пошту"}
        </Button>
      </form>
      <Button
        type="button"
        variant="link"
        className="h-auto justify-self-start p-0"
        onClick={openStudio}
      >
        До студії
      </Button>
    </AccountPage>
  );
}
