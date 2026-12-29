import type { Character, Issue, ShotDraft } from "../../shared/types.ts";

/** The known character and the words of a row like "NAME: text" or "NAME (quietly): text". */
export function findSpeaker(row: string, characters: Character[]) {
  const match = row.match(/^\s*([^:()]+?)\s*(?:\([^)]*\))?\s*:\s*(.*)$/);
  const name = match?.[1]?.toLowerCase();
  const speaker = characters.find((c) => c.name.toLowerCase() === name);
  return speaker && { speaker, text: match?.[2] ?? "" };
}

/** Lines written as "NAME: text", continued until an empty line. */
export function parseDialogue(sceneText: string, characters: Character[]) {
  const lines: { speaker: Character; text: string }[] = [];
  let current: (typeof lines)[number] | null = null;

  for (const row of sceneText.split(/\r?\n/)) {
    const found = findSpeaker(row, characters);
    if (found) {
      current = found;
      lines.push(current);
    } else if (!row.trim()) {
      current = null;
    } else if (current) {
      current.text += ` ${row.trim()}`;
    }
  }
  return lines;
}

const normalize = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim()} `;

/**
 * Catches the quiet failure: an LLM asked to fit a long line tends to shorten it.
 * A missing line blocks the board: a scene can't be edited without it. An invented one
 * is only worth a warning, since Anya sees it on the card and can remove it.
 */
export function checkDialogue(
  sceneText: string,
  shots: ShotDraft[],
  characters: Character[],
): { missing: Issue[]; invented: Issue[] } {
  const script = parseDialogue(sceneText, characters);
  const missing: Issue[] = [];
  const invented: Issue[] = [];
  if (script.length === 0) return { missing, invented };

  for (const { speaker, text } of script) {
    const spoken = shots.flatMap((s) => (s.line?.speaker === speaker.id ? [s.line.text] : []));
    if (!normalize(spoken.join(" ")).includes(normalize(text))) {
      const start = text.split(/\s+/).slice(0, 5).join(" ");
      missing.push({
        shot: null,
        message: `Репліка ${speaker.name} «${start}…» передана не повністю або не дослівно.`,
        hint: `${speaker.name}'s line must be kept word for word across consecutive shots: "${text}"`,
      });
    }
  }

  for (const shot of shots) {
    if (!shot.line) continue;
    const { speaker, text } = shot.line;
    const original = script.filter((l) => l.speaker.id === speaker).map((l) => l.text);
    if (!original.some((source) => normalize(source).includes(normalize(text)))) {
      invented.push({
        shot: shot.n,
        message: "Такої репліки немає у сцені.",
        hint: `line "${text}" is not in the scene. Use only ${speaker}'s original words.`,
      });
    }
  }
  return { missing, invented };
}
