import { useState } from "react";
import { sendVerification, verifyEmail } from "../auth.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { AccountPage } from "./AccountPage.tsx";

/** The token of a link from a letter, or undefined for any other address. */
export const readVerifyToken = (hash: string) => hash.match(/^verify=([\w.-]+)$/)?.[1];

/** Loads the page anew without the used link. */
const leave = () => location.replace("/");

/** A button and not an automatic check: mail scanners open links on their own. */
export function VerifyEmail({ token }: { token: string }) {
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setSending(true);
    try {
      await verifyEmail(token);
      setDone(true);
    } catch (cause) {
      setError((cause as Error).message);
      setSending(false);
    }
  };

  if (done) {
    return (
      <AccountPage title="Пошту підтверджено" hint="Тепер можна ділитися сценами й дивитися чужі.">
        <Button type="button" onClick={leave}>
          До студії
        </Button>
      </AccountPage>
    );
  }
  return (
    <AccountPage
      title="Підтвердження пошти"
      hint="Натисніть кнопку, якщо це ви створили акаунт у Mini Storyboard Studio."
    >
      <p className="min-h-6 text-red-700 dark:text-red-400" role="alert">
        {error}
      </p>
      <Button type="button" disabled={sending} onClick={confirm}>
        Підтвердити пошту
      </Button>
    </AccountPage>
  );
}

/** Asks for a new letter where a confirmed email is needed. */
export function SendVerification({ email }: { email: string }) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const send = async () => {
    setSending(true);
    try {
      await sendVerification(email);
      setResult("Лист надіслано. Якщо його немає, перевірте спам.");
    } catch (cause) {
      setResult((cause as Error).message);
    }
    setSending(false);
  };

  return (
    <div className="grid justify-items-start gap-2">
      <Button type="button" variant="outline" disabled={sending} onClick={send}>
        Надіслати лист
      </Button>
      <p className="min-h-6 text-muted-foreground" role="status">
        {result}
      </p>
    </div>
  );
}
