import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import { createApp } from "../server/app.ts";
import { createAuth } from "../server/auth.ts";
import { openDatabase } from "../server/database.ts";
import type { Mail } from "../server/mailer.ts";
import { createDemoLlm } from "../server/llm/demo.ts";
import { Sharing } from "../server/sharing.ts";
import { Workspaces } from "../server/workspaces.ts";
import { ROUTES } from "../shared/api.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";
import { HEARTBEAT_MS, SIGNED_OUT, type AppState } from "../shared/types.ts";

const PASSWORD = "correct horse";

async function start(google?: { clientId: string; clientSecret: string }, hasMail = true) {
  const mailReady = () => hasMail;
  const db = openDatabase(join(mkdtempSync(join(tmpdir(), "api-")), "studio.db"));
  const generate = async () => ({ imageUrl: "https://example.com/a.jpg" });
  const letters: Mail[] = [];
  const mailer = () => async (mail: Mail) => void letters.push(mail);
  const sharing = new Sharing({ db, mailer, mailReady, appUrl: "http://studio.test" });
  const auth = await createAuth({
    db,
    google,
    onVerified: (email) => sharing.notify(email),
    secret: "a secret only for tests, long enough",
    appUrl: "http://studio.test",
    mailer,
    mailReady,
  });
  const workspaces = new Workspaces({ db, llm: createDemoLlm(0), generate });
  const llmInfo = () => ({ provider: "demo", model: "demo", ready: true, demo: true });
  const app = createApp({
    auth,
    workspaces,
    sharing,
    signInOptions: { google: google !== undefined },
    llmInfo,
    mailReady,
  });
  await app.ready();

  /** A new address each time, unless the test is about the limits. */
  const post = (path: string, payload: object, options: InjectOptions = {}) =>
    app.inject({
      method: "POST",
      url: `/api/auth/${path}`,
      payload,
      remoteAddress: `10.0.${Math.floor(visitors / 250)}.${++visitors % 250}`,
      ...options,
    });

  /** Signs up and returns requests made with that user's cookie. */
  const signUp = async (email: string) => {
    const response = await post("sign-up/email", { email, name: email, password: PASSWORD });
    const cookie = cookieOf(response);
    const { store } = workspaces.get(response.json().user.id);
    const inject = (options: InjectOptions) =>
      app.inject({ ...options, headers: { cookie, ...options.headers } });
    return { store, cookie, app: { inject } };
  };
  const resetToken = () => letters.at(-1)?.text.match(/studio\.test\/#reset=(\S+)/)?.[1] ?? "";
  /** Opens the link from the latest confirmation letter to this address. */
  const verify = async (email: string) => {
    const letter = letters.findLast(({ to, text }) => to === email && text.includes("#verify="));
    const token = letter?.text.match(/#verify=(\S+)/)?.[1];
    return app.inject({ url: `/api/auth/verify-email?token=${token}` });
  };
  return { app, db, signUp, verify, letters, resetToken, post };
}

let visitors = 0;
const cookieOf = (response: LightMyRequestResponse) =>
  response.cookies.map(({ name, value }) => `${name}=${encodeURIComponent(value)}`).join("; ");

async function boot() {
  const { app, signUp } = await start();
  const user = await signUp("anya@example.com");
  return { ...user, server: app };
}

/** Collects what the event stream sends. */
async function listen(app: ReturnType<typeof createApp>, cookie: string) {
  const states: AppState[] = [];
  const codes: number[] = [];
  const socket = await app.injectWS(
    "/api/events",
    { headers: { cookie } },
    {
      onInit: (ws) => {
        ws.on("message", (data) => states.push(JSON.parse(String(data))));
        ws.on("close", (code) => codes.push(code));
      },
    },
  );
  return { states, codes, socket };
}

describe("API", () => {
  it("answers every action with the changed entity in `data`", async () => {
    const { app, store } = await boot();
    const created = await app.inject({
      method: "POST",
      url: "/api/scenes",
      payload: { text: SAMPLE_SCENE },
    });
    const { id } = created.json().data;
    await vi.waitFor(() => expect(store.scenes[0]?.breakdown.status).toBe("done"));
    const shotId = store.scenes[0]!.shots[0]!.id;
    const url = `/api/scenes/${id}/shots/${shotId}`;

    const take = await app.inject({ method: "POST", url: `${url}/takes`, payload: {} });
    expect(take.json().data).toMatchObject({ id: shotId, takes: [{}] });
    await vi.waitFor(() => expect(store.scenes[0]!.shots[0]!.takes[0]!.status).toBe("ready"));

    const takeId = store.scenes[0]!.shots[0]!.takes[0]!.id;
    const approved = await app.inject({
      method: "PUT",
      url: `${url}/approval`,
      payload: { takeId },
    });
    expect(approved.json().data.approvedTakeId).toBe(takeId);
    const removed = await app.inject({ method: "DELETE", url: `${url}/approval` });
    expect(removed.json().data.approvedTakeId).toBeNull();
  });

  it("lets Anya give a line to someone outside the character list", async () => {
    const { app, store } = await boot();
    await app.inject({ method: "POST", url: "/api/scenes", payload: { text: SAMPLE_SCENE } });
    const scene = store.scenes[0]!;
    await vi.waitFor(() => expect(scene.breakdown.status).toBe("done"));
    const edited = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${scene.id}/shots/${scene.shots[0]!.id}`,
      payload: { duration: 4, action: "A", outfits: {}, line: { speaker: " Nurse ", text: "Hi." } },
    });
    expect(edited.json().data.line).toEqual({ speaker: "Nurse", text: "Hi." });
  });

  it("adds a character for good and removes only an unused one", async () => {
    const { app, store } = await boot();
    const nurse = { name: "Night Nurse", look: "45, grey bun", outfit: "blue scrubs" };
    const add = () => app.inject({ method: "POST", url: "/api/characters", payload: nurse });
    expect((await add()).json().data).toEqual({ id: "night-nurse", ...nurse });
    expect((await add()).statusCode).toBe(409);
    expect(store.characters).toHaveLength(3);

    await app.inject({ method: "POST", url: "/api/scenes", payload: { text: SAMPLE_SCENE } });
    await vi.waitFor(() => expect(store.scenes[0]?.breakdown.status).toBe("done"));
    const remove = (id: string) => app.inject({ method: "DELETE", url: `/api/characters/${id}` });
    expect((await remove("maya")).statusCode).toBe(409);
    expect((await remove("night-nurse")).statusCode).toBe(200);
    expect(store.characters.map((c) => c.id)).toEqual(["maya", "claire"]);
  });

  it("pushes the state on connect and after a change", async () => {
    const { app, server, cookie } = await boot();
    const { states, socket } = await listen(server, cookie);
    await vi.waitFor(() => expect(states).toHaveLength(1));
    expect(states[0]?.user).toEqual({ email: "anya@example.com", verified: false });
    const payload = { name: "Nurse", look: "45", outfit: "scrubs" };
    await app.inject({ method: "POST", url: "/api/characters", payload });
    await vi.waitFor(() => expect(states.at(-1)?.characters).toHaveLength(3));
    socket.terminate();
  });

  it("refuses requests and streams from another site", async () => {
    const { app, server, cookie } = await boot();
    const headers = { cookie, host: "localhost:5173", origin: "https://evil.example" };
    await expect(server.injectWS("/api/events", { headers })).rejects.toThrow("403");
    const response = await app.inject({ method: "POST", url: "/api/auth/sign-out", headers });
    expect(response.statusCode).toBe(403);
  });

  it.each([
    ["a rule of the studio", "/api/scenes/nope/generate", '{"status":"idle"}', 404],
    ["a wrong body", "/api/scenes", '{"text":""}', 400],
    ["broken JSON", "/api/scenes", "{", 400],
    ["an unknown address", "/api/nope", "{}", 404],
  ])("reports %s in the same `error` shape", async (_, url, payload, status) => {
    const response = await (
      await boot()
    ).app.inject({
      method: "POST",
      url,
      payload,
      headers: { "content-type": "application/json" },
    });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error: { message: expect.any(String) } });
  });
});

describe("accounts", () => {
  it("needs a session for every studio action and for the stream", async () => {
    const { app } = await start();
    for (const [action, { method, path }] of Object.entries(ROUTES)) {
      const response = await app.inject({ method, url: path, payload: {} });
      expect([action, response.statusCode]).toEqual([action, 401]);
    }
    const { codes, states } = await listen(app, "session=made-up");
    await vi.waitFor(() => expect(codes).toEqual([SIGNED_OUT]));
    expect(states).toEqual([]);
  });

  it("never shows or changes another user's scenes", async () => {
    const { app, signUp } = await start();
    const anya = await signUp("anya@example.com");
    const oleh = await signUp("oleh@example.com");
    const { states, socket } = await listen(app, oleh.cookie);
    await anya.app.inject({ method: "POST", url: "/api/scenes", payload: { text: SAMPLE_SCENE } });
    const scene = anya.store.scenes[0]!;
    await vi.waitFor(() => expect(scene.breakdown.status).toBe("done"));

    const url = `/api/scenes/${scene.id}`;
    const attempts: InjectOptions[] = [
      { method: "POST", url: `${url}/generate`, payload: { status: "idle" } },
      { method: "POST", url: `${url}/breakdown`, payload: {} },
      { method: "POST", url: `${url}/shots/${scene.shots[0]!.id}/takes`, payload: {} },
    ];
    for (const attempt of attempts) {
      expect((await oleh.app.inject(attempt)).statusCode).toBe(404);
    }
    expect(scene.shots.every((shot) => shot.takes.length === 0)).toBe(true);
    expect(states.every((state) => state.scenes.length === 0)).toBe(true);
    socket.terminate();
  });

  it("lets a user have a character with the same name as someone else's", async () => {
    const { signUp } = await start();
    for (const email of ["anya@example.com", "oleh@example.com"]) {
      const { app, store } = await signUp(email);
      const payload = { name: "Nurse", look: "45", outfit: "scrubs" };
      const response = await app.inject({ method: "POST", url: "/api/characters", payload });
      expect(response.statusCode).toBe(200);
      expect(store.characters.map((c) => c.id)).toEqual(["maya", "claire", "nurse"]);
    }
  });

  it("signs out every tab and forgets the cookie", async () => {
    const { server, app, cookie } = await boot();
    const tabs = [await listen(server, cookie), await listen(server, cookie)];
    const out = await app.inject({ method: "POST", url: "/api/auth/sign-out", payload: {} });
    expect(out.statusCode).toBe(200);
    const payload = { text: SAMPLE_SCENE };
    const after = await app.inject({ method: "POST", url: "/api/scenes", payload });
    expect(after.statusCode).toBe(401);
    // Noticed at the next heartbeat.
    for (const { codes } of tabs) {
      await vi.waitFor(() => expect(codes).toEqual([SIGNED_OUT]), HEARTBEAT_MS + 1000);
    }
  });

  it("signs in with the right password only, whatever the case of the email", async () => {
    const { app, signUp, post } = await start();
    await signUp("anya@example.com");
    const wrong = await post("sign-in/email", { email: "anya@example.com", password: "wrong one" });
    const unknown = await post("sign-in/email", { email: "no@example.com", password: PASSWORD });
    expect([wrong.statusCode, unknown.statusCode]).toEqual([401, 401]);
    expect(wrong.json()).toEqual(unknown.json());

    const right = await post("sign-in/email", { email: "Anya@Example.com", password: PASSWORD });
    expect(right.cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    const { states, socket } = await listen(app, cookieOf(right));
    await vi.waitFor(() => expect(states[0]?.user.email).toBe("anya@example.com"));
    socket.terminate();
  });

  it("answers a mistake with a code that the interface can translate", async () => {
    const { signUp, post } = await start();
    await signUp("anya@example.com");
    const code = async (email: string, password: string) =>
      (await post("sign-up/email", { email, name: email, password })).json().code;
    expect(await code("anya@example.com", PASSWORD)).toBe("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL");
    expect(await code("oleh@example.com", "short")).toBe("PASSWORD_TOO_SHORT");
  });

  it("limits attempts of one visitor, who can't pretend to be another", async () => {
    const { post } = await start();
    const guess = (address: string, headers = {}) =>
      post(
        "sign-in/email",
        { email: "anya@example.com", password: "guess guess" },
        { remoteAddress: address, headers },
      ).then((response) => response.statusCode);
    const codes = [];
    for (let i = 0; i < 4; i++) {
      codes.push(await guess("192.0.2.1", { "x-client-ip": `198.51.100.${i}` }));
    }
    expect(codes).toEqual([401, 401, 401, 429]);
    expect(await guess("192.0.2.2")).toBe(401);
    // Through the proxy on this computer it is the visitor who counts, not the proxy.
    expect(await guess("127.0.0.1", { "x-forwarded-for": "192.0.2.1" })).toBe(429);
    expect(await guess("127.0.0.1", { "x-forwarded-for": "192.0.2.3" })).toBe(401);
  });

  it("sets a new password once and ends old sessions", async () => {
    const { signUp, resetToken, post } = await start();
    const email = "anya@example.com";
    const { app } = await signUp(email);
    expect((await post("request-password-reset", { email })).statusCode).toBe(200);
    const token = resetToken();
    const reset = async (newPassword: string) =>
      (await post("reset-password", { token, newPassword })).statusCode;

    // A refused password must not use up the link.
    expect(await reset("short")).toBe(400);
    expect(await reset("brand new one")).toBe(200);
    expect(await reset("another one")).toBe(400);

    const old = await app.inject({ method: "POST", url: "/api/scenes", payload: { text: "A" } });
    expect(old.statusCode).toBe(401);
    const signIn = async (password: string) =>
      (await post("sign-in/email", { email, password })).statusCode;
    expect(await signIn(PASSWORD)).toBe(401);
    expect(await signIn("brand new one")).toBe(200);
  });

  it("doesn't tell whether an account exists", async () => {
    const { signUp, letters, post } = await start();
    await signUp("anya@example.com");
    const known = await post("request-password-reset", { email: "anya@example.com" });
    const unknown = await post("request-password-reset", { email: "nobody@example.com" });
    expect([unknown.statusCode, unknown.json()]).toEqual([known.statusCode, known.json()]);
    expect(letters.some(({ to }) => to === "nobody@example.com")).toBe(false);
  });
});

describe("sharing", () => {
  /** Anya has a board and a confirmed email; Oleh has only signed up. */
  async function withGuest() {
    const studio = await start();
    const anya = await studio.signUp("anya@example.com");
    await studio.verify("anya@example.com");
    const oleh = await studio.signUp("oleh@example.com");
    await anya.app.inject({ method: "POST", url: "/api/scenes", payload: { text: SAMPLE_SCENE } });
    const scene = anya.store.scenes[0]!;
    await vi.waitFor(() => expect(scene.breakdown.status).toBe("done"));
    const people = `/api/scenes/${scene.id}/people`;
    const invite = (email: string, from = anya) =>
      from.app.inject({ method: "POST", url: people, payload: { email } });
    return { ...studio, anya, oleh, scene, people, invite };
  }

  it("shows a scene live, but only to a confirmed email", async () => {
    const { app, anya, oleh, scene, invite, verify, letters } = await withGuest();
    const { states, socket } = await listen(app, oleh.cookie);
    expect((await invite(" Oleh@Example.com ")).json().data).toEqual(["oleh@example.com"]);
    expect(letters.at(-1)).toMatchObject({ to: "oleh@example.com" });
    expect(letters.at(-1)?.text).toContain(`http://studio.test/#${scene.id}`);
    await vi.waitFor(() => expect(states.length).toBeGreaterThan(1));
    expect(states.every(({ shared }) => shared.length === 0)).toBe(true);

    await verify("oleh@example.com");
    await vi.waitFor(() => expect(states.at(-1)?.shared).toHaveLength(1));
    expect(states.at(-1)?.shared[0]).toMatchObject({ owner: "anya@example.com" });
    expect(states.at(-1)?.scenes).toEqual([]);

    const url = `/api/scenes/${scene.id}/shots/${scene.shots[0]!.id}/takes`;
    await anya.app.inject({ method: "POST", url, payload: {} });
    await vi.waitFor(() =>
      expect(states.at(-1)?.shared[0]?.scene.shots[0]?.takes[0]?.status).toBe("ready"),
    );
    socket.terminate();
  });

  it("tells about a shared scene once, when its email is confirmed", async () => {
    const { app, oleh, scene, invite, verify } = await withGuest();
    await invite("oleh@example.com");
    expect(oleh.store.notifications).toEqual([]);
    const { socket } = await listen(app, oleh.cookie);
    await verify("oleh@example.com");
    const expected = [
      { type: "shared", owner: "anya@example.com", sceneId: scene.id, read: false },
    ];
    await vi.waitFor(() => expect(oleh.store.notifications).toMatchObject(expected));
    const again = await listen(app, oleh.cookie);
    await vi.waitFor(() => expect(again.states).toHaveLength(1));
    expect(again.states[0]?.notifications).toMatchObject(expected);

    const url = "/api/notifications/read";
    await oleh.app.inject({ method: "POST", url, payload: { sceneId: scene.id } });
    expect(oleh.store.notifications[0]?.read).toBe(true);
    socket.terminate();
    again.socket.terminate();
  });

  it("lets a guest look and nothing else", async () => {
    const { oleh, scene, people, invite, verify } = await withGuest();
    await verify("oleh@example.com");
    await invite("oleh@example.com");
    const shot = `/api/scenes/${scene.id}/shots/${scene.shots[0]!.id}`;
    const codes = [
      await oleh.app.inject({ method: "POST", url: `${shot}/takes`, payload: {} }),
      await oleh.app.inject({ method: "DELETE", url: `${shot}/approval` }),
      await invite("friend@example.com", oleh),
    ].map((response) => response.statusCode);
    expect(codes).toEqual([404, 404, 404]);
    await oleh.app.inject({ method: "DELETE", url: `${people}/oleh@example.com` });
    expect((await invite("oleh@example.com")).statusCode).toBe(409);
  });

  it("takes the access back at once", async () => {
    const { app, anya, oleh, people, invite, verify } = await withGuest();
    await verify("oleh@example.com");
    await invite("oleh@example.com");
    const { states, socket } = await listen(app, oleh.cookie);
    await vi.waitFor(() => expect(states.at(-1)?.shared).toHaveLength(1));
    const url = `${people}/${encodeURIComponent("oleh@example.com")}`;
    expect((await anya.app.inject({ method: "DELETE", url })).json().data).toEqual([]);
    await vi.waitFor(() => expect(states.at(-1)?.shared).toHaveLength(0));
    socket.terminate();
  });

  it("shows only the characters of that scene", async () => {
    const { app, anya, oleh, invite, verify } = await withGuest();
    const secret = { name: "Secret", look: "x", outfit: "y" };
    await anya.app.inject({ method: "POST", url: "/api/characters", payload: secret });
    await verify("oleh@example.com");
    await invite("oleh@example.com");
    const { states, socket } = await listen(app, oleh.cookie);
    await vi.waitFor(() => expect(states).toHaveLength(1));
    expect(states[0]?.shared[0]?.characters.map((c) => c.id)).toEqual(["maya", "claire"]);
    socket.terminate();
  });

  it("refuses to send invitations that make no sense or are too many", async () => {
    const { oleh, letters, invite } = await withGuest();
    expect((await invite("anya@example.com")).statusCode).toBe(400);
    expect((await invite("not an email")).statusCode).toBe(400);
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await invite(`guest${i}@example.com`)).statusCode);
    expect(codes).toEqual([...Array(10).fill(200), 429]);

    // Oleh's own scene, but his email is not confirmed.
    await oleh.app.inject({ method: "POST", url: "/api/scenes", payload: { text: SAMPLE_SCENE } });
    const own = oleh.store.scenes[0]!;
    await vi.waitFor(() => expect(own.breakdown.status).toBe("done"));
    const before = letters.length;
    const url = `/api/scenes/${own.id}/people`;
    const payload = { email: "friend@example.com" };
    expect((await oleh.app.inject({ method: "POST", url, payload })).statusCode).toBe(403);
    expect(letters).toHaveLength(before);
  });
});

describe("without a mail server", () => {
  it("shares without asking anyone to confirm an email", async () => {
    const { app, signUp, letters } = await start(undefined, false);
    const anya = await signUp("anya@example.com");
    const oleh = await signUp("oleh@example.com");
    expect(letters).toEqual([]);
    await anya.app.inject({ method: "POST", url: "/api/scenes", payload: { text: SAMPLE_SCENE } });
    const scene = anya.store.scenes[0]!;
    await vi.waitFor(() => expect(scene.breakdown.status).toBe("done"));
    const url = `/api/scenes/${scene.id}/people`;
    const payload = { email: "oleh@example.com" };
    expect((await anya.app.inject({ method: "POST", url, payload })).statusCode).toBe(200);

    const { states, socket } = await listen(app, oleh.cookie);
    await vi.waitFor(() => expect(states.length).toBeGreaterThan(0));
    expect(states[0]).toMatchObject({ mailReady: false, user: { verified: true } });
    expect(states[0]?.shared).toHaveLength(1);
    socket.terminate();
  });
});

describe("Google", () => {
  const KEYS = { clientId: "id.apps.googleusercontent.com", clientSecret: "secret" };
  afterEach(() => vi.unstubAllGlobals());

  /** Goes through the whole sign-in with a stand-in for Google's servers. */
  async function signIn(studio: Awaited<ReturnType<typeof start>>, email: string) {
    const begin = await studio.post("sign-in/social", {
      provider: "google",
      callbackURL: "/#scene",
      errorCallbackURL: "/",
    });
    const google = new URL(begin.json().url);
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: "https://accounts.google.com",
      aud: KEYS.clientId,
      sub: `google-${email}`,
      email,
      email_verified: true,
      name: "Name",
      nonce: google.searchParams.get("nonce") ?? undefined,
      iat: now,
      exp: now + 3600,
    };
    const id_token = `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}.c2ln`;
    vi.stubGlobal("fetch", async () =>
      Response.json({ access_token: "a", id_token, token_type: "Bearer", expires_in: 3600 }),
    );
    const state = google.searchParams.get("state");
    const back = await studio.app.inject({
      url: `/api/auth/callback/google?code=c&state=${state}`,
      headers: { cookie: cookieOf(begin) },
    });
    return { google, back };
  }

  it("is offered only when there are keys", async () => {
    const options = async (keys?: typeof KEYS) =>
      (await (await start(keys)).app.inject({ url: "/api/sign-in-options" })).json();
    expect(await options()).toEqual({ data: { google: false } });
    expect(await options(KEYS)).toEqual({ data: { google: true } });
  });

  it("creates an account with a confirmed email and returns to the same scene", async () => {
    const studio = await start(KEYS);
    const { google, back } = await signIn(studio, "new@example.com");
    expect(google.host).toBe("accounts.google.com");
    expect(google.searchParams.get("redirect_uri")).toBe(
      "http://studio.test/api/auth/callback/google",
    );
    expect(back.headers.location).toMatch(/\/#scene$/);
    const { states, socket } = await listen(studio.app, cookieOf(back));
    await vi.waitFor(() => expect(states).toHaveLength(1));
    expect(states[0]?.user).toEqual({ email: "new@example.com", verified: true });
    expect(states[0]?.characters).toHaveLength(2);
    socket.terminate();
  });

  it("joins an account with a password only if its email is confirmed", async () => {
    const studio = await start(KEYS);
    await studio.signUp("anya@example.com");
    const refused = await signIn(studio, "anya@example.com");
    expect(refused.back.headers.location).toContain("error=account_not_linked");

    vi.unstubAllGlobals();
    await studio.verify("anya@example.com");
    const { back } = await signIn(studio, "anya@example.com");
    expect(back.headers.location).toMatch(/\/#scene$/);
  });
});
