import type { User } from "../../../shared/types.ts";
import { Button } from "../ui/shadcn/button.tsx";
import { SendVerification } from "./VerifyEmail.tsx";

/** A link to a scene that this user can't open, at least not yet. */
export function SceneUnavailable({ user, onLeave }: { user: User; onLeave: () => void }) {
  return (
    <main className="mx-auto grid max-w-xl justify-items-start gap-4 px-4 pt-16">
      <h1 className="text-2xl font-semibold">Цю сцену зараз не відкрити</h1>
      {user.verified ? (
        <p className="wrap-anywhere">
          Її немає, або до неї не має доступу {user.email}. Попросіть автора запросити саме цю
          пошту.
        </p>
      ) : (
        <>
          <p className="wrap-anywhere">
            Якщо з вами нею поділилися, підтвердьте пошту {user.email}: відкрийте посилання з листа.
            Після цього сцена з'явиться тут сама.
          </p>
          <SendVerification email={user.email} />
        </>
      )}
      <Button type="button" variant="link" className="h-auto p-0" onClick={onLeave}>
        До моїх сцен
      </Button>
    </main>
  );
}
