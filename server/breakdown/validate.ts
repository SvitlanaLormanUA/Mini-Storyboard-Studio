import { z } from "zod";
import { checkShot } from "../../shared/rules.ts";
import { FRAMINGS, type Character, type Issue, type ShotDraft } from "../../shared/types.ts";
import { checkDialogue } from "./dialogue.ts";
import { checkParts, parseParts } from "./events.ts";

const shotSchema = z.object({
  n: z.number().int(),
  duration: z.number(),
  setting: z.string().trim().min(1),
  framing: z.enum(FRAMINGS),
  characters: z.array(z.string()),
  outfits: z.record(z.string(), z.string()).default({}),
  action: z.string().trim().min(1),
  line: z.object({ speaker: z.string(), text: z.string() }).nullable().default(null),
  parts: z.array(z.number()).default([]),
});

export interface Validation {
  shots: ShotDraft[];
  /** Broken rules from the brief or lost dialogue: such an answer never reaches the board. */
  errors: Issue[];
  /** Worth another try, but Anya can decide for herself. */
  warnings: Issue[];
}

export function validateAnswer(
  raw: string,
  sceneText: string,
  characters: Character[],
): Validation {
  const parsed = parseJson(raw);
  if (parsed === undefined) {
    return fail(
      "LLM повернув не JSON.",
      "The answer is not valid JSON. Return one JSON object only.",
    );
  }
  const list = (parsed as { shots?: unknown } | null)?.shots;
  if (!Array.isArray(list) || list.length === 0) {
    return fail(
      "У відповіді LLM немає списку шотів.",
      'The answer must be an object with a non-empty "shots" array.',
    );
  }

  const shots: ShotDraft[] = [];
  const errors: Issue[] = [];
  const shown: { n: number; parts: number[] }[] = [];
  list.forEach((item, index) => {
    // Position, not the claimed n: n itself may be missing or wrong.
    const shot = index + 1;
    const result = shotSchema.safeParse(item);
    if (!result.success) {
      for (const issue of result.error.issues) {
        const field = issue.path.join(".") || "shot";
        errors.push({
          shot,
          message: `Поле «${field}» відсутнє або має неправильний формат.`,
          hint: `field "${field}" is invalid: ${issue.message}.`,
        });
      }
      return;
    }
    if (result.data.n !== shot) {
      errors.push({
        shot,
        message: `Збита нумерація: стоїть ${result.data.n}, а має бути ${shot}.`,
        hint: `n is ${result.data.n}, expected ${shot}. Number shots 1, 2, 3 without gaps.`,
      });
    }
    errors.push(...checkShot({ ...result.data, n: shot }, characters));
    const speaker = result.data.line?.speaker;
    if (speaker !== undefined && !characters.some((c) => c.id === speaker)) {
      errors.push({
        shot,
        message: `Репліку говорить «${speaker}», а такого персонажа немає у списку.`,
        hint: `line.speaker "${speaker}" does not exist. Allowed ids: ${characters.map((c) => c.id).join(", ")}.`,
      });
    }
    // The part numbers are only for the check below: the board has no use for them.
    const { parts, ...draft } = result.data;
    shown.push({ n: shot, parts });
    shots.push(draft);
  });

  // Comparing with the scene only makes sense when no shot was dropped above.
  if (shots.length < list.length) return { shots, errors, warnings: [] };
  const { missing, invented } = checkDialogue(sceneText, shots, characters);
  const misplaced = checkParts(parseParts(sceneText, characters), shown);
  return { shots, errors: [...errors, ...missing], warnings: [...misplaced, ...invented] };
}

function fail(message: string, hint: string): Validation {
  return { shots: [], errors: [{ shot: null, message, hint }], warnings: [] };
}

function parseJson(raw: string): unknown {
  // Some free models wrap JSON in a code fence or add a sentence around it.
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end < start) return undefined;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
