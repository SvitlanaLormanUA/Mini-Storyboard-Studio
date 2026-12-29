import { useState } from "react";
import { MIN_PASSWORD } from "../../../shared/types.ts";
import { resetPassword } from "../auth.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { Input } from "../ui/shadcn/input.tsx";
import { AccountPage } from "./AccountPage.tsx";

/** The token of a link from a letter, or undefined for any other address. */
export const readResetToken = (hash: string) => hash.match(/^reset=([\w-]+)$/)?.[1];

/** Loads the page anew without the used link. */
const leave = () => location.replace("/");

export function ResetPassword({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <AccountPage title="Пароль змінено" hint="Увійдіть із новим паролем.">
        <Button type="button" onClick={leave}>
          Увійти
        </Button>
      </AccountPage>
    );
  }

  return (
    <AccountPage title="Новий пароль" hint="Після зміни ви вийдете з акаунта на всіх пристроях.">
      <form
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setSending(true);
          try {
            await resetPassword(token, password);
            setDone(true);
          } catch (cause) {
            setError((cause as Error).message);
            setSending(false);
          }
        }}
      >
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
            maxLength={128}
            required
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <p className="min-h-6 text-red-700 dark:text-red-400" role="alert">
          {error}
        </p>
        <Button type="submit" disabled={sending}>
          Зберегти пароль
        </Button>
      </form>
      <Button
        type="button"
        variant="link"
        className="h-auto justify-self-center p-0"
        onClick={leave}
      >
        На сторінку входу
      </Button>
    </AccountPage>
  );
}
