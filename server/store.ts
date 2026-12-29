import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Character, Notification, NotificationEvent, Scene } from "../shared/types.ts";
import { characters } from "./characters.ts";

type Table = "scenes" | "characters" | "notifications";

const TABLES: Table[] = ["scenes", "characters", "notifications"];
/** The whole state is sent on every change, so old notifications must not pile up. */
const MAX_NOTIFICATIONS = 50;
/** SQLite result codes for a file that can't be read as a database. */
const DAMAGED = [11, 26];

/** Scenes, characters and notifications in memory, mirrored to SQLite: one row each, kept as JSON. */
export class Store {
  readonly scenes: Scene[];
  readonly characters: Character[];
  /** The oldest first. */
  readonly notifications: Notification[];
  private readonly db: DatabaseSync;
  /** What the rows contain now, so that a commit writes only the changed ones. */
  private readonly saved: Record<Table, Map<string, string>> = {
    scenes: new Map(),
    characters: new Map(),
    notifications: new Map(),
  };
  private readonly listeners = new Set<() => void>();

  constructor(file: string) {
    this.db = openOrReplace(file);
    this.scenes = this.load<Scene>("scenes");
    this.characters = this.load<Character>("characters");
    this.notifications = this.load<Notification>("notifications");
  }

  /** Saved by the next commit, together with the change it tells about. */
  addNotification(scene: Pick<Scene, "id" | "title">, event: NotificationEvent): void {
    this.notifications.push({
      id: randomUUID(),
      createdAt: Date.now(),
      read: false,
      sceneId: scene.id,
      title: scene.title,
      ...event,
    });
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
          `INSERT INTO ${table} (id, data) VALUES (?, ?)
           ON CONFLICT (id) DO UPDATE SET data = excluded.data`,
        );
        for (const [id, data] of next[table]) {
          if (before.get(id) !== data) upsert.run(id, data);
        }
        const remove = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`);
        for (const id of before.keys()) if (!next[table].has(id)) remove.run(id);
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
    const rows = this.db.prepare(`SELECT id, data FROM ${table} ORDER BY rowid`).all();
    return rows.map(({ id, data }) => {
      this.saved[table].set(String(id), String(data));
      return JSON.parse(String(data)) as T;
    });
  }
}

const toRows = (items: { id: string }[]) =>
  new Map(items.map((item) => [item.id, JSON.stringify(item)]));

function transaction(db: DatabaseSync, run: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    run();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function open(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    const isNew = db.prepare("PRAGMA user_version").get()?.["user_version"] === 0;
    if (isNew) {
      transaction(db, () => {
        for (const table of TABLES) {
          db.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, data TEXT NOT NULL)`);
        }
        const insert = db.prepare("INSERT INTO characters (id, data) VALUES (?, ?)");
        for (const [id, data] of toRows(characters)) insert.run(id, data);
        db.exec("PRAGMA user_version = 1");
      });
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function openOrReplace(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });
  try {
    return open(file);
  } catch (error) {
    // Anything else, such as a file locked by another server, is not a reason to start over.
    if (!DAMAGED.includes((error as { errcode?: number }).errcode ?? 0)) throw error;
    const backup = `${file}.broken-${Date.now()}`;
    renameSync(file, backup);
    console.error(`Файл даних пошкоджений, збережено як ${backup}. Починаємо з порожнього.`, error);
    return open(file);
  }
}
