import { mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { characters } from "./characters.ts";

/** SQLite result codes for a file that can't be read as a database. */
const DAMAGED = [11, 26];

const USERS = `
  CREATE TABLE users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users (id),
    expires_at INTEGER NOT NULL
  );`;

/** user_id is NULL only for data saved before there were accounts. */
const owned = (table: string) => `
  CREATE TABLE ${table} (
    user_id TEXT REFERENCES users (id), id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (user_id, id)
  );`;

/** Added in version 3. Tokens from letters are stored as hashes, like sessions. */
const EMAILS = `
  ALTER TABLE users ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE email_tokens (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users (id),
    kind TEXT NOT NULL, expires_at INTEGER NOT NULL
  );`;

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

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

interface NewUser {
  id: string;
  email: string;
  /** Already hashed. */
  password: string;
}

/** Adds an account with the starting characters. Returns false if the email is taken. */
export function addUser(db: DatabaseSync, { id, email, password }: NewUser): boolean {
  return transaction(db, () => {
    const added = db
      .prepare(
        `INSERT INTO users (id, email, password, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      )
      .run(id, email, password, Date.now());
    if (added.changes === 0) return false;

    // The first account takes over what was made before accounts existed.
    db.prepare("UPDATE scenes SET user_id = ? WHERE user_id IS NULL").run(id);
    const old = db.prepare("UPDATE characters SET user_id = ? WHERE user_id IS NULL").run(id);
    if (old.changes === 0) {
      const insert = db.prepare("INSERT INTO characters (user_id, id, data) VALUES (?, ?, ?)");
      for (const character of characters) insert.run(id, character.id, JSON.stringify(character));
    }
    return true;
  });
}

function open(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    const version = db.prepare("PRAGMA user_version").get()?.["user_version"];
    if (version === 0) {
      transaction(db, () => {
        db.exec(
          `${USERS} ${owned("scenes")} ${owned("characters")} ${EMAILS} PRAGMA user_version = 3;`,
        );
      });
    } else if (version === 1) {
      transaction(db, () => {
        db.exec(USERS);
        for (const table of ["scenes", "characters"]) {
          db.exec(`
            ALTER TABLE ${table} RENAME TO old_${table};
            ${owned(table)}
            INSERT INTO ${table} (id, data) SELECT id, data FROM old_${table} ORDER BY rowid;
            DROP TABLE old_${table};`);
        }
        db.exec(`${EMAILS} PRAGMA user_version = 3;`);
      });
    } else if (version === 2) {
      transaction(db, () => db.exec(`${EMAILS} PRAGMA user_version = 3;`));
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
