import { useState } from "react";
import { buildImagePrompt } from "../../../shared/prompt.ts";
import {
  checkShot,
  countWords,
  MAX_DURATION,
  maxWords,
  MIN_DURATION,
} from "../../../shared/rules.ts";
import type { Character, Shot, ShotPatch } from "../../../shared/types.ts";
import { Combobox } from "../ui/Combobox.tsx";
import { Button } from "../ui/shadcn/button.tsx";
import { Input } from "../ui/shadcn/input.tsx";
import { Textarea } from "../ui/shadcn/textarea.tsx";

const NOBODY = "nobody";

interface Props {
  shot: Shot;
  characters: Character[];
  onSave: (patch: ShotPatch) => Promise<void>;
  onCancel: () => void;
}

export function ShotEditor({ shot, characters, onSave, onCancel }: Props) {
  const [action, setAction] = useState(shot.action);
  const [duration, setDuration] = useState(shot.duration);
  const [speaker, setSpeaker] = useState(shot.line?.speaker ?? "");
  const [lineText, setLineText] = useState(shot.line?.text ?? "");
  const [outfits, setOutfits] = useState(shot.outfits);
  const [saving, setSaving] = useState(false);

  /** Not from the character list: the name was typed by hand. */
  const isGuest = speaker !== "" && !characters.some((c) => c.id === speaker);

  const patch: ShotPatch = {
    action: action.trim(),
    duration,
    line: speaker ? { speaker, text: lineText.trim() } : null,
    outfits: Object.fromEntries(
      Object.entries(outfits)
        .map(([key, value]) => [key, value.trim()] as const)
        .filter(([, value]) => value),
    ),
  };
  const draft = { ...shot, ...patch };
  const problems = checkShot(draft, characters).map((issue) => issue.message);
  if (!patch.action) problems.unshift("Опишіть дію.");

  const durations = new Set([shot.duration]);
  for (let s = MIN_DURATION; s <= MAX_DURATION; s++) durations.add(s);

  return (
    <form
      className="grid gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        await onSave(patch);
        setSaving(false);
      }}
    >
      <label className="grid gap-1.5">
        <span className="font-medium">Дія</span>
        <Textarea rows={3} autoFocus value={action} onChange={(e) => setAction(e.target.value)} />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <span className="font-medium">Хто говорить</span>
          <Combobox
            label="Хто говорить"
            canSearch
            creatable
            options={[
              { value: NOBODY, label: "Ніхто" },
              ...characters.map((c) => ({ value: c.id, label: c.name })),
              ...(isGuest ? [{ value: speaker, label: speaker }] : []),
            ]}
            value={speaker || NOBODY}
            onChange={(value) => setSpeaker(value === NOBODY ? "" : value)}
          />
        </div>
        <div className="grid gap-1.5">
          <span className="font-medium">Тривалість</span>
          <Combobox
            label="Тривалість"
            options={[...durations]
              .sort((a, b) => a - b)
              .map((s) => ({ value: String(s), label: `${s} с` }))}
            value={String(duration)}
            onChange={(value) => setDuration(Number(value))}
          />
        </div>
      </div>

      {speaker && (
        <label className="grid gap-1.5">
          <span className="font-medium">
            Репліка, {countWords(lineText)} з {maxWords(duration)} слів
          </span>
          <Textarea
            className="font-script"
            rows={3}
            value={lineText}
            onChange={(e) => setLineText(e.target.value)}
          />
        </label>
      )}

      {shot.characters.map((characterId) => {
        const character = characters.find((c) => c.id === characterId);
        return (
          <label key={characterId} className="grid gap-1.5">
            <span className="font-medium">Одяг {character?.name}</span>
            <Input
              value={outfits[characterId] ?? ""}
              placeholder={character?.outfit}
              onChange={(e) => setOutfits({ ...outfits, [characterId]: e.target.value })}
            />
          </label>
        );
      })}

      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">Промпт для генерації</summary>
        <p className="mt-1">{buildImagePrompt(draft, characters)}</p>
      </details>

      <p className="text-red-700 dark:text-red-400" role="status">
        {problems.join(" ")}
      </p>
      <div className="flex gap-2">
        <Button type="submit" disabled={problems.length > 0 || saving}>
          Зберегти
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Скасувати
        </Button>
      </div>
    </form>
  );
}
