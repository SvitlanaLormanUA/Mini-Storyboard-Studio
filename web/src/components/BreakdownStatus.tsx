import type { Breakdown, Issue } from "../../../shared/types.ts";
import { useNow } from "../hooks.ts";
import { plural } from "../text.ts";
import { Notice } from "./Notice.tsx";
import { Button } from "../ui/shadcn/button.tsx";

const LAYOUT =
  "mx-auto grid max-w-6xl gap-x-12 gap-y-6 px-4 pt-4 pb-16 md:grid-cols-[7fr_3fr] md:px-7";

export function IssueList({ issues }: { issues: Issue[] }) {
  return (
    <ul className="mt-2 space-y-1">
      {issues.map((issue, i) => (
        <li key={i}>
          {issue.shot !== null && <strong>Шот {issue.shot}. </strong>}
          {issue.message}
        </li>
      ))}
    </ul>
  );
}

interface RunningProps {
  breakdown: Extract<Breakdown, { status: "running" }>;
  text: string;
}

export function BreakdownRunning({ breakdown, text }: RunningProps) {
  const now = useNow(true);
  const seconds = Math.max(0, Math.round((now - breakdown.startedAt) / 1000));
  const { repair, issues } = breakdown;

  return (
    <main className={LAYOUT}>
      <section className="grid content-start gap-4">
        <h1 className="text-2xl font-semibold" role="status">
          {repair ? "LLM виправляє помилки" : "Ділимо сцену на шоти"}
        </h1>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-300 dark:bg-slate-700">
          <div className="h-full w-[30%] animate-slide rounded-full bg-blue-600" />
        </div>
        <p>
          Минуло {seconds} с. Зазвичай це до хвилини. Сторінку можна закрити, результат збережеться.
        </p>
        {repair > 0 && (
          <Notice>
            <strong>
              Перевірка знайшла {plural(issues.length, "помилку", "помилки", "помилок")}.
              Виправлення {repair} з 2.
            </strong>
            <IssueList issues={issues} />
          </Notice>
        )}
      </section>
      <pre className="max-h-[60vh] overflow-auto bg-background p-4 font-script text-sm leading-snug whitespace-pre-wrap text-muted-foreground">
        {text}
      </pre>
    </main>
  );
}

interface FailedProps {
  breakdown: Extract<Breakdown, { status: "failed" }>;
  onRetry: () => void;
  onEdit: () => void;
}

export function BreakdownFailed({ breakdown, onRetry, onEdit }: FailedProps) {
  return (
    <main className={LAYOUT}>
      <section className="grid content-start gap-4">
        <h1 className="text-2xl font-semibold">Не вдалося розбити сцену</h1>
        <Notice tone="error">
          <strong>{breakdown.message}</strong>
          {breakdown.issues.length > 0 && <IssueList issues={breakdown.issues} />}
        </Notice>
        <p>
          {breakdown.reason === "validation"
            ? "Спробуйте ще раз: LLM щоразу відповідає трохи інакше. Якщо не допоможе, поділіть довгі репліки в тексті або вставте сцену частинами."
            : "Текст сцени збережено."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onRetry}>
            Спробувати ще раз
          </Button>
          <Button type="button" variant="outline" onClick={onEdit}>
            Змінити текст сцени
          </Button>
        </div>
      </section>
    </main>
  );
}
