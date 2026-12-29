import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { Auth } from "../server/auth.ts";
import { openDatabase } from "../server/database.ts";
import { Store } from "../server/store.ts";

it("gives data from before accounts to the first user and to nobody else", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "db-")), "studio.db");
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE scenes (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE characters (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    INSERT INTO scenes VALUES ('b', '{"id":"b"}'), ('a', '{"id":"a"}');
    INSERT INTO characters VALUES ('nurse', '{"id":"nurse"}');
    PRAGMA user_version = 1;`);
  old.close();

  // Opened twice: the second start must not migrate again.
  openDatabase(file).close();
  const db = openDatabase(file);
  const auth = new Auth(db, () => ({ sends: true, appUrl: "", send: async () => {} }));
  const open = async (email: string) => {
    const token = await auth.register({ email, password: "long enough" });
    const store = new Store(db, auth.session(token)!.user.id);
    return [store.scenes.map((s) => s.id), store.characters.map((c) => c.id)];
  };
  expect(await open("first@example.com")).toEqual([["b", "a"], ["nurse"]]);
  expect(await open("second@example.com")).toEqual([[], ["maya", "claire"]]);
});
