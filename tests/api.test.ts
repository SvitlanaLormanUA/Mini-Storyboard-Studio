import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.ts";
import { createDemoLlm } from "../server/llm/demo.ts";
import { Store } from "../server/store.ts";
import { Studio } from "../server/studio.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";
import type { AppState } from "../shared/types.ts";

function boot() {
  const store = new Store(join(mkdtempSync(join(tmpdir(), "api-")), "studio.db"));
  const generate = async () => ({ imageUrl: "https://example.com/a.jpg" });
  const studio = new Studio({ store, llm: createDemoLlm(0), generate });
  const llmInfo = () => ({ provider: "demo", model: "demo", ready: true, demo: true });
  return { store, app: createApp({ studio, store, llmInfo }) };
}

describe("API", () => {
  it("answers every action with the changed entity in `data`", async () => {
    const { app, store } = boot();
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
    const { app, store } = boot();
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
    const { app, store } = boot();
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
    const { app } = boot();
    await app.ready();
    const states: AppState[] = [];
    const socket = await app.injectWS(
      "/api/events",
      {},
      { onInit: (ws) => ws.on("message", (data) => states.push(JSON.parse(String(data)))) },
    );
    await vi.waitFor(() => expect(states).toHaveLength(1));
    const payload = { name: "Nurse", look: "45", outfit: "scrubs" };
    await app.inject({ method: "POST", url: "/api/characters", payload });
    await vi.waitFor(() => expect(states.at(-1)?.characters).toHaveLength(3));
    socket.terminate();
  });

  it("doesn't show the state to another site", async () => {
    const { app } = boot();
    await app.ready();
    const headers = { host: "localhost:5173", origin: "https://evil.example" };
    await expect(app.injectWS("/api/events", { headers })).rejects.toThrow("403");
    const payload = { text: SAMPLE_SCENE };
    const response = await app.inject({ method: "POST", url: "/api/scenes", headers, payload });
    expect(response.statusCode).toBe(403);
  });

  it.each([
    ["a rule of the studio", "/api/scenes/nope/generate", '{"status":"idle"}', 404],
    ["a wrong body", "/api/scenes", '{"text":""}', 400],
    ["broken JSON", "/api/scenes", "{", 400],
    ["an unknown address", "/api/nope", "{}", 404],
  ])("reports %s in the same `error` shape", async (_, url, payload, status) => {
    const response = await boot().app.inject({
      method: "POST",
      url,
      payload,
      headers: { "content-type": "application/json" },
    });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error: { message: expect.any(String) } });
  });
});
