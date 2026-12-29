import type { ReactNode } from "react";
import type { Shot, Take } from "../../../shared/types.ts";
import { TakeImage } from "./TakeImage.tsx";

interface Props {
  shot: Shot;
  takes: Take[];
  active: Take | undefined;
  isNew: (take: Take) => boolean;
  onSelect: (takeId: string) => void;
  children: ReactNode;
}

const BADGE = "absolute inset-x-0 bottom-0 text-[11px] leading-4";

/** Fixed height: arriving takes and errors never move the page. */
export function TakeStrip({ shot, takes, active, isNew, onSelect, children }: Props) {
  return (
    <div className="flex h-18 items-center gap-1.5 overflow-x-auto px-0.75">
      {takes.map((take, i) => {
        const approved = take.id === shot.approvedTakeId;
        const fresh = isNew(take);
        return (
          <button
            key={take.id}
            type="button"
            className="relative h-16 w-9 shrink-0 cursor-pointer bg-slate-900 aria-pressed:ring-3 aria-pressed:ring-foreground"
            aria-pressed={take.id === shot.selectedTakeId}
            aria-label={`Дубль ${i + 1}${fresh ? ", новий" : ""}${approved ? ", апрувнутий" : ""}`}
            onClick={() => onSelect(take.id)}
          >
            <TakeImage take={take} alt="" compact />
            {fresh && <span className={`${BADGE} bg-amber-400 text-slate-950`}>новий</span>}
            {approved && <span className={`${BADGE} bg-green-700 text-white`}>✓</span>}
          </button>
        );
      })}
      {active && takes.length > 0 && (
        <span
          className={`h-16 w-9 shrink-0 border ${
            active.status === "generating"
              ? "animate-pulse border-blue-600 bg-blue-50 dark:border-blue-500 dark:bg-blue-950"
              : "border-dashed border-slate-400 bg-muted dark:border-slate-500"
          }`}
        />
      )}
      <p className="min-w-32 text-xs text-muted-foreground">{children}</p>
    </div>
  );
}
