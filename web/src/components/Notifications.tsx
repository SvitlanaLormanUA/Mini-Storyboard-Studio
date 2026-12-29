import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import type { Notification } from "../../../shared/types.ts";
import { call } from "../api.ts";
import type { Act } from "../hooks.ts";
import { plural } from "../text.ts";
import { DataList } from "../ui/DataList.tsx";
import { Button } from "../ui/shadcn/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover.tsx";

interface Props {
  notifications: Notification[];
  /** The scene on the screen: its news is already in front of the user. */
  openSceneId: string | undefined;
  onOpen: (sceneId: string) => void;
  act: Act;
}

const TITLE = "Mini Storyboard Studio";

export function Notifications({ notifications, openSceneId, onOpen, act }: Props) {
  const [open, setOpen] = useState(false);
  const visible = usePageVisible();
  const isSeen = (n: Notification) => n.read || (visible && n.sceneId === openSceneId);
  const unread = notifications.filter((n) => !isSeen(n)).length;
  const justSeen = notifications.some((n) => !n.read && isSeen(n));

  useEffect(() => {
    // Failing is harmless: they are marked the next time the scene is opened.
    if (justSeen) call("readNotifications", {}, { sceneId: openSceneId }).catch(() => {});
  }, [justSeen, openSceneId]);

  useEffect(() => {
    // Generation takes minutes, so the user is often in another tab.
    document.title = unread > 0 ? `(${unread}) ${TITLE}` : TITLE;
    return () => {
      document.title = TITLE;
    };
  }, [unread]);

  const label = unread > 0 ? `Сповіщення, нових: ${unread}` : "Сповіщення";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="relative"
          aria-label={label}
          title={label}
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-4.5 rounded-full bg-red-700 px-1 text-[11px] leading-4.5 font-semibold text-white tabular-nums">
              {unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={16}
        className="grid w-88 max-w-[calc(100vw-2rem)] gap-2 p-3"
      >
        <div className="flex min-h-8 items-center justify-between gap-2">
          <h2 className="font-semibold">Сповіщення</h2>
          {unread > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => act(() => call("readNotifications", {}, {}))}
            >
              Прочитати всі
            </Button>
          )}
        </div>
        {notifications.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Тут з'явиться, коли сцену поділено на шоти, кадри готові або хтось поділився з вами
            сценою.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            <DataList view={{ data: notifications.toReversed() }} itemKey={(n) => n.id}>
              {(n) => (
                <button
                  type="button"
                  className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-accent"
                  onClick={() => {
                    setOpen(false);
                    onOpen(n.sceneId);
                  }}
                >
                  <span
                    className={`mt-1.5 size-2 shrink-0 rounded-full ${isSeen(n) ? "" : "bg-blue-600 dark:bg-blue-400"}`}
                  >
                    {!isSeen(n) && <span className="sr-only">Нове: </span>}
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block wrap-anywhere">{textOf(n)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {timeOf(n.createdAt)}, {n.title}
                    </span>
                  </span>
                </button>
              )}
            </DataList>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function textOf(n: Notification): string {
  switch (n.type) {
    case "breakdown-done": {
      const shots = plural(n.shots, "шот", "шоти", "шотів");
      const warnings = plural(n.warnings, "зауваження", "зауваження", "зауважень");
      return `Сцену поділено на ${shots}${n.warnings > 0 ? `, є ${warnings}` : ""}`;
    }
    case "breakdown-failed":
      return "Не вдалося поділити сцену на шоти";
    case "frames":
      if (n.ready === 0) return `Кадри не вийшли: ${n.failed}`;
      return `Кадри готові: ${n.ready}${n.failed > 0 ? `, не вийшло: ${n.failed}` : ""}`;
    case "shared":
      return `${n.owner} ділиться з вами сценою`;
  }
}

function timeOf(timestamp: number): string {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString("uk", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString("uk", { day: "numeric", month: "short" })}, ${time}`;
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}
