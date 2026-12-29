import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { InjectOptions } from "fastify";
import { createApp } from "../server/app.ts";
import { Auth } from "../server/auth.ts";
import { openDatabase } from "../server/database.ts";
import type { Mail } from "../server/mailer.ts";
import { createDemoLlm } from "../server/llm/demo.ts";
import { Workspaces } from "../server/workspaces.ts";
import { ROUTES } from "../shared/api.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";
import { SIGNED_OUT, type AppState } from "../shared/types.ts";

const PASSWORD = "correct horse";
const PUBLIC = ["register", "login", "requestReset", "resetPassword", "verifyEmail"];

async function start() {
  const db = openDatabase(join(mkdtempSync(join(tmpdir(), "api-")), "studio.db"));
  const generate = async () => ({ imageUrl: "https://example.com/a.jpg" });
  const letters: Mail[] = [];
  const send = async (mail: Mail) => void letters.push(mail);
  const auth = new Auth(db, () => ({ sends: true, appUrl: "http://studio.test", send }));
  const workspaces = new Workspaces({ db, llm: createDemoLlm(0), generate });
  const llmInfo = () => ({ provider: "demo", model: "demo", ready: true, demo: true });
  const app = createApp({ auth, workspaces, llmInfo });
  await app.ready();

  /** Signs up and returns requests made with that user's cookie. */
  const signUp = async (email: string) => {
    const payload = { email, password: PASSWORD };
    const response = await app.inject({ method: "POST", url: "/api/users", payload });
    const cookie = String(response.headers["set-cookie"]).split(";")[0]!;
    const { store } = workspaces.get(auth.session(cookie.split("=")[1])!.user.id);
    const inject = (options: InjectOptions) =>
      app.inject({ ...options, headers: { cookie, ...options.headers } });
    return { store, cookie, app: { inject } };
  };
  /** The token from the latest letter of this kind. */
  const token = (kind: "verify" | "reset") => {
    const links = letters.map(({ text }) => text.match(/http:\/\/studio\.test\/#(\w+)=(\S+)/));
    return links.findLast((link) => link?.[1] === kind)?.[2] ?? "";
  };
  const request = (method: "POST" | "PUT", url: string, payload: object) =>
    app.inject({ method, url, payload });
  return { app, db, signUp, letters, token, request };
}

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
    const response = await app.inject({ method: "DELETE", url: "/api/session", headers });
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
      if (PUBLIC.includes(action)) continue;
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

  it("signs out every tab of the session and forgets its cookie", async () => {
    const { app, server, cookie } = await boot();
    const tabs = [await listen(server, cookie), await listen(server, cookie)];
    expect((await app.inject({ method: "DELETE", url: "/api/session" })).statusCode).toBe(200);
    for (const { codes } of tabs) await vi.waitFor(() => expect(codes).toEqual([SIGNED_OUT]));
    const payload = { text: SAMPLE_SCENE };
    const after = await app.inject({ method: "POST", url: "/api/scenes", payload });
    expect(after.statusCode).toBe(401);
  });

  it("signs in with the right password only, whatever the case of the email", async () => {
    const { app, signUp } = await start();
    const { cookie } = await signUp("anya@example.com");
    const login = (email: string, password: string) =>
      app.inject({ method: "POST", url: "/api/session", payload: { email, password } });
    const wrong = await login("anya@example.com", "wrong password");
    const unknown = await login("nobody@example.com", PASSWORD);
    expect([wrong.statusCode, unknown.statusCode]).toEqual([401, 401]);
    expect(wrong.json()).toEqual(unknown.json());

    const right = await login(" Anya@Example.com ", PASSWORD);
    expect(right.statusCode).toBe(200);
    expect(right.headers["set-cookie"]).toMatch(/HttpOnly; SameSite=Lax/);
    expect(right.headers["set-cookie"]).not.toContain(cookie);
  });

  it("refuses a taken email, a bad one and a short password", async () => {
    const { app, signUp } = await start();
    await signUp("anya@example.com");
    const register = async (email: string, password: string) =>
      (await app.inject({ method: "POST", url: "/api/users", payload: { email, password } }))
        .statusCode;
    expect(await register("ANYA@example.com", PASSWORD)).toBe(409);
    expect(await register("anya", PASSWORD)).toBe(400);
    expect(await register("oleh@example.com", "short")).toBe(400);
  });

  it("stops password guessing", async () => {
    const { app, signUp } = await start();
    await signUp("anya@example.com");
    const guess = () => {
      const payload = { email: "anya@example.com", password: "guess" };
      return app.inject({ method: "POST", url: "/api/session", payload });
    };
    const codes = (await Promise.all(Array.from({ length: 12 }, guess))).map((r) => r.statusCode);
    expect(codes.filter((code) => code === 401)).toHaveLength(10);
    expect(codes.filter((code) => code === 429)).toHaveLength(2);
  });
});

describe("letters", () => {
  const RESET = "/api/password-reset";
  const VERIFY = "/api/email-verification";

  it("sets a new password once, ends old sessions and confirms the email", async () => {
    const { app, signUp, token, request } = await start();
    const { cookie } = await signUp("anya@example.com");
    const tab = await listen(app, cookie);
    expect((await request("POST", RESET, { email: "Anya@example.com" })).statusCode).toBe(200);
    const link = token("reset");

    // A refused password must not use up the link.
    const short = await request("PUT", RESET, { token: link, password: "short" });
    expect(short.statusCode).toBe(400);
    const done = await request("PUT", RESET, { token: link, password: "brand new one" });
    expect(done.statusCode).toBe(200);
    await vi.waitFor(() => expect(tab.codes).toEqual([SIGNED_OUT]));

    const login = async (password: string) =>
      (await request("POST", "/api/session", { email: "anya@example.com", password })).statusCode;
    expect(await login(PASSWORD)).toBe(401);
    expect(await login("brand new one")).toBe(200);
    const again = await request("PUT", RESET, { token: link, password: "another one" });
    expect(again.statusCode).toBe(410);

    const fresh = await listen(app, String(done.headers["set-cookie"]).split(";")[0]!);
    await vi.waitFor(() => expect(fresh.states[0]?.user.verified).toBe(true));
    fresh.socket.terminate();
  });

  it("doesn't tell whether an account exists", async () => {
    const { signUp, letters, request } = await start();
    await signUp("anya@example.com");
    const known = await request("POST", RESET, { email: "anya@example.com" });
    const unknown = await request("POST", RESET, { email: "nobody@example.com" });
    expect([unknown.statusCode, unknown.json()]).toEqual([known.statusCode, known.json()]);
    expect(letters.some(({ to }) => to === "nobody@example.com")).toBe(false);
  });

  it("confirms an email in every open tab", async () => {
    const { app, signUp, token, request } = await start();
    const { cookie } = await signUp("anya@example.com");
    const { states, socket } = await listen(app, cookie);
    await vi.waitFor(() => expect(states[0]?.user.verified).toBe(false));
    expect((await request("PUT", VERIFY, { token: token("verify") })).statusCode).toBe(200);
    await vi.waitFor(() => expect(states.at(-1)?.user.verified).toBe(true));
    socket.terminate();
  });

  it("refuses a link of another kind, an old one and one replaced by a newer letter", async () => {
    const { app, db, signUp, token, request } = await start();
    const { cookie } = await signUp("anya@example.com");
    const verify = async (value: string) =>
      (await request("PUT", VERIFY, { token: value })).statusCode;
    const first = token("verify");
    const reset = await request("PUT", RESET, { token: first, password: "brand new one" });
    expect(reset.statusCode).toBe(410);

    await app.inject({ method: "POST", url: VERIFY, headers: { cookie }, payload: {} });
    expect(token("verify")).not.toBe(first);
    expect(await verify(first)).toBe(410);
    db.exec("UPDATE email_tokens SET expires_at = 0");
    expect(await verify(token("verify"))).toBe(410);
  });

  it("limits letters to one address", async () => {
    const { request } = await start();
    const codes = [];
    for (let i = 0; i < 4; i++) {
      codes.push((await request("POST", RESET, { email: "a@example.com" })).statusCode);
    }
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});
