import type { Scene } from "../../../shared/types.ts";
import { DataList } from "../ui/DataList.tsx";
import { TopBar } from "../ui/TopBar.tsx";
import { useDataView } from "../ui/useDataView.ts";

interface Props {
  title: string;
  scenes: Scene[];
  /** A second line under the title of a scene. */
  hint?: (scene: Scene) => string | undefined;
  onOpen: (sceneId: string) => void;
}

const PAGE_SIZE = 8;

/** Scenes that are already in the studio, the newest first, one line each. */
export function SceneList({ title, scenes, hint, onOpen }: Props) {
  const view = useDataView(scenes.toReversed(), {
    text: (scene) => scene.title,
    pageSize: PAGE_SIZE,
  });
  return (
    <section className="grid gap-2">
      <h2 className="text-lg font-semibold">
        {title} <span className="text-sm font-normal text-muted-foreground">{scenes.length}</span>
      </h2>
      <DataList
        view={view}
        itemKey={(scene) => scene.id}
        // While everything fits on one page there is nothing to search or turn.
        topBar={
          scenes.length > PAGE_SIZE && (
            <TopBar view={view} searchLabel="Пошук сцени" nouns={["сцени", "сцен", "сцен"]} />
          )
        }
      >
        {(scene) => (
          <button
            type="button"
            className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent"
            title={scene.title}
            onClick={() => onOpen(scene.id)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{scene.title}</span>
              {hint && (
                <span className="block truncate text-xs text-muted-foreground">{hint(scene)}</span>
              )}
            </span>
            <Progress scene={scene} />
          </button>
        )}
      </DataList>
    </section>
  );
}

function Progress({ scene: { breakdown, shots } }: { scene: Scene }) {
  const style = "shrink-0 text-xs text-muted-foreground tabular-nums";
  if (breakdown.status === "running") return <span className={style}>ділимо на шоти…</span>;
  if (breakdown.status === "failed") {
    return <span className="shrink-0 text-xs text-red-700 dark:text-red-400">помилка</span>;
  }
  const approved = shots.filter((shot) => shot.approvedTakeId).length;
  return (
    <span className={style} title={`Апрувнуто ${approved} з ${shots.length}`}>
      {approved === shots.length && "✓ "}
      {approved} / {shots.length}
    </span>
  );
}
