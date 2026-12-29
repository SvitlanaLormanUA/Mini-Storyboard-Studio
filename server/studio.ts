import { randomUUID } from "node:crypto";
import { buildImagePrompt } from "../shared/prompt.ts";
import { checkShot, usedCharacters } from "../shared/rules.ts";
import { activeTake, readyTakes, shotStatus } from "../shared/status.ts";
import type { Character, Notification, Scene, Shot, ShotPatch, Take } from "../shared/types.ts";
import { breakDownScene } from "./breakdown/run.ts";
import { UserError } from "./errors.ts";
import { GenerationError, type Generator } from "./generator.ts";
import type { Llm } from "./llm/client.ts";
import type { Queue } from "./queue.ts";
import type { Store } from "./store.ts";

export const MAX_PARALLEL = 3;

interface Deps {
  store: Store;
  llm: Llm;
  generate: Generator;
  /** Common to all users: the limit is on the service, not on a person. */
  queue: Queue;
}

/** Every rule about one user's scenes, shots and takes. Knows nothing about HTTP. */
export class Studio {
  /** Takes finished since the last notification, by scene id. */
  private readonly finished = new Map<string, { ready: number; failed: number }>();

  constructor(private readonly deps: Deps) {
    this.resume();
  }

  addCharacter({ name, look, outfit }: Omit<Character, "id">): Character {
    const { store } = this.deps;
    const id = name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "");
    if (!id) throw new UserError(400, "В імені мають бути літери або цифри.");
    if (store.characters.some((c) => c.id === id)) {
      throw new UserError(409, `Персонаж «${name}» уже є.`);
    }
    const character = { id, name, look, outfit };
    store.characters.push(character);
    store.commit();
    return character;
  }

  /** Only an unused one: shots refer to characters by id. */
  removeCharacter(id: string): Character {
    const { store } = this.deps;
    const index = store.characters.findIndex((c) => c.id === id);
    const character = store.characters[index];
    if (!character) throw new UserError(404, "Персонажа не знайдено.");
    if (store.scenes.some((scene) => scene.breakdown.status === "running")) {
      throw new UserError(409, "Зачекайте, поки LLM поділить сцену на шоти.");
    }
    if (usedCharacters(store.scenes).has(id)) {
      throw new UserError(409, `${character.name} є в шотах, тому видалити не можна.`);
    }
    store.characters.splice(index, 1);
    store.commit();
    return character;
  }

  createScene(text: string): Scene {
    const scene: Scene = {
      id: randomUUID(),
      createdAt: Date.now(),
      title: titleOf(text),
      text,
      breakdown: { status: "running", repair: 0, issues: [], startedAt: Date.now() },
      shots: [],
    };
    this.deps.store.scenes.push(scene);
    this.startBreakdown(scene);
    return scene;
  }

  retryBreakdown(sceneId: string, text?: string): Scene {
    const scene = this.scene(sceneId);
    if (scene.breakdown.status !== "failed") {
      throw new UserError(409, "Сцену вже поділено або її саме ділять на шоти.");
    }
    if (text) {
      scene.text = text;
      scene.title = titleOf(text);
    }
    this.startBreakdown(scene);
    return scene;
  }

  generateTake(sceneId: string, shotId: string): Shot {
    const shot = this.shot(sceneId, shotId);
    if (activeTake(shot)) throw new UserError(409, "Цей шот уже генерується.");
    this.enqueue(this.scene(sceneId), shot);
    this.deps.store.commit();
    return shot;
  }

  /** "Generate all" and "retry failed" in one: every shot in the given state. */
  generateMany(sceneId: string, status: "idle" | "failed"): Scene {
    const scene = this.scene(sceneId);
    for (const shot of scene.shots) {
      if (shotStatus(shot) === status) this.enqueue(scene, shot);
    }
    this.deps.store.commit();
    return scene;
  }

  editShot(sceneId: string, shotId: string, patch: ShotPatch): Shot {
    const shot = this.shot(sceneId, shotId);
    if (shot.approvedTakeId) {
      throw new UserError(409, "Шот апрувнуто. Зніміть апрув, щоб редагувати.");
    }
    const issues = checkShot({ ...shot, ...patch }, this.deps.store.characters);
    if (issues.length > 0) throw new UserError(422, issues.map((i) => i.message).join(" "));
    Object.assign(shot, patch);
    this.deps.store.commit();
    return shot;
  }

  selectTake(sceneId: string, shotId: string, takeId: string): Shot {
    const shot = this.shot(sceneId, shotId);
    shot.selectedTakeId = this.readyTake(shot, takeId).id;
    this.deps.store.commit();
    return shot;
  }

  approveTake(sceneId: string, shotId: string, takeId: string): Shot {
    const shot = this.shot(sceneId, shotId);
    const take = this.readyTake(shot, takeId);
    if (activeTake(shot)) {
      throw new UserError(409, "Дочекайтесь нового дубля, тоді апрувніть найкращий.");
    }
    shot.approvedTakeId = shot.selectedTakeId = take.id;
    this.deps.store.commit();
    return shot;
  }

  removeApproval(sceneId: string, shotId: string): Shot {
    const shot = this.shot(sceneId, shotId);
    shot.approvedTakeId = null;
    this.deps.store.commit();
    return shot;
  }

  /** Only a scene with a board: there is nothing to look at before that. */
  sceneToShare(sceneId: string): Scene {
    const scene = this.scene(sceneId);
    if (scene.breakdown.status !== "done") {
      throw new UserError(409, "Спершу поділіть сцену на шоти.");
    }
    return scene;
  }

  readNotifications(sceneId?: string): Notification[] {
    const { store } = this.deps;
    for (const notification of store.notifications) {
      if (!sceneId || notification.sceneId === sceneId) notification.read = true;
    }
    store.commit();
    return store.notifications;
  }

  private startBreakdown(scene: Scene): void {
    const { store, llm } = this.deps;
    const startedAt = Date.now();
    scene.breakdown = { status: "running", repair: 0, issues: [], startedAt };
    store.commit();

    breakDownScene({
      sceneText: scene.text,
      // A copy: the list may change while the LLM is thinking.
      characters: [...store.characters],
      llm,
      onRepair: (repair, issues) => {
        scene.breakdown = { status: "running", repair, issues, startedAt };
        store.commit();
      },
    })
      .then((result) => {
        if (result.ok) {
          scene.shots = result.shots.map((draft) => ({
            ...draft,
            id: randomUUID(),
            takes: [],
            selectedTakeId: null,
            approvedTakeId: null,
          }));
          scene.breakdown = {
            status: "done",
            repairs: result.repairs,
            warnings: result.warnings,
          };
        } else {
          scene.breakdown = {
            status: "failed",
            reason: "validation",
            message: "LLM двічі виправляв відповідь, але помилки залишились.",
            issues: result.issues,
          };
        }
      })
      .catch((error) => {
        if (!(error instanceof UserError)) console.error(error);
        scene.breakdown = {
          status: "failed",
          reason: "llm",
          message: error instanceof UserError ? error.message : "Щось зламалось на сервері.",
          issues: [],
        };
      })
      .finally(() => {
        const { breakdown, shots } = scene;
        store.addNotification(
          scene,
          breakdown.status === "done"
            ? {
                type: "breakdown-done",
                shots: shots.length,
                warnings: breakdown.warnings.length,
              }
            : { type: "breakdown-failed" },
        );
        store.commit();
      });
  }

  private enqueue(scene: Scene, shot: Shot): void {
    const take: Take = {
      id: randomUUID(),
      status: "queued",
      createdAt: Date.now(),
      startedAt: null,
      prompt: null,
      imageUrl: null,
      error: null,
    };
    shot.takes.push(take);
    this.addToQueue(scene, shot, take);
  }

  private addToQueue(scene: Scene, shot: Shot, take: Take): void {
    const { queue, store } = this.deps;
    queue.add(store.userId, () => this.runTake(scene, shot, take));
  }

  private async runTake(scene: Scene, shot: Shot, take: Take): Promise<void> {
    const { store, generate } = this.deps;
    take.status = "generating";
    take.startedAt = Date.now();
    take.prompt = buildImagePrompt(shot, store.characters);
    store.commit();

    try {
      const { imageUrl } = await generate(take.prompt);
      take.status = "ready";
      take.imageUrl = imageUrl;
      // Never swap the picture Anya is looking at: only fill an empty frame.
      shot.selectedTakeId ??= take.id;
    } catch (error) {
      if (!(error instanceof GenerationError)) console.error(error);
      take.status = "failed";
      take.error = error instanceof GenerationError ? error.message : "Невідома помилка генерації.";
    }
    this.countFinished(scene, take.status);
    store.commit();
  }

  /** One notification for the whole run, not one for each of a hundred frames. */
  private countFinished(scene: Scene, status: "ready" | "failed"): void {
    const counts = this.finished.get(scene.id) ?? { ready: 0, failed: 0 };
    counts[status]++;
    this.finished.set(scene.id, counts);
    if (scene.shots.some(activeTake)) return;
    this.finished.delete(scene.id);
    this.deps.store.addNotification(scene, { type: "frames", ...counts });
  }

  /** After a restart: put unfinished takes back in line, unblock a cut-off breakdown. */
  private resume(): void {
    const { store } = this.deps;
    const unfinished: { scene: Scene; shot: Shot; take: Take }[] = [];
    for (const scene of store.scenes) {
      if (scene.breakdown.status === "running") {
        scene.breakdown = {
          status: "failed",
          reason: "llm",
          message: "Сервер перезапустився, поки LLM працював. Спробуйте ще раз.",
          issues: [],
        };
      }
      for (const shot of scene.shots) {
        const take = activeTake(shot);
        if (take) unfinished.push({ scene, shot, take });
      }
    }
    // Takes that were already running go first.
    unfinished.sort(
      (a, b) =>
        Number(b.take.status === "generating") - Number(a.take.status === "generating") ||
        a.take.createdAt - b.take.createdAt,
    );
    for (const { take } of unfinished) take.status = "queued";
    for (const { scene, shot, take } of unfinished) this.addToQueue(scene, shot, take);
  }

  private scene(id: string): Scene {
    const scene = this.deps.store.scenes.find((s) => s.id === id);
    if (!scene) throw new UserError(404, "Сцену не знайдено.");
    return scene;
  }

  private shot(sceneId: string, shotId: string): Shot {
    const shot = this.scene(sceneId).shots.find((s) => s.id === shotId);
    if (!shot) throw new UserError(404, "Шот не знайдено.");
    return shot;
  }

  private readyTake(shot: Shot, takeId: string): Take {
    const take = readyTakes(shot).find((t) => t.id === takeId);
    if (!take) throw new UserError(404, "Дубль не знайдено або він ще не готовий.");
    return take;
  }
}

function titleOf(text: string): string {
  return (text.trim().split(/\r?\n/)[0] ?? "").slice(0, 80);
}
