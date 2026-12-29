import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { MIN_PASSWORD, type User } from "../shared/types.ts";
import { addUser } from "./database.ts";
import { UserError } from "./errors.ts";

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 10;
const FAILURES_MS = 15 * 60 * 1000;

export interface Session {
  /** Hash of the token: a stolen database doesn't let anyone in. */
  key: string;
  user: User & { id: string };
  expiresAt: number;
}

interface Credentials {
  email: string;
  password: string;
}

/** Accounts and sessions. Knows nothing about cookies. */
export class Auth {
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(private readonly db: DatabaseSync) {}

  /** Creates an account and returns the token of its first session. */
  async register(input: Credentials): Promise<string> {
    const email = normalize(input.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new UserError(400, "Перевірте пошту: має бути як name@example.com.");
    }
    if (input.password.length < MIN_PASSWORD) {
      throw new UserError(400, `Пароль закороткий: потрібно щонайменше ${MIN_PASSWORD} символів.`);
    }
    const id = randomUUID();
    if (!addUser(this.db, { id, email, password: await hash(input.password) })) {
      throw new UserError(409, "Акаунт із цією поштою вже є. Увійдіть.");
    }
    return this.startSession(id);
  }

  async login(input: Credentials): Promise<string> {
    const email = normalize(input.email);
    // Counted before the slow check, so parallel guesses don't slip through.
    this.countAttempt(email);
    const row = this.db.prepare("SELECT id, password FROM users WHERE email = ?").get(email);
    // An unknown email takes as long as a wrong password, so the time gives nothing away.
    const correct = await matches(input.password, String(row?.["password"] ?? (await noUser)));
    if (!row || !correct) throw new UserError(401, "Неправильна пошта або пароль.");
    this.failures.delete(email);
    return this.startSession(String(row["id"]));
  }

  logout(session: Session): void {
    this.db.prepare("DELETE FROM sessions WHERE token = ?").run(session.key);
  }

  session(token: string | undefined): Session | null {
    if (!token) return null;
    const key = digest(token);
    const row = this.db
      .prepare(
        `SELECT users.id, email, expires_at FROM sessions
         JOIN users ON users.id = user_id WHERE token = ? AND expires_at > ?`,
      )
      .get(key, Date.now());
    if (!row) return null;
    const user = { id: String(row["id"]), email: String(row["email"]) };
    return { key, user, expiresAt: Number(row["expires_at"]) };
  }

  private startSession(userId: string): string {
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
    this.db
      .prepare("INSERT INTO sessions VALUES (?, ?, ?)")
      .run(digest(token), userId, now + SESSION_MS);
    return token;
  }

  private countAttempt(email: string): void {
    const now = Date.now();
    for (const [key, { until }] of this.failures) if (until <= now) this.failures.delete(key);
    const entry = this.failures.get(email) ?? { count: 0, until: now + FAILURES_MS };
    if (entry.count >= MAX_FAILURES) {
      throw new UserError(429, "Забагато спроб входу. Спробуйте за 15 хвилин.");
    }
    entry.count++;
    this.failures.set(email, entry);
  }
}

const normalize = (email: string) => email.trim().toLowerCase();
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

const derive = promisify(scrypt) as (
  password: string,
  salt: string,
  length: number,
) => Promise<Buffer>;

async function hash(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(password, salt, 64)).toString("hex")}`;
}

async function matches(password: string, stored: string): Promise<boolean> {
  const [salt = "", expected = ""] = stored.split(":");
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(expected, "hex"));
}

const noUser = hash(randomUUID());
