import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addStartingCharacters, openDatabase } from "../server/database.ts";
import { GenerationError, type GeneratedImage } from "../server/generator.ts";
import { createDemoLlm } from "../server/llm/demo.ts";
import { Queue } from "../server/queue.ts";
import { Store } from "../server/store.ts";
import { MAX_PARALLEL, Studio } from "../server/studio.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";
import { queuePositions, shotStatus } from "../shared/status.ts";
import type { Shot } from "../shared/types.ts";

let file: string;
beforeEach(() => {
  file = join(mkdtempSync(join(tmpdir(), "studio-")), "studio.db");
});

/** A generator whose jobs finish when the test says so. */
function manualGenerator() {
  const jobs: { prompt: string; done: (url: string) => void; fail: () => void }[] = [];
  const generate = (prompt: string) =>
    new Promise<GeneratedImage>((resolve, reject) => {
      jobs.push({
        prompt,
        done: (imageUrl) => resolve({ imageUrl }),
        fail: () => reject(new GenerationError("Сервіс перевантажений.")),
      });
    });
  return { generate, jobs };
}

function boot() {
  const db = openDatabase(file);
  let store = new Store(db, "anya");
  // Empty only the first time, not after a "restart".
  if (store.characters.length === 0) {
    addStartingCharacters(db, "anya");
    store = new Store(db, "anya");
  }
  const gen = manualGenerator();
  const studio = new Studio({
    store,
    llm: createDemoLlm(0),
    generate: gen.generate,
    queue: new Queue(MAX_PARALLEL),
  });
  return { store, studio, jobs: gen.jobs };
}

async function withBoard() {
  const app = boot();
  const scene = app.studio.createScene(SAMPLE_SCENE);
  await vi.waitFor(() => expect(scene.breakdown.status).toBe("done"));
  const count = (status: string) => scene.shots.filter((s) => shotStatus(s) === status).length;
  return { ...app, scene, count, shot: (i: number) => scene.shots[i] as Shot };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("generation", () => {
  it("runs 3 at a time and a failure doesn't touch the others", async () => {
    const { studio, scene, jobs, count } = await withBoard();
    studio.generateMany(scene.id, "idle");
    expect(count("generating")).toBe(3);
    expect(count("queued")).toBe(scene.shots.length - 3);

    jobs[1]?.fail();
    await tick();
    expect(count("failed")).toBe(1);
    expect(count("generating")).toBe(3);

    let peak = 0;
    for (let i = 0; i < jobs.length; i++) {
      peak = Math.max(peak, count("generating"));
      jobs[i]?.done(`img-${i}`);
      await tick();
    }
    expect(peak).toBe(3);
    expect(count("ready")).toBe(scene.shots.length - 1);
  });

  it("numbers the queue in order", async () => {
    const { studio, scene, store, shot } = await withBoard();
    studio.generateMany(scene.id, "idle");
    const positions = queuePositions(store.scenes);
    expect(positions.get(shot(3).takes[0]?.id ?? "")).toBe(1);
    expect(positions.get(shot(13).takes[0]?.id ?? "")).toBe(11);
  });

  it("adds takes, keeps old ones and doesn't switch the picture", async () => {
    const { studio, scene, jobs, shot } = await withBoard();
    for (const url of ["a", "b"]) {
      studio.generateTake(scene.id, shot(0).id);
      jobs.at(-1)?.done(url);
      await tick();
    }
    expect(shot(0).takes.map((t) => t.imageUrl)).toEqual(["a", "b"]);
    expect(shot(0).selectedTakeId).toBe(shot(0).takes[0]?.id);
  });

  it("refuses a second run while the first is active", async () => {
    const { studio, scene, shot } = await withBoard();
    studio.generateTake(scene.id, shot(0).id);
    expect(() => studio.generateTake(scene.id, shot(0).id)).toThrow("уже генерується");
  });

  it("uses edits made while the shot was waiting", async () => {
    const { studio, scene, jobs, shot } = await withBoard();
    studio.generateMany(scene.id, "idle");
    const { duration, outfits, line } = shot(3);
    studio.editShot(scene.id, shot(3).id, { duration, outfits, line, action: "Claire stands up" });
    jobs[0]?.done("x");
    await tick();
    expect(jobs[3]?.prompt).toContain("Claire stands up");
  });

  it("puts Maya's changed clothes into the prompt", async () => {
    const { studio, scene, jobs, shot } = await withBoard();
    studio.generateTake(scene.id, shot(12).id);
    expect(jobs[0]?.prompt).toContain(
      "long dark wavy hair, brown eyes, wearing red silk slip dress, wrapped in",
    );
    expect(jobs[0]?.prompt).toContain("no jacket");
  });
});

describe("notifications", () => {
  it("tells once about a whole run, with its counts", async () => {
    const { studio, store, scene, jobs } = await withBoard();
    expect(store.notifications).toMatchObject([
      { type: "breakdown-done", shots: scene.shots.length, sceneId: scene.id, read: false },
    ]);
    studio.generateMany(scene.id, "idle");
    for (let i = 0; i < jobs.length; i++) {
      expect(store.notifications).toHaveLength(1);
      if (i === 1) jobs[i]?.fail();
      else jobs[i]?.done(`img-${i}`);
      await tick();
    }
    const ready = scene.shots.length - 1;
    expect(store.notifications.slice(1)).toMatchObject([{ type: "frames", ready, failed: 1 }]);

    studio.generateMany(scene.id, "failed");
    jobs.at(-1)?.done("again");
    await tick();
    expect(store.notifications.at(-1)).toMatchObject({ type: "frames", ready: 1, failed: 0 });
  });

  it("keeps them and what was read after a restart", async () => {
    const { studio, store, scene } = await withBoard();
    studio.readNotifications("another scene");
    expect(store.notifications[0]?.read).toBe(false);
    studio.readNotifications(scene.id);
    expect(boot().store.notifications).toMatchObject([{ sceneId: scene.id, read: true }]);
  });

  it("drops the oldest ones", () => {
    const { store } = boot();
    for (let i = 0; i < 60; i++) {
      store.addNotification({ id: `s${i}`, title: "" }, { type: "breakdown-failed" });
    }
    store.commit();
    const { notifications } = boot().store;
    expect(notifications).toHaveLength(50);
    expect(notifications[0]?.sceneId).toBe("s10");
  });
});

describe("approval and edits", () => {
  it("approves only ready takes and locks editing", async () => {
    const { studio, scene, jobs, shot } = await withBoard();
    const target = shot(0);
    studio.generateTake(scene.id, target.id);
    const takeId = target.takes[0]?.id ?? "";
    expect(() => studio.approveTake(scene.id, target.id, takeId)).toThrow("ще не готовий");
    jobs[0]?.done("a");
    await tick();
    studio.generateTake(scene.id, target.id);
    expect(() => studio.approveTake(scene.id, target.id, takeId)).toThrow("Дочекайтесь");
    jobs.at(-1)?.fail();
    await tick();
    studio.approveTake(scene.id, target.id, takeId);
    expect(shotStatus(target)).toBe("approved");
    expect(() => studio.editShot(scene.id, target.id, { ...target })).toThrow("Зніміть апрув");
  });

  it("applies the same rules to manual edits", async () => {
    const { studio, scene, shot } = await withBoard();
    const { action, outfits, line } = shot(5);
    expect(() =>
      studio.editShot(scene.id, shot(5).id, { duration: 2, action, outfits, line }),
    ).toThrow("Репліка не вміщується");
  });
});

describe("restart", () => {
  it("keeps the order of scenes and a changed character list", () => {
    const { studio } = boot();
    const first = studio.createScene("First");
    const second = studio.createScene("Second");
    studio.addCharacter({ name: "Nurse", look: "45", outfit: "scrubs" });
    // An update of an old scene must not move it to the end.
    first.title = "Renamed";
    studio.addCharacter({ name: "Doctor", look: "50", outfit: "coat" });

    const { store } = boot();
    expect(store.scenes.map((s) => [s.id, s.title])).toEqual([
      [first.id, "Renamed"],
      [second.id, "Second"],
    ]);
    expect(store.characters.map((c) => c.id)).toEqual(["maya", "claire", "nurse", "doctor"]);
  });

  it("restores the board and resumes unfinished takes", async () => {
    const first = await withBoard();
    first.studio.generateMany(first.scene.id, "idle");
    first.jobs[0]?.done("kept");
    await tick();

    const second = boot();
    const shots = second.store.scenes[0]?.shots ?? [];
    expect(shots[0]?.takes[0]?.imageUrl).toBe("kept");
    expect(shots.filter((s) => shotStatus(s) === "generating")).toHaveLength(3);
    // The interrupted ones run first, not the ones that were still waiting.
    expect(shots.slice(1, 4).map(shotStatus)).toEqual(["generating", "generating", "generating"]);
  });

  it("doesn't leave a cut-off breakdown spinning forever", async () => {
    boot().studio.createScene(SAMPLE_SCENE);
    const { store } = boot();
    expect(store.scenes[0]?.breakdown.status).toBe("failed");
  });

  it("keeps a copy of a damaged data file", () => {
    const damaged = "not a database ".repeat(100);
    writeFileSync(file, damaged);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(boot().store.scenes).toEqual([]);
    const backup = String(log.mock.calls[0]?.[0]).match(/як (\S+)\. /)?.[1] ?? "";
    expect(readFileSync(backup, "utf8")).toBe(damaged);
    log.mockRestore();
  });
});
