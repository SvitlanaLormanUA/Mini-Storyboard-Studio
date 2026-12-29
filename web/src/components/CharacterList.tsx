import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Character } from "../../../shared/types.ts";
import { call } from "../api.ts";
import type { Act } from "../hooks.ts";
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

interface Props {
  characters: Character[];
  /** Ids of those who are in shots and have to stay. */
  used: ReadonlySet<string>;
  act: Act;
}

const FIELDS = [
  { name: "name", label: "Ім'я, як у сценарії", placeholder: "Nurse", maxLength: 40 },
  { name: "look", label: "Зовнішність", placeholder: "45, grey hair in a bun", maxLength: 200 },
  { name: "outfit", label: "Одяг", placeholder: "blue scrubs", maxLength: 200 },
] as const;

/** Everyone the LLM may put into a shot. */
export function CharacterList({ characters, used, act }: Props) {
  const [adding, setAdding] = useState(false);

  return (
    <section className="grid gap-2">
      <header className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Персонажі в системі</h2>
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
          <Plus /> Додати
        </Button>
      </header>
      <DataList view={{ data: characters }} itemKey={(c) => c.id}>
        {(c) => (
          <div className="flex items-start gap-2 px-3 py-2">
            <div className="min-w-0 flex-1 wrap-anywhere">
              <strong>{c.name}</strong>
              <p className="text-muted-foreground">{c.look}</p>
              <p className="text-muted-foreground">{c.outfit}</p>
            </div>
            {used.has(c.id) ? (
              <span
                className="shrink-0 text-xs text-muted-foreground"
                title="Видалити можна лише того, кого немає в шотах"
              >
                є в шотах
              </span>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={`Видалити персонажа ${c.name}`}
                title="Видалити"
                onClick={() => act(() => call("removeCharacter", { characterId: c.id }, {}))}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        )}
      </DataList>
      {adding && <CharacterDialog onClose={() => setAdding(false)} />}
    </section>
  );
}

function CharacterDialog({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState({ name: "", look: "", outfit: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Новий персонаж</DialogTitle>
          <DialogDescription>
            Зовнішність і одяг потраплять у промпт кадру, тому краще писати англійською.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            try {
              await call("addCharacter", {}, draft);
              onClose();
            } catch (cause) {
              // Shown here: the message bar would be behind the dialog.
              setError((cause as Error).message);
              setSaving(false);
            }
          }}
        >
          {FIELDS.map(({ name, label, ...input }) => (
            <label key={name} className="grid gap-1.5">
              <span className="font-medium">{label}</span>
              <Input
                {...input}
                value={draft[name]}
                onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
              />
            </label>
          ))}
          <p className="text-red-700 dark:text-red-400" role="status">
            {error}
          </p>
          <Button
            type="submit"
            className="justify-self-start"
            disabled={saving || Object.values(draft).some((value) => !value.trim())}
          >
            Додати персонажа
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
