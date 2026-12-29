import type { DatabaseSync } from "node:sqlite";
import { UserError } from "./errors.ts";
import type { Mailer } from "./mailer.ts";

const MAX_PEOPLE = 20;
const MAX_LETTERS = 10;
const HOUR = 60 * 60 * 1000;

interface Owner {
  id: string;
  email: string;
}

interface Share {
  owner: Owner;
  sceneId: string;
  createdAt: number;
  /** The user has had a notification about it. */
  announced: boolean;
}

interface Deps {
  db: DatabaseSync;
  mailer: () => Mailer;
  /** Without a mail server nobody could confirm an email, so nobody is asked to. */
  mailReady: () => boolean;
  appUrl: string;
}

/**
 * Who may look at whose scene. Access belongs to an email, so a person can be invited before
 * they have an account, and works only once that email is confirmed, if letters can be sent:
 * otherwise anyone could
 * sign up with somebody else's address.
 */
export class Sharing {
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly letters = new Map<string, number[]>();

  constructor(private readonly deps: Deps) {}

  async share(owner: Owner, sceneId: string, input: string): Promise<string[]> {
    const { db, mailer, appUrl } = this.deps;
    const email = input.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new UserError(400, "Перевірте пошту: має бути як name@example.com.");
    }
    if (email === owner.email) throw new UserError(400, "Це ваша власна пошта.");
    if (!this.isVerified(owner.id)) {
      throw new UserError(403, "Спершу підтвердьте свою пошту.");
    }
    const people = this.people(owner.id)[sceneId] ?? [];
    if (people.includes(email)) throw new UserError(409, `${email} уже має доступ.`);
    if (people.length >= MAX_PEOPLE) {
      throw new UserError(409, `Сценою можна поділитися щонайбільше з ${MAX_PEOPLE} людьми.`);
    }
    this.countLetter(owner.id);

    try {
      await mailer()({
        to: email,
        subject: "З вами поділилися сценою в Mini Storyboard Studio",
        text: `${owner.email} запрошує вас переглянути сцену:\n${appUrl}/#${sceneId}\n\nУвійдіть або створіть акаунт саме з цією поштою (${email}).`,
      });
    } catch (error) {
      console.error("Лист не надіслано:", error);
      throw new UserError(
        502,
        "Не вдалося надіслати лист, тому доступ не надано. Спробуйте ще раз.",
      );
    }
    db.prepare(
      `INSERT INTO shares (owner_id, scene_id, email, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    ).run(owner.id, sceneId, email, Date.now());
    return this.changed(owner, sceneId, email);
  }

  unshare(owner: Owner, sceneId: string, email: string): string[] {
    this.deps.db
      .prepare("DELETE FROM shares WHERE owner_id = ? AND scene_id = ? AND email = ?")
      .run(owner.id, sceneId, email);
    return this.changed(owner, sceneId, email);
  }

  /** Emails with access to the owner's scenes, by scene id. */
  people(ownerId: string): Record<string, string[]> {
    const rows = this.deps.db
      .prepare("SELECT scene_id, email FROM shares WHERE owner_id = ? ORDER BY rowid")
      .all(ownerId);
    const people: Record<string, string[]> = {};
    for (const row of rows) (people[String(row["scene_id"])] ??= []).push(String(row["email"]));
    return people;
  }

  /** Other people's scenes that this user may look at. */
  sharedWith(userId: string): Share[] {
    return this.deps.db
      .prepare(
        `SELECT owner_id, scene_id, owner.email, created_at, announced FROM shares
         JOIN user AS viewer ON viewer.email = shares.email AND (viewer.emailVerified = 1 OR ?)
         JOIN user AS owner ON owner.id = owner_id
         WHERE viewer.id = ? ORDER BY shares.rowid`,
      )
      .all(this.deps.mailReady() ? 0 : 1, userId)
      .map((row) => ({
        owner: { id: String(row["owner_id"]), email: String(row["email"]) },
        sceneId: String(row["scene_id"]),
        createdAt: Number(row["created_at"]),
        announced: row["announced"] === 1,
      }));
  }

  /** From now on this user knows about these scenes. */
  markAnnounced(userId: string): void {
    this.deps.db
      .prepare(
        "UPDATE shares SET announced = 1 WHERE email = (SELECT email FROM user WHERE id = ?)",
      )
      .run(userId);
  }

  isVerified(userId: string): boolean {
    if (!this.deps.mailReady()) return true;
    const row = this.deps.db.prepare("SELECT emailVerified FROM user WHERE id = ?").get(userId);
    return row?.["emailVerified"] === 1;
  }

  /** Called when the access of this email, or what it has shared, changes. */
  subscribe(email: string, listener: () => void): () => void {
    const listeners = this.listeners.get(email) ?? new Set();
    this.listeners.set(email, listeners.add(listener));
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(email);
    };
  }

  notify(email: string): void {
    for (const listener of [...(this.listeners.get(email) ?? [])]) listener();
  }

  private changed(owner: Owner, sceneId: string, email: string): string[] {
    this.notify(owner.email);
    this.notify(email);
    return this.people(owner.id)[sceneId] ?? [];
  }

  /** Letters go to any address from our mailbox, so nobody may send many of them. */
  private countLetter(ownerId: string): void {
    const recent = (this.letters.get(ownerId) ?? []).filter((time) => time > Date.now() - HOUR);
    if (recent.length >= MAX_LETTERS) {
      throw new UserError(429, "Забагато запрошень за годину. Спробуйте пізніше.");
    }
    this.letters.set(ownerId, [...recent, Date.now()]);
  }
}
