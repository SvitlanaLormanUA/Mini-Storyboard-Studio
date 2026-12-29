import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Character, Scene } from "../shared/types.ts";
import { characters } from "./characters.ts";

interface Data {
  scenes: Scene[];
  characters: Character[];
}

/** Scenes and characters in memory, mirrored to one JSON file on every change. */
export class Store {
  readonly scenes: Scene[];
  readonly characters: Character[];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly file: string) {
    const data = this.load();
    this.scenes = data.scenes;
    this.characters = data.characters;
  }

  /** Call after mutating the data: writes the file, then tells the subscribers. */
  commit(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    // Write aside and rename, so a crash can't leave half a file behind.
    const temp = `${this.file}.tmp`;
    const data: Data = { scenes: this.scenes, characters: this.characters };
    writeFileSync(temp, JSON.stringify(data, null, 2));
    renameSync(temp, this.file);
    this.notify();
  }

  notify(): void {
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private load(): Data {
    const empty: Data = { scenes: [], characters: [...characters] };
    if (!existsSync(this.file)) return empty;
    try {
      const data = JSON.parse(readFileSync(this.file, "utf8"));
      if (!Array.isArray(data.scenes)) throw new Error("scenes is not an array");
      // Files written before characters could be added have no such field.
      return { ...empty, ...data };
    } catch (error) {
      const backup = `${this.file}.broken-${Date.now()}`;
      renameSync(this.file, backup);
      console.error(
        `Файл даних пошкоджений, збережено як ${backup}. Починаємо з порожнього.`,
        error,
      );
      return empty;
    }
  }
}
