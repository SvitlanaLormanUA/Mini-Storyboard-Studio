import { useState } from "react";
import type { User } from "../../../shared/types.ts";
import { call } from "../api.ts";
import type { Act } from "../hooks.ts";
import { letterSent } from "../text.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { Notice } from "./Notice.tsx";

/** Doesn't stop the work: an unconfirmed email only means the password can be lost for good. */
export function VerifyNotice({ user, act }: { user: User; act: Act }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const send = async () => {
    setSending(true);
    await act(async () => setSent(letterSent(await call("sendVerification", {}, {}))));
    setSending(false);
  };

  return (
    <div className="px-4 pb-2 md:px-7">
      <Notice>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 basis-64 wrap-anywhere" role="status">
            {sent ??
              `Підтвердіть пошту ${user.email}: якщо в ній помилка, пароль не вдасться відновити.`}
          </p>
          <Button type="button" variant="outline" size="sm" disabled={sending} onClick={send}>
            {sent ? "Надіслати ще раз" : "Надіслати лист"}
          </Button>
        </div>
      </Notice>
    </div>
  );
}
