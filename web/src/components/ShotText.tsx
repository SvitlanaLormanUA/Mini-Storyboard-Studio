import type { Character, Shot } from "../../../shared/types.ts";

interface Props {
  shot: Shot;
  characters: Character[];
  onEdit: () => void;
}

export function ShotText({ shot, characters, onEdit }: Props) {
  const nameOf = (id: string) => characters.find((c) => c.id === id)?.name ?? id;

  return (
    <div className="flex flex-col gap-2 wrap-anywhere">
      <p>{shot.action}</p>
      {shot.line && (
        <blockquote className="font-script leading-snug">
          <cite className="block font-bold uppercase not-italic">{nameOf(shot.line.speaker)}</cite>
          {shot.line.text}
        </blockquote>
      )}
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>
          {shot.setting}
          {shot.characters.length > 0 && `. У кадрі: ${shot.characters.map(nameOf).join(", ")}`}
        </p>
        {Object.entries(shot.outfits).map(([id, outfit]) => (
          <p key={id}>
            Одяг {nameOf(id)}: {outfit}
          </p>
        ))}
        {shot.approvedTakeId && <p>Щоб редагувати, зніміть апрув.</p>}
      </div>
      {!shot.approvedTakeId && (
        <button
          type="button"
          className="mt-auto cursor-pointer self-start py-1 text-blue-600 dark:text-blue-400 underline underline-offset-3"
          onClick={onEdit}
        >
          Редагувати шот
        </button>
      )}
    </div>
  );
}
