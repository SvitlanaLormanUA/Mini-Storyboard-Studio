import { mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { characters } from "./characters.ts";

/** SQLite result codes for a file that can't be read as a database. */
const DAMAGED = [11, 26];

/** The tables of accounts are created by Better Auth, see auth.ts. */
const TABLES = ["scenes", "characters", "notifications"]
  .map(
    (table) => `
      CREATE TABLE IF NOT EXISTS ${table} (
        user_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (user_id, id)
      );`,
  )
  .concat(
    `
    CREATE TABLE IF NOT EXISTS shares (
      owner_id TEXT NOT NULL, scene_id TEXT NOT NULL, email TEXT NOT NULL,
      created_at INTEGER NOT NULL, announced INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (owner_id, scene_id, email)
    );`,
  )
  .join("");

export function openDatabase(file: string): DatabaseSync {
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

function open(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    db.exec(TABLES);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function transaction(db: DatabaseSync, run: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    run();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Every new user starts with the characters from the brief. */
export function addStartingCharacters(db: DatabaseSync, userId: string): void {
  const insert = db.prepare("INSERT INTO characters (user_id, id, data) VALUES (?, ?, ?)");
  for (const character of characters) insert.run(userId, character.id, JSON.stringify(character));
}
