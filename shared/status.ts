import type { Scene, Shot, Take } from "./types.ts";

/** idle = generation was never started; approved is a finished shot. */
export type ShotStatus = "idle" | "queued" | "generating" | "ready" | "failed" | "approved";

export const lastTake = (shot: Shot): Take | undefined => shot.takes.at(-1);

export const readyTakes = (shot: Shot): Take[] => shot.takes.filter((t) => t.status === "ready");

export const activeTake = (shot: Shot): Take | undefined =>
  shot.takes.find((t) => t.status === "queued" || t.status === "generating");

/** Status always describes the latest attempt; approval wins once nothing is running. */
export function shotStatus(shot: Shot): ShotStatus {
  const active = activeTake(shot);
  if (active) return active.status as "queued" | "generating";
  if (shot.approvedTakeId) return "approved";
  return (lastTake(shot)?.status as "ready" | "failed" | undefined) ?? "idle";
}

/** Take id -> place among the user's own waiting takes, starting from 1. */
export function queuePositions(scenes: Scene[]): Map<string, number> {
  const queued = scenes
    .flatMap((scene) => scene.shots.flatMap((shot) => shot.takes))
    .filter((take) => take.status === "queued")
    .sort((a, b) => a.createdAt - b.createdAt);
  return new Map(queued.map((take, index) => [take.id, index + 1]));
}
