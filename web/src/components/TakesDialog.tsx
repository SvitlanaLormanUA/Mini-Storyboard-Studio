import { activeTake } from "../../../shared/status.ts";
import type { Shot, Take } from "../../../shared/types.ts";
import { TakeImage } from "./TakeImage.tsx";
import { Button } from "../ui/shadcn/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/shadcn/dialog.tsx";

interface Props {
  shot: Shot;
  takes: Take[];
  /** Prompt the shot would use now; a take with another one predates the edits. */
  prompt: string;
  /** Missing when the scene is only shown. */
  onApprove?: ((takeId: string) => Promise<boolean>) | undefined;
  onClose: () => void;
}

/** Takes side by side at a size where they can actually be compared. */
export function TakesDialog({ shot, takes, prompt, onApprove, onClose }: Props) {
  const generating = activeTake(shot) !== undefined;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Дублі шота {shot.n}</DialogTitle>
          <DialogDescription>{shot.action}</DialogDescription>
          {generating && onApprove && (
            <p>Генерується новий дубль. Апрувнути можна буде, коли він закінчиться.</p>
          )}
        </DialogHeader>
        <ul className="flex gap-5 overflow-x-auto p-1">
          {takes.map((take, i) => (
            <li key={take.id} className="grid w-60 shrink-0 gap-2">
              <div className="aspect-9/16 bg-slate-900">
                <TakeImage take={take} alt={`Дубль ${i + 1}`} />
              </div>
              <p>
                Дубль {i + 1}
                {take.prompt !== prompt && (
                  <span className="text-sm text-muted-foreground">, до правок шота</span>
                )}
              </p>
              {take.id === shot.approvedTakeId ? (
                <strong className="flex min-h-9 items-center text-green-700 dark:text-green-400">
                  ✓ Апрувнуто
                </strong>
              ) : onApprove ? (
                <Button
                  type="button"
                  variant="success"
                  disabled={generating}
                  onClick={async () => {
                    if (await onApprove(take.id)) onClose();
                  }}
                >
                  Апрув
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
