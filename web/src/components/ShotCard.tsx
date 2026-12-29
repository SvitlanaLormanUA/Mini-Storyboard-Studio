import { useState } from "react";
import { buildImagePrompt } from "../../../shared/prompt.ts";
import {
  activeTake,
  lastTake,
  readyTakes,
  shotStatus,
  type ShotStatus,
} from "../../../shared/status.ts";
import type { Character, Shot } from "../../../shared/types.ts";
import { call } from "../api.ts";
import type { Act } from "../hooks.ts";
import { STATUS } from "../status-view.ts";
import { FRAMING_LABEL } from "../text.ts";
import { Frame } from "./Frame.tsx";
import { ShotEditor } from "./ShotEditor.tsx";
import { ShotText } from "./ShotText.tsx";
import { TakesDialog } from "./TakesDialog.tsx";
import { TakeStrip } from "./TakeStrip.tsx";
import { Button } from "../ui/shadcn/button.tsx";
import { Badge } from "../ui/shadcn/badge.tsx";

interface Props {
  sceneId: string;
  shot: Shot;
  characters: Character[];
  positions: Map<string, number>;
  /** Ids of the takes Anya has already looked at; shared by the whole board. */
  seen: Set<string>;
  editing: boolean;
  readOnly: boolean;
  onEditing: (on: boolean) => void;
  act: Act;
}

export function ShotCard({
  sceneId,
  shot,
  characters,
  positions,
  seen,
  editing,
  readOnly,
  onEditing,
  act,
}: Props) {
  const [comparing, setComparing] = useState(false);

  const status = shotStatus(shot);
  const takes = readyTakes(shot);
  const active = activeTake(shot);
  const last = lastTake(shot);
  const failed = last?.status === "failed" ? last : undefined;
  const selected = takes.find((t) => t.id === shot.selectedTakeId);
  const isApproved = selected !== undefined && selected.id === shot.approvedTakeId;
  const prompt = buildImagePrompt(shot, characters);

  const ref = { sceneId, shotId: shot.id };
  const select = (takeId: string) => {
    seen.add(takeId);
    if (takeId !== shot.selectedTakeId) void act(() => call("selectTake", ref, { takeId }));
  };
  const approve = (takeId: string) => act(() => call("approveTake", ref, { takeId }));
  const compare = () => {
    for (const take of takes) seen.add(take.id);
    setComparing(true);
  };

  return (
    <li
      id={shot.id}
      data-status={status}
      className={`flex min-w-0 scroll-mt-48 flex-col gap-3 rounded-md border bg-card p-3.5 shadow-sm ${STATUS[status].border}`}
    >
      <header className="flex items-center gap-2.5">
        <h2 className="text-2xl leading-none font-semibold tabular-nums">
          <span className="sr-only">Шот </span>
          {shot.n}
        </h2>
        <span className="text-sm text-muted-foreground">
          {shot.duration} с, {FRAMING_LABEL[shot.framing]}
        </span>
        <StatusLabel status={status} />
      </header>

      {editing ? (
        <ShotEditor
          shot={shot}
          characters={characters}
          onCancel={() => onEditing(false)}
          onSave={async (patch) => {
            if (await act(() => call("editShot", ref, patch))) onEditing(false);
          }}
        />
      ) : (
        <div className="grid flex-1 grid-cols-[9rem_minmax(0,1fr)] gap-3.5">
          <Frame
            shot={shot}
            selected={selected}
            active={active}
            failed={failed}
            position={active ? positions.get(active.id) : undefined}
            readOnly={readOnly}
            onOpen={compare}
          />
          <ShotText
            shot={shot}
            characters={characters}
            onEdit={readOnly ? undefined : () => onEditing(true)}
          />
        </div>
      )}

      <TakeStrip
        shot={shot}
        takes={takes}
        active={active}
        isNew={(take) => !seen.has(take.id) && take.id !== shot.selectedTakeId}
        onSelect={readOnly ? compare : select}
      >
        {takes.length === 0 && "Тут з'являться дублі"}
        {failed && takes.length > 0 && (
          <span className="text-red-700 dark:text-red-400">
            Новий дубль не вийшов. {failed.error} Старі на місці.
          </span>
        )}
        {!failed &&
          selected &&
          selected.prompt !== prompt &&
          "Обраний дубль зроблено до правок шота"}
      </TakeStrip>

      {!readOnly && (
        <footer className="grid grid-cols-2 gap-2 *:h-auto *:min-h-9 *:py-1.5 *:whitespace-normal">
          <Button
            type="button"
            variant={failed && takes.length === 0 ? "default" : "outline"}
            disabled={active !== undefined}
            onClick={() => act(() => call("generateTake", ref, {}))}
          >
            {takes.length > 0 ? "Згенерувати ще раз" : failed ? "Спробувати ще раз" : "Згенерувати"}
          </Button>
          {isApproved ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => act(() => call("removeApproval", ref, {}))}
            >
              Зняти апрув
            </Button>
          ) : (
            <Button
              type="button"
              variant="success"
              disabled={!selected || active !== undefined}
              title={selected && active ? "Дочекайтесь нового дубля" : undefined}
              onClick={() => selected && approve(selected.id)}
            >
              {shot.approvedTakeId ? "Апрувнути цей" : "Апрув"}
            </Button>
          )}
        </footer>
      )}

      {comparing && (
        <TakesDialog
          shot={shot}
          takes={takes}
          prompt={prompt}
          onApprove={readOnly ? undefined : approve}
          onClose={() => setComparing(false)}
        />
      )}
    </li>
  );
}

function StatusLabel({ status }: { status: ShotStatus }) {
  const icon = {
    idle: "○",
    queued: <span className="block size-3 rounded-full border-2 border-dotted" />,
    generating: (
      <span className="block size-3 animate-spin rounded-full border-2 border-r-transparent" />
    ),
    ready: "●",
    failed: "!",
    approved: "✓",
  }[status];
  return (
    <Badge className={`ml-auto rounded-md ${STATUS[status].fill}`}>
      <span aria-hidden="true">{icon}</span>
      {STATUS[status].label}
    </Badge>
  );
}
