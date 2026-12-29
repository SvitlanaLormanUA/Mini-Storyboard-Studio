import type { ShotStatus } from "../../shared/status.ts";

interface StatusView {
  label: string;
  /** Filled surface: timeline segment, legend swatch, badge. */
  fill: string;
  border: string;
}

/** The one place that decides how a status is called and colored. */
export const STATUS: Record<ShotStatus, StatusView> = {
  idle: {
    label: "Не запущено",
    fill: "bg-background text-muted-foreground inset-ring inset-ring-slate-400 dark:inset-ring-slate-500",
    border: "border-border",
  },
  queued: {
    label: "Чекає",
    fill: "bg-slate-300 text-slate-950 dark:bg-slate-600 dark:text-white",
    border: "border-border",
  },
  generating: {
    label: "Генерується",
    fill: "bg-blue-600 text-white",
    border: "border-blue-600 dark:border-blue-500",
  },
  ready: {
    label: "Готово",
    fill: "bg-amber-400 text-slate-950",
    border: "border-amber-400",
  },
  failed: {
    label: "Помилка",
    fill: "bg-red-700 text-white",
    border: "border-red-700 dark:border-red-500",
  },
  approved: {
    label: "Апрувнуто",
    fill: "bg-green-700 text-white",
    border: "border-green-700 dark:border-green-600",
  },
};
