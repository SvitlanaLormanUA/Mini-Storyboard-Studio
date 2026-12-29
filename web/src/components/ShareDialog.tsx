import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { User } from "../../../shared/types.ts";
import { call } from "../api.ts";
import { DataList } from "../ui/DataList.tsx";
import { Button } from "../ui/shadcn/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/shadcn/dialog.tsx";
import { Input } from "../ui/shadcn/input.tsx";
import { SendVerification } from "./VerifyEmail.tsx";

interface Props {
  sceneId: string;
  user: User;
  mailReady: boolean;
  /** Emails that already have access. */
  people: string[];
  onClose: () => void;
}

export function ShareDialog({ sceneId, user, mailReady, people, onClose }: Props) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Errors are shown here: the message bar would be behind the dialog. */
  const run = async (action: () => Promise<unknown>) => {
    setSending(true);
    try {
      await action();
      setError(null);
    } catch (cause) {
      setError((cause as Error).message);
    }
    setSending(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Поділитися сценою</DialogTitle>
          <DialogDescription>
            {mailReady
              ? "Людина отримає лист із посиланням."
              : "Сцена з'явиться в акаунті з цією поштою. Лист не надійде, бо пошту на сервері не налаштовано."}{" "}
            Людина бачитиме шоти, кадри й прогрес, але нічого не зможе змінити.
          </DialogDescription>
        </DialogHeader>
        {user.verified ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await call("shareScene", { sceneId }, { email });
                setEmail("");
              });
            }}
          >
            <Input
              type="email"
              required
              maxLength={254}
              placeholder="name@example.com"
              aria-label="Пошта людини"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Button type="submit" disabled={sending}>
              Запросити
            </Button>
          </form>
        ) : (
          <div className="grid gap-3">
            <p className="wrap-anywhere">
              Спершу підтвердьте свою пошту {user.email}: відкрийте посилання з листа.
            </p>
            <SendVerification email={user.email} />
          </div>
        )}
        <p className="min-h-6 text-red-700 dark:text-red-400" role="alert">
          {error}
        </p>
        {people.length > 0 && (
          <section className="grid gap-2">
            <h3 className="font-semibold">Мають доступ</h3>
            <DataList view={{ data: people }} itemKey={(person) => person}>
              {(person) => (
                <div className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate" title={person}>
                    {person}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={`Забрати доступ у ${person}`}
                    title="Забрати доступ"
                    disabled={sending}
                    onClick={() => run(() => call("unshareScene", { sceneId, email: person }, {}))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </DataList>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
