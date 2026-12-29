import { UserPlus } from "lucide-react";
import { shotStatus, type ShotStatus } from "../../../shared/status.ts";
import type { Shot } from "../../../shared/types.ts";
import { STATUS } from "../status-view.ts";
import { nextStep, plural, type Counts } from "../text.ts";
import { Button } from "../ui/shadcn/button.tsx";

interface Props {
  shots: Shot[];
  /** Whose scene it is, if it is only shown. */
  owner: string | undefined;
  onGenerate: (status: "idle" | "failed") => void;
  onShare: () => void;
  onJump: (shotId: string) => void;
}

const LEGEND: ShotStatus[] = ["approved", "ready", "failed", "generating", "queued", "idle"];

export function ProgressPanel({ shots, owner, onGenerate, onShare, onJump }: Props) {
  const counts: Counts = { idle: 0, queued: 0, generating: 0, ready: 0, failed: 0, approved: 0 };
  for (const shot of shots) counts[shotStatus(shot)]++;
  // An approved shot that is getting one more take is still approved.
  const approved = shots.filter((s) => s.approvedTakeId).length;
  const seconds = shots.reduce((sum, s) => sum + s.duration, 0);

  return (
    <section
      aria-label="Прогрес сцени"
      className="sticky top-0 z-10 border-b border-border bg-background px-4 py-3 md:px-7"
    >
      <div className="flex min-h-15 flex-col justify-between gap-x-4 gap-y-2 md:flex-row md:items-center">
        <div>
          <h1 className="text-2xl font-semibold">
            {approved} з {plural(shots.length, "шота", "шотів", "шотів")} апрувнуто
          </h1>
          <p role="status" className="wrap-anywhere">
            {owner ? `Лише перегляд. Автор сцени: ${owner}.` : nextStep(counts)}
          </p>
        </div>
        {!owner && (
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={onShare}>
              <UserPlus /> Поділитися
            </Button>
            {counts.failed > 0 && (
              <Button
                type="button"
                variant="outline"
                className="border-red-300 text-red-700 hover:text-red-700 dark:border-red-800 dark:text-red-400 dark:hover:text-red-400"
                onClick={() => onGenerate("failed")}
              >
                Повторити невдалі ({counts.failed})
              </Button>
            )}
            {counts.idle > 0 && (
              <Button type="button" onClick={() => onGenerate("idle")}>
                {counts.idle === shots.length ? "Згенерувати всі" : "Згенерувати решту"} (
                {counts.idle})
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Width of a segment = seconds of screen time. */}
      <div className="mt-2 flex gap-0.75">
        {shots.map((shot) => {
          const status = shotStatus(shot);
          const label = STATUS[status].label.toLowerCase();
          return (
            <button
              key={shot.id}
              type="button"
              className={`h-7.5 min-w-0 basis-0 cursor-pointer rounded-xs text-xs font-semibold tabular-nums md:text-sm ${STATUS[status].fill} ${status === "generating" ? "animate-pulse" : ""}`}
              style={{ flexGrow: shot.duration }}
              title={`Шот ${shot.n}, ${shot.duration} с: ${label}`}
              aria-label={`Перейти до шота ${shot.n}: ${label}`}
              onClick={() => onJump(shot.id)}
            >
              {shot.n}
            </button>
          );
        })}
      </div>

      <ul className="mt-2 hidden gap-x-4 text-sm md:flex">
        {LEGEND.filter((status) => counts[status] > 0).map((status) => (
          <li key={status} className="flex items-center gap-1.5">
            <span className={`size-3 rounded-xs ${STATUS[status].fill}`} />
            {STATUS[status].label}: {counts[status]}
          </li>
        ))}
        <li className="ml-auto text-muted-foreground">Уся сцена: {seconds} с</li>
      </ul>
    </section>
  );
}
