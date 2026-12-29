import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { MIN_PASSWORD, type User } from "../shared/types.ts";
import { addUser, transaction } from "./database.ts";
import { UserError } from "./errors.ts";
import type { Mailer } from "./mailer.ts";

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const ATTEMPTS_MS = 15 * 60 * 1000;
const LIMITS = {
  login: { max: 10, message: "Забагато спроб входу. Спробуйте за 15 хвилин або відновіть пароль." },
  letter: {
    max: 3,
    message: "Уже надіслано кілька листів. Перевірте пошту або спробуйте за 15 хвилин.",
  },
};

type LetterKind = "verify" | "reset";
const LETTERS = {
  verify: {
    lifetime: 3 * 24 * 60 * 60 * 1000,
    subject: "Підтвердьте пошту в Mini Storyboard Studio",
    text: (link: string) =>
      `Щоб підтвердити пошту, відкрийте посилання:\n${link}\n\nВоно діє 3 дні. Якщо ви не створювали акаунт, нічого не робіть.`,
  },
  reset: {
    lifetime: 60 * 60 * 1000,
    subject: "Новий пароль для Mini Storyboard Studio",
    text: (link: string) =>
      `Щоб задати новий пароль, відкрийте посилання:\n${link}\n\nВоно діє 1 годину й лише один раз. Якщо ви цього не просили, нічого не робіть: пароль не зміниться.`,
  },
};

export interface Session {
  /** Hash of the token: a stolen database doesn't let anyone in. */
  key: string;
  user: { id: string; email: string };
  expiresAt: number;
}

interface Credentials {
  email: string;
  password: string;
}

/** Accounts and sessions. Knows nothing about cookies. */
export class Auth {
  private readonly attempts = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly mailer: () => Mailer,
  ) {}

  /** Creates an account and returns the token of its first session. */
  async register(input: Credentials): Promise<string> {
    const email = normalize(input.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new UserError(400, "Перевірте пошту: має бути як name@example.com.");
    }
    checkLength(input.password);
    const id = randomUUID();
    if (!addUser(this.db, { id, email, password: await hash(input.password) })) {
      throw new UserError(409, "Акаунт із цією поштою вже є. Увійдіть.");
    }
    this.sendLater("verify", { id, email });
    return this.startSession(id);
  }

  async login(input: Credentials): Promise<string> {
    const email = normalize(input.email);
    // Counted before the slow check, so parallel guesses don't slip through.
    this.countAttempt("login", email);
    const row = this.db.prepare("SELECT id, password FROM users WHERE email = ?").get(email);
    // An unknown email takes as long as a wrong password, so the time gives nothing away.
    const correct = await matches(input.password, String(row?.["password"] ?? (await noUser)));
    if (!row || !correct) throw new UserError(401, "Неправильна пошта або пароль.");
    this.attempts.delete(`login ${email}`);
    return this.startSession(String(row["id"]));
  }

  logout(session: Session): void {
    this.db.prepare("DELETE FROM sessions WHERE token = ?").run(session.key);
  }

  /** Says the same whether or not there is such an account. */
  requestReset(input: { email: string }): { sends: boolean } {
    const email = normalize(input.email);
    this.countAttempt("letter", email);
    const row = this.db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (row) this.sendLater("reset", { id: String(row["id"]), email });
    return { sends: this.mailer().sends };
  }

  /** Returns the token of a new session and the keys of the old ones, which have ended. */
  async resetPassword(input: { token: string; password: string }) {
    checkLength(input.password);
    const password = await hash(input.password);
    const { userId, ended } = transaction(this.db, () => {
      const userId = this.useToken("reset", input.token);
      // Only the owner of the mailbox could open the letter.
      this.db
        .prepare("UPDATE users SET password = ?, verified = 1 WHERE id = ?")
        .run(password, userId);
      const ended = this.db
        .prepare("DELETE FROM sessions WHERE user_id = ? RETURNING token")
        .all(userId);
      return { userId, ended: ended.map((row) => String(row["token"])) };
    });
    this.attempts.delete(`login ${this.user(userId).email}`);
    return { userId, ended, token: this.startSession(userId) };
  }

  async sendVerification({ user }: Session): Promise<{ sends: boolean }> {
    if (this.user(user.id).verified) throw new UserError(409, "Пошту вже підтверджено.");
    this.countAttempt("letter", user.email);
    try {
      await this.send("verify", user);
    } catch (error) {
      console.error("Лист не надіслано:", error);
      throw new UserError(502, "Не вдалося надіслати лист. Спробуйте пізніше.");
    }
    return { sends: this.mailer().sends };
  }

  /** Returns the id of the user whose email is now confirmed. */
  verifyEmail(input: { token: string }): string {
    return transaction(this.db, () => {
      const userId = this.useToken("verify", input.token);
      this.db.prepare("UPDATE users SET verified = 1 WHERE id = ?").run(userId);
      return userId;
    });
  }

  user(id: string): User {
    const row = this.db.prepare("SELECT email, verified FROM users WHERE id = ?").get(id);
    return { email: String(row?.["email"]), verified: row?.["verified"] === 1 };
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

  /** One letter of a kind works at a time: a new one cancels the previous. */
  private async send(kind: LetterKind, { id, email }: { id: string; email: string }) {
    const token = randomBytes(32).toString("base64url");
    const { lifetime, subject, text } = LETTERS[kind];
    const { appUrl, send } = this.mailer();
    // After "#", so that the token never gets into server logs.
    await send({ to: email, subject, text: text(`${appUrl}/#${kind}=${token}`) });
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND kind = ?").run(id, kind);
      this.db
        .prepare("INSERT INTO email_tokens (token, user_id, kind, expires_at) VALUES (?, ?, ?, ?)")
        .run(digest(token), id, kind, Date.now() + lifetime);
    });
  }

  /** Without waiting: a slow answer would show that the account exists. */
  private sendLater(kind: LetterKind, user: { id: string; email: string }): void {
    this.send(kind, user).catch((error) => console.error("Лист не надіслано:", error));
  }

  private useToken(kind: LetterKind, token: string): string {
    const row = this.db
      .prepare(
        "DELETE FROM email_tokens WHERE token = ? AND kind = ? AND expires_at > ? RETURNING user_id",
      )
      .get(digest(token), kind, Date.now());
    if (!row) {
      const next =
        kind === "reset"
          ? "Попросіть новий лист на сторінці входу."
          : "Попросіть новий лист у студії.";
      throw new UserError(410, `Посилання вже використано або воно застаріло. ${next}`);
    }
    return String(row["user_id"]);
  }

  private countAttempt(kind: keyof typeof LIMITS, email: string): void {
    const now = Date.now();
    for (const [key, { until }] of this.attempts) if (until <= now) this.attempts.delete(key);
    const entry = this.attempts.get(`${kind} ${email}`) ?? { count: 0, until: now + ATTEMPTS_MS };
    const { max, message } = LIMITS[kind];
    if (entry.count >= max) throw new UserError(429, message);
    entry.count++;
    this.attempts.set(`${kind} ${email}`, entry);
  }
}

function checkLength(password: string): void {
  if (password.length < MIN_PASSWORD) {
    throw new UserError(400, `Пароль закороткий: потрібно щонайменше ${MIN_PASSWORD} символів.`);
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
