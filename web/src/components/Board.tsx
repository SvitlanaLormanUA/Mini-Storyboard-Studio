import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { queuePositions, readyTakes, shotStatus, type ShotStatus } from "../../../shared/status.ts";
import type { Character, Issue, Scene, Shot } from "../../../shared/types.ts";
import { call } from "../api.ts";
import type { Act } from "../hooks.ts";
import { STATUS } from "../status-view.ts";
import { FRAMING_LABEL, plural } from "../text.ts";
import { Combobox } from "../ui/Combobox.tsx";
import { DataCards } from "../ui/DataCards.tsx";
import { TopBar } from "../ui/TopBar.tsx";
import { useDataView } from "../ui/useDataView.ts";
import { IssueList } from "./BreakdownStatus.tsx";
import { Notice } from "./Notice.tsx";
import { ProgressPanel } from "./ProgressPanel.tsx";
import { ShotCard } from "./ShotCard.tsx";

interface Props {
  scene: Scene;
  scenes: Scene[];
  characters: Character[];
  warnings: Issue[];
  /** Email of the owner, if somebody else's scene is only shown. */
  owner?: string;
  onShare?: () => void;
  act: Act;
}

/** Divides evenly into 2, 3 and 4 columns. */
const PAGE_SIZE = 12;
const ALL = "all";
const FILTERS = [
  { value: ALL, label: "Усі статуси" },
  ...Object.entries(STATUS).map(([value, { label }]) => ({ value, label })),
];

export function Board({
  scene,
  scenes,
  characters,
  warnings,
  owner,
  onShare = () => {},
  act,
}: Props) {
  const positions = queuePositions(scenes);
  // Shots are matched once, when the filter is picked: otherwise a card would vanish from
  // under the cursor as soon as its generation ends or it gets approved.
  const [filter, setFilter] = useState<{ status: ShotStatus; ids: Set<string> } | null>(null);
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  // Takes that were already here when the board opened are not news.
  const seen = useRef<Set<string>>(null);
  seen.current ??= new Set(scene.shots.flatMap(readyTakes).map((take) => take.id));

  const nameOf = (id: string) => characters.find((c) => c.id === id)?.name ?? id;
  const searchText = (shot: Shot) =>
    [
      shot.n,
      shot.action,
      shot.setting,
      FRAMING_LABEL[shot.framing],
      ...shot.characters.map(nameOf),
      shot.line?.text,
    ].join(" ");
  const view = useDataView(scene.shots, {
    text: searchText,
    pageSize: PAGE_SIZE,
    filter: filter ? (shot) => filter.ids.has(shot.id) : undefined,
  });
  // A card with unsaved edits stays, whatever is being searched for.
  const visible = new Set(view.data);
  const cards = scene.shots.filter((shot) => visible.has(shot) || editing.has(shot.id));

  const pickFilter = (value: string) => {
    if (value === ALL) return setFilter(null);
    const status = value as ShotStatus;
    const shots = scene.shots.filter((shot) => shotStatus(shot) === status);
    setFilter({ status, ids: new Set(shots.map((shot) => shot.id)) });
  };
  const jumpTo = (shotId: string) => {
    if (!cards.some((shot) => shot.id === shotId)) {
      flushSync(() => {
        setFilter(null);
        view.setSearch("");
        const index = scene.shots.findIndex((shot) => shot.id === shotId);
        view.setPageIndex(Math.floor(index / PAGE_SIZE));
      });
    }
    document.getElementById(shotId)?.scrollIntoView({ block: "center" });
  };
  const toggleEditing = (shotId: string, on: boolean) =>
    setEditing((ids) => new Set(on ? [...ids, shotId] : [...ids].filter((id) => id !== shotId)));

  return (
    <main>
      <ProgressPanel
        shots={scene.shots}
        owner={owner}
        onShare={onShare}
        onGenerate={(status) => act(() => call("generateMany", { sceneId: scene.id }, { status }))}
        onJump={jumpTo}
      />
      <div className="grid gap-3 px-4 pt-3 pb-16 md:px-7">
        {warnings.length > 0 && (
          <Notice>
            <details>
              <summary className="cursor-pointer font-semibold">
                Звірте шоти зі сценарієм:{" "}
                {plural(warnings.length, "зауваження", "зауваження", "зауважень")}
              </summary>
              <IssueList issues={warnings} />
            </details>
          </Notice>
        )}
        <DataCards
          view={{ data: cards }}
          itemKey={(shot) => shot.id}
          topBar={
            <TopBar view={view} searchLabel="Пошук шота" nouns={["шота", "шотів", "шотів"]}>
              <Combobox
                className="w-44"
                label="Статус"
                options={FILTERS}
                value={filter?.status ?? ALL}
                onChange={pickFilter}
              />
            </TopBar>
          }
        >
          {(shot) => (
            <ShotCard
              sceneId={scene.id}
              shot={shot}
              characters={characters}
              positions={positions}
              seen={seen.current!}
              editing={editing.has(shot.id)}
              readOnly={owner !== undefined}
              onEditing={(on) => toggleEditing(shot.id, on)}
              act={act}
            />
          )}
        </DataCards>
      </div>
    </main>
  );
}
