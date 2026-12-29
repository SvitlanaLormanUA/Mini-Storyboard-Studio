import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import { createApp } from "../server/app.ts";
import { createAuth } from "../server/auth.ts";
import { openDatabase } from "../server/database.ts";
import type { Mail } from "../server/mailer.ts";
import { createDemoLlm } from "../server/llm/demo.ts";
import { Workspaces } from "../server/workspaces.ts";
import { ROUTES } from "../shared/api.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";
import { HEARTBEAT_MS, SIGNED_OUT, type AppState } from "../shared/types.ts";

const PASSWORD = "correct horse";

async function start() {
  const db = openDatabase(join(mkdtempSync(join(tmpdir(), "api-")), "studio.db"));
  const generate = async () => ({ imageUrl: "https://example.com/a.jpg" });
  const letters: Mail[] = [];
  const auth = await createAuth({
    db,
    secret: "a secret only for tests, long enough",
    appUrl: "http://studio.test",
    mailer: () => async (mail) => void letters.push(mail),
  });
  const workspaces = new Workspaces({ db, llm: createDemoLlm(0), generate });
  const llmInfo = () => ({ provider: "demo", model: "demo", ready: true, demo: true });
  const app = createApp({ auth, workspaces, llmInfo });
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
  return { app, db, signUp, letters, resetToken, post };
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
    expect(states[0]?.user).toEqual({ email: "anya@example.com" });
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
    expect(letters.map(({ to }) => to)).toEqual(["anya@example.com"]);
  });
});
