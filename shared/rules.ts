import type { Character, Issue, Scene, ShotDraft } from "./types.ts";

export const MIN_DURATION = 2;
export const MAX_DURATION = 6;
export const WORDS_PER_SECOND = 2.5;

export function countWords(text: string): number {
  // A lone dash or ellipsis is not a spoken word.
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function maxWords(duration: number): number {
  return Math.floor(duration * WORDS_PER_SECOND);
}

/**
 * The brief's rules for a single shot. Used for the LLM answer, for Anya's edits
 * on the server and for live hints in the edit form, so they can't drift apart.
 * Who speaks is checked only in the LLM answer: Anya may type any name, e.g. a nurse.
 */
export function checkShot(
  shot: Pick<ShotDraft, "n" | "duration" | "characters" | "outfits" | "line">,
  characters: Character[],
): Issue[] {
  const issues: Issue[] = [];
  const add = (message: string, hint: string) => issues.push({ shot: shot.n, message, hint });
  const known = new Set(characters.map((c) => c.id));
  const allowed = [...known].join(", ");

  if (shot.duration < MIN_DURATION || shot.duration > MAX_DURATION) {
    add(
      `Триває ${shot.duration} с, а можна від ${MIN_DURATION} до ${MAX_DURATION} с.`,
      `duration is ${shot.duration}, must be between ${MIN_DURATION} and ${MAX_DURATION}.`,
    );
  }

  for (const id of new Set(shot.characters)) {
    if (!known.has(id)) {
      add(
        `Персонажа «${id}» немає у списку.`,
        `character "${id}" does not exist. Allowed ids: ${allowed}. Mention other people only in "action".`,
      );
    }
  }

  for (const id of Object.keys(shot.outfits)) {
    if (!shot.characters.includes(id)) {
      add(
        `Описано одяг «${id}», але в кадрі цього персонажа немає.`,
        `outfits has "${id}", who is not in this shot's "characters".`,
      );
    }
  }

  if (shot.line) {
    const words = countWords(shot.line.text);
    const limit = maxWords(shot.duration);
    if (words === 0) {
      add("Репліка порожня.", "line.text is empty. Use null when nobody speaks.");
    } else if (words > limit) {
      add(
        `Репліка не вміщується: ${words} сл., а за ${shot.duration} с можна вимовити до ${limit}.`,
        `line has ${words} words but ${shot.duration}s fits at most ${limit}. Split it across several consecutive shots or extend the shot (max ${MAX_DURATION}s). Do not cut words.`,
      );
    }
  }

  return issues;
}

/** Ids of characters who are in some shot or speak in it: these can't be removed. */
export function usedCharacters(scenes: Scene[]): Set<string> {
  const shots = scenes.flatMap((scene) => scene.shots);
  return new Set(shots.flatMap((s) => (s.line ? [...s.characters, s.line.speaker] : s.characters)));
}
