import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { Character, Notification, NotificationEvent, Scene } from "../shared/types.ts";
import { transaction } from "./database.ts";

type Table = "scenes" | "characters" | "notifications";

const TABLES: Table[] = ["scenes", "characters", "notifications"];

/** The whole state is sent on every change, so old notifications must not pile up. */
const MAX_NOTIFICATIONS = 50;

/** Scenes, characters and notifications of one user in memory, mirrored to SQLite: one row each, kept as JSON. */
export class Store {
  readonly scenes: Scene[];
  readonly characters: Character[];
  /** The oldest first. */
  readonly notifications: Notification[];
  /** What the rows contain now, so that a commit writes only the changed ones. */
  private readonly saved: Record<Table, Map<string, string>> = {
    scenes: new Map(),
    characters: new Map(),
    notifications: new Map(),
  };
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly db: DatabaseSync,
    readonly userId: string,
  ) {
    this.scenes = this.load<Scene>("scenes");
    this.characters = this.load<Character>("characters");
    this.notifications = this.load<Notification>("notifications");
  }

  /** Saved by the next commit, together with the change it tells about. */
  addNotification(
    { id: sceneId, title }: Pick<Scene, "id" | "title">,
    event: NotificationEvent,
    createdAt = Date.now(),
  ): void {
    this.notifications.push({ id: randomUUID(), createdAt, read: false, sceneId, title, ...event });
    this.notifications.splice(0, this.notifications.length - MAX_NOTIFICATIONS);
  }

  /** Call after mutating the data: saves the changes, then tells the subscribers. */
  commit(): void {
    const next = {
      scenes: toRows(this.scenes),
      characters: toRows(this.characters),
      notifications: toRows(this.notifications),
    };
    transaction(this.db, () => {
      for (const table of TABLES) {
        const before = this.saved[table];
        const upsert = this.db.prepare(
          `INSERT INTO ${table} (user_id, id, data) VALUES (?, ?, ?)
           ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data`,
        );
        for (const [id, data] of next[table]) {
          if (before.get(id) !== data) upsert.run(this.userId, id, data);
        }
        const remove = this.db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND id = ?`);
        for (const id of before.keys()) if (!next[table].has(id)) remove.run(this.userId, id);
      }
    });
    // Only now: after a failed write the next commit must try the same rows again.
    Object.assign(this.saved, next);
    this.notify();
  }

  notify(): void {
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private load<T>(table: Table): T[] {
    // An update keeps the rowid, so this is the order in which the rows were added.
    const rows = this.db
      .prepare(`SELECT id, data FROM ${table} WHERE user_id = ? ORDER BY rowid`)
      .all(this.userId);
    return rows.map(({ id, data }) => {
      this.saved[table].set(String(id), String(data));
      return JSON.parse(String(data)) as T;
    });
  }
}

const toRows = (items: { id: string }[]) =>
  new Map(items.map((item) => [item.id, JSON.stringify(item)]));
