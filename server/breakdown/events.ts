import type { Character, Issue } from "../../shared/types.ts";
import { findSpeaker } from "./dialogue.ts";

const HEADING = /^\s*(INT|EXT|I\/E|ІНТ|ЕКСТ)[./\s]/;

interface Part {
  /** The paragraph as written. */
  source: string;
  /** What happens in it, without headings and speech. May be empty. */
  action: string;
}

/** Paragraphs of the scene in order, except the ones that are only a heading. */
export function parseParts(sceneText: string, characters: Character[]): Part[] {
  return sceneText
    .split(/\r?\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((source) => source.split(/\r?\n/).some((row) => row.trim() && !HEADING.test(row)))
    .map((source) => {
      const rows = source.split(/\r?\n/).filter((row) => row.trim() && !HEADING.test(row));
      // Everything after "NAME:" is speech, up to the empty line.
      const speech = rows.findIndex((row) => findSpeaker(row, characters));
      const action = (speech === -1 ? rows : rows.slice(0, speech))
        .map((row) => row.trim())
        .join(" ");
      return { source, action };
    });
}

/**
 * Compares the parts of the scene that each shot claims to show with the scene itself.
 * Lost speech is checked word for word elsewhere, so only lost action matters here.
 * The numbers come from the LLM and it can get one wrong, so this asks for a repair but
 * doesn't throw a finished board away.
 */
export function checkParts(parts: Part[], shots: { n: number; parts: number[] }[]): Issue[] {
  const covered = new Set(shots.flatMap((shot) => shot.parts));
  const issues: Issue[] = [];

  parts.forEach(({ action }, index) => {
    const number = index + 1;
    if (!action || covered.has(number)) return;
    const start = action.length > 60 ? `${action.slice(0, 60).trim()}…` : action;
    issues.push({
      shot: null,
      message: `Можливо, у шотах бракує події «${start}».`,
      hint: `part [${number}] is not in "parts" of any shot: "${action}". Add a shot that shows it, or add the number to the shot that already does.`,
    });
  });

  let latest = 0;
  for (const shot of shots) {
    if (shot.parts.length === 0) continue;
    const first = Math.min(...shot.parts);
    if (first < latest) {
      issues.push({
        shot: shot.n,
        message: "Можливо, шот стоїть не на своєму місці: у сцені це відбувається раніше.",
        hint: `it shows part [${first}] after a shot that shows part [${latest}]. Put the shots in the order of the scene.`,
      });
    }
    latest = Math.max(latest, first);
  }
  return issues;
}
