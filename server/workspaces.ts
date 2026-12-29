import type { DatabaseSync } from "node:sqlite";
import type { Generator } from "./generator.ts";
import type { Llm } from "./llm/client.ts";
import { Queue } from "./queue.ts";
import { Store } from "./store.ts";
import { MAX_PARALLEL, Studio } from "./studio.ts";

interface Deps {
  db: DatabaseSync;
  llm: Llm;
  generate: Generator;
}

export interface Workspace {
  store: Store;
  studio: Studio;
}

/**
 * One studio per user. A studio only ever sees its owner's data, so no action can reach
 * someone else's scene, even with the right id. The generation queue is common to all.
 */
export class Workspaces {
  private readonly open = new Map<string, Workspace>();
  private readonly queue = new Queue(MAX_PARALLEL);

  constructor(private readonly deps: Deps) {
    this.resume();
  }

  /** Read from the database on the user's first visit, then kept in memory. */
  get(userId: string): Workspace {
    const existing = this.open.get(userId);
    if (existing) return existing;
    const { db, llm, generate } = this.deps;
    const store = new Store(db, userId);
    const workspace = { store, studio: new Studio({ store, llm, generate, queue: this.queue }) };
    this.open.set(userId, workspace);
    return workspace;
  }

  notifyAll(): void {
    for (const { store } of this.open.values()) store.notify();
  }

  /** Work cut off by a restart goes on without waiting for its owner to come back. */
  private resume(): void {
    const rows = this.deps.db
      .prepare(
        `SELECT DISTINCT user_id FROM scenes WHERE user_id IS NOT NULL AND (
           data LIKE '%"status":"queued"%' OR data LIKE '%"status":"generating"%'
           OR data LIKE '%"status":"running"%')`,
      )
      .all();
    for (const row of rows) this.get(String(row["user_id"]));
  }
}
