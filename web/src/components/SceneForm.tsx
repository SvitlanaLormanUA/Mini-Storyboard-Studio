import { CircleHelp } from "lucide-react";
import { useState } from "react";
import { SAMPLE_SCENE } from "../../../shared/sample-scene.ts";
import type { Character, LlmInfo, Scene, SharedScene } from "../../../shared/types.ts";
import type { Act } from "../hooks.ts";
import { CharacterList } from "./CharacterList.tsx";
import { Notice } from "./Notice.tsx";
import { SceneList } from "./SceneList.tsx";
import { Button } from "../ui/shadcn/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover.tsx";
import { Textarea } from "../ui/shadcn/textarea.tsx";

interface Props {
  llm: LlmInfo;
  characters: Character[];
  /** Ids of the characters who are already in shots. */
  used: ReadonlySet<string>;
  initialText?: string;
  /** Earlier scenes to go back to. */
  scenes?: Scene[];
  /** Other people's scenes to look at. */
  shared?: SharedScene[];
  onOpen?: (sceneId: string) => void;
  onSubmit: (text: string) => Promise<boolean>;
  act: Act;
}

/** The empty board: explains the whole path and asks for the only thing needed now. */
export function SceneForm({
  llm,
  characters,
  used,
  initialText = "",
  scenes = [],
  shared = [],
  onOpen = () => {},
  onSubmit,
  act,
}: Props) {
  const [text, setText] = useState(initialText);
  const [sending, setSending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    if (!(await onSubmit(text))) setSending(false);
  };

  return (
    <main className="mx-auto grid max-w-6xl gap-x-12 gap-y-6 px-4 pt-4 pb-16 md:grid-cols-[3fr_2fr] md:px-7">
      <form className="grid content-start gap-4" onSubmit={submit}>
        <label htmlFor="scene-text">
          <h1 className="text-2xl font-semibold">Вставте сцену зі сценарію</h1>
        </label>
        <Textarea
          id="scene-text"
          className="h-[28rem] font-script"
          maxLength={20_000}
          value={text}
          placeholder={"INT. ROOFTOP RESTAURANT — EVENING\n\nMAYA waits at a corner table…"}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!text.trim() || sending || !llm.ready}>
            Розбити на шоти
          </Button>
          {!text && (
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" onClick={() => setText(SAMPLE_SCENE)}>
                Вставити приклад
              </Button>
              <SampleHelp />
            </div>
          )}
        </div>
        {!llm.ready && (
          <Notice tone="error">
            <strong>Немає ключа LLM, тому сцену поки не розбити.</strong>
            <p>
              Впишіть безкоштовний ключ у <code className="font-script">LLM_API_KEY</code> у файлі{" "}
              <code className="font-script">.env</code>. Щоб подивитись без ключа, поставте там{" "}
              <code className="font-script">LLM_PROVIDER=demo</code>.
            </p>
          </Notice>
        )}
        {llm.demo && (
          <Notice>Демо-режим: відповідь LLM підставна і працює лише для прикладу сцени.</Notice>
        )}
      </form>

      <aside className="grid content-start gap-8 md:pt-12">
        {scenes.length > 0 ? (
          <SceneList title="Ваші сцени" scenes={scenes} onOpen={onOpen} />
        ) : (
          <section>
            <h2 className="text-lg font-semibold">Що буде далі</h2>
            <ol className="mt-2 list-decimal space-y-2 pl-5">
              <li>LLM поділить сцену на шоти по 2–6 секунд, а система перевірить результат.</li>
              <li>Ви переглянете шоти і запустите генерацію кадрів.</li>
              <li>З готових дублів оберете найкращі й апрувнете.</li>
            </ol>
          </section>
        )}
        {shared.length > 0 && (
          <SceneList
            title="Поділилися з вами"
            scenes={shared.map(({ scene }) => scene)}
            hint={(scene) => shared.find((s) => s.scene === scene)?.owner}
            onOpen={onOpen}
          />
        )}
        <CharacterList characters={characters} used={used} act={act} />
      </aside>
    </main>
  );
}

/** Opens on hover; a tap or a key press works too, since a phone has no hover. */
function SampleHelp() {
  const [open, setOpen] = useState(false);
  const isMouse = (event: { pointerType?: string }) => event.pointerType === "mouse";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label="Звідки цей приклад"
          onPointerEnter={(e) => isMouse(e) && setOpen(true)}
          onPointerLeave={(e) => isMouse(e) && setOpen(false)}
          onClick={(e) => {
            // The hover has already opened it, so a mouse click must not close it.
            if (isMouse(e.nativeEvent as PointerEvent)) e.preventDefault();
          }}
        >
          <CircleHelp />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="text-sm"
        collisionPadding={16}
        // Passing the mouse over the icon must not take the focus from the scene text.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        Це сцена з тестового завдання: розмова Maya і Claire в ресторані на даху. Вона збережена в
        застосунку, LLM її не вигадує. Після вставки текст можна змінити.
      </PopoverContent>
    </Popover>
  );
}
