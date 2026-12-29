import type { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { MIN_PASSWORD } from "../shared/types.ts";
import { addStartingCharacters } from "./database.ts";
import type { Mail, Mailer } from "./mailer.ts";

interface Options {
  db: DatabaseSync;
  /** Signs the session cookies. */
  secret: string;
  /** Address of the interface, for the links in letters. */
  appUrl: string;
  mailer: () => Mailer;
  mailReady: () => boolean;
  google?: { clientId: string; clientSecret: string } | undefined;
  onVerified: (email: string) => void;
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;

/** Set by us for every request, so a visitor can't fake it. */
const IP_HEADER = "x-client-ip";

/** Accounts, passwords and sessions: all of it is Better Auth, this is only the setup. */
export async function createAuth(options: Options) {
  const { db, secret, appUrl, mailer, mailReady, google, onVerified } = options;
  // Not awaited: a slow answer would show that the account exists.
  const sendLater = (mail: Mail) =>
    void mailer()(mail).catch((error) => console.error("Лист не надіслано:", error));

  const auth = betterAuth({
    database: db,
    secret,
    baseURL: appUrl,
    basePath: "/api/auth",
    // app.ts has already refused every origin that isn't the site itself.
    trustedOrigins: (request) => [request?.headers.get("origin") ?? appUrl],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        // After "#", so that the token never gets into server logs.
        const link = `${appUrl}/#reset=${token}`;
        sendLater({
          to: user.email,
          subject: "Новий пароль для Mini Storyboard Studio",
          text: `Щоб задати новий пароль, відкрийте посилання:\n${link}\n\nВоно діє 1 годину й лише один раз. Якщо ви цього не просили, нічого не робіть: пароль не зміниться.`,
        });
      },
    },
    // Not needed to work with one's own scenes, only to share them and to see other people's.
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: 3 * 24 * 60 * 60,
      sendVerificationEmail: async ({ user, token }) => {
        if (!mailReady()) return;
        sendLater({
          to: user.email,
          subject: "Підтвердьте пошту в Mini Storyboard Studio",
          text: `Щоб підтвердити пошту, відкрийте посилання:\n${appUrl}/#verify=${token}\n\nВоно діє 3 дні. Якщо ви не створювали акаунт, нічого не робіть.`,
        });
      },
      afterEmailVerification: async (user) => onVerified(user.email),
    },
    // An account whose email isn't confirmed is not joined with Google: anybody could have
    // made it. That is how Better Auth works by default.
    ...(google && { socialProviders: { google: { ...google, prompt: "select_account" } } }),
    // Fixed: the live stream and the actions have no way to renew the cookie.
    session: { expiresIn: 30 * 24 * 60 * 60, disableSessionRefresh: true },
    // By default the limits work only in production.
    rateLimit: { enabled: true },
    advanced: { ipAddress: { ipAddressHeaders: [IP_HEADER] } },
    databaseHooks: {
      user: { create: { after: async (user) => addStartingCharacters(db, user.id) } },
    },
  });
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  return auth;
}

/** For the limits on attempts, which are counted per address. */
export function headersWithIp(request: FastifyRequest): Headers {
  const headers = fromNodeHeaders(request.headers);
  headers.set(IP_HEADER, request.ip);
  return headers;
}
