import type { Character, Issue, ShotDraft } from "../../shared/types.ts";
import type { Llm } from "../llm/client.ts";
import { firstMessages, repairMessage } from "./prompt.ts";
import { validateAnswer } from "./validate.ts";

/** First answer + at most this many corrections. */
export const MAX_REPAIRS = 2;

export type BreakdownResult =
  | { ok: true; shots: ShotDraft[]; repairs: number; warnings: Issue[] }
  | { ok: false; issues: Issue[] };

interface Input {
  sceneText: string;
  characters: Character[];
  llm: Llm;
  onRepair?: (repair: number, issues: Issue[]) => void;
}

export async function breakDownScene(input: Input): Promise<BreakdownResult> {
  const { sceneText, characters, llm, onRepair } = input;
  const messages = firstMessages(sceneText, characters);
  let usable: Extract<BreakdownResult, { ok: true }> | null = null;
  let issues: Issue[] = [];

  for (let repair = 0; repair <= MAX_REPAIRS; repair++) {
    if (repair > 0) onRepair?.(repair, issues);

    let raw: string;
    try {
      raw = await llm.complete(messages);
    } catch (error) {
      // A valid answer with warnings beats losing everything to a rate limit.
      if (usable) return usable;
      throw error;
    }

    const { shots, errors, warnings } = validateAnswer(raw, sceneText, characters);
    if (errors.length === 0) {
      if (warnings.length === 0) return { ok: true, shots, repairs: repair, warnings };
      if (!usable || warnings.length < usable.warnings.length) {
        usable = { ok: true, shots, repairs: repair, warnings };
      }
    }
    issues = [...errors, ...warnings];
    messages.push({ role: "assistant", content: raw }, repairMessage(issues));
  }

  return usable ?? { ok: false, issues };
}
