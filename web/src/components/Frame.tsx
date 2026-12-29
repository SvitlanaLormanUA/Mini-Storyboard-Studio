import { useState } from "react";
import type { Shot, Take } from "../../../shared/types.ts";
import { useNow } from "../hooks.ts";
import { TakeImage } from "./TakeImage.tsx";

interface Props {
  shot: Shot;
  selected: Take | undefined;
  active: Take | undefined;
  failed: Take | undefined;
  position: number | undefined;
  readOnly: boolean;
  onOpen: () => void;
}

const EMPTY =
  "flex aspect-9/16 flex-col items-center justify-center gap-1 self-start border p-2.5 text-center text-sm";
const NEUTRAL =
  "border-dashed border-slate-400 bg-muted/50 text-muted-foreground dark:border-slate-500";

/** The 9:16 picture area. Always the same size, whatever is inside. */
export function Frame({ shot, selected, active, failed, position, readOnly, onOpen }: Props) {
  const approved = selected !== undefined && selected.id === shot.approvedTakeId;
  const [approvedOnLoad] = useState(approved);

  if (selected) {
    return (
      <div className="relative aspect-9/16 self-start bg-slate-900">
        <button
          type="button"
          className="block size-full cursor-zoom-in"
          aria-label={`Відкрити дублі шота ${shot.n} великими`}
          onClick={onOpen}
        >
          <TakeImage key={selected.id} take={selected} alt={shot.action} />
        </button>
        {active && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-blue-600 p-1 text-center text-xs text-white">
            <Waiting take={active} position={position} short />
          </span>
        )}
        {approved && <PencilMark animate={!approvedOnLoad} />}
      </div>
    );
  }
  if (active) {
    const running = active.status === "generating";
    return (
      <div
        className={`${EMPTY} ${running ? "border-blue-600 bg-blue-50/50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300" : NEUTRAL}`}
      >
        <Waiting take={active} position={readOnly ? undefined : position} />
      </div>
    );
  }
  if (failed) {
    return (
      <div
        role="alert"
        className={`${EMPTY} border-red-700 bg-red-50/40 text-red-700 dark:border-red-500 dark:bg-red-950/40 dark:text-red-300`}
      >
        <strong>Кадр не вийшов</strong>
        <span>
          {failed.error} {!readOnly && "Натисніть «Спробувати ще раз»."}
        </span>
      </div>
    );
  }
  return <div className={`${EMPTY} ${NEUTRAL}`}>Кадру ще немає</div>;
}

interface WaitingProps {
  take: Take;
  position: number | undefined;
  short?: boolean;
}

function Waiting({ take, position, short }: WaitingProps) {
  const running = take.status === "generating";
  const now = useNow(running);
  const seconds = Math.max(0, Math.floor((now - (take.startedAt ?? now)) / 1000));

  if (short) return running ? `Новий дубль, ${seconds} с` : "Новий дубль чекає";
  return running ? (
    <>
      <strong className="text-2xl tabular-nums">{seconds} с</strong>
      <span>Зазвичай 5–20 с</span>
    </>
  ) : (
    <>
      <strong>{position ? `${position}-й у вашій черзі` : "Чекає в черзі"}</strong>
      <span>Запуститься сам</span>
    </>
  );
}

/** Editors circle the chosen frame on a contact sheet with a grease pencil. */
function PencilMark({ animate }: { animate: boolean }) {
  return (
    <svg
      className="pointer-events-none absolute -inset-1.25 h-[calc(100%+0.625rem)] w-[calc(100%+0.625rem)]"
      viewBox="0 0 90 160"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        className={`fill-none stroke-green-400 stroke-3 [stroke-dasharray:1] [stroke-linecap:round] ${animate ? "animate-draw" : ""}`}
        pathLength={1}
        d="M12 9 C34 4 64 5 81 8 C86 40 84 112 82 151 C58 156 28 155 8 152 C4 112 5 46 8 6 C16 3 26 4 34 6"
      />
    </svg>
  );
}
