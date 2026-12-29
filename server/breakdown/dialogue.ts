import type { Character, Issue, ShotDraft } from "../../shared/types.ts";

/** Lines written as "NAME: text", continued until an empty line. */
export function parseDialogue(sceneText: string, characters: Character[]) {
  const lines: { speaker: Character; text: string }[] = [];
  let current: (typeof lines)[number] | null = null;

  for (const row of sceneText.split(/\r?\n/)) {
    const match = row.match(/^\s*([^:()]+?)\s*(?:\([^)]*\))?\s*:\s*(.*)$/);
    const name = match?.[1]?.toLowerCase();
    const speaker = characters.find((c) => c.name.toLowerCase() === name);
    if (match && speaker) {
      current = { speaker, text: match[2] ?? "" };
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
 * Not one of the brief's rules, so it is a warning and never blocks the board.
 */
export function checkDialogue(
  sceneText: string,
  shots: ShotDraft[],
  characters: Character[],
): Issue[] {
  const script = parseDialogue(sceneText, characters);
  if (script.length === 0) return [];
  const issues: Issue[] = [];

  for (const { speaker, text } of script) {
    const spoken = shots.flatMap((s) => (s.line?.speaker === speaker.id ? [s.line.text] : []));
    if (!normalize(spoken.join(" ")).includes(normalize(text))) {
      const start = text.split(/\s+/).slice(0, 5).join(" ");
      issues.push({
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
      issues.push({
        shot: shot.n,
        message: "Такої репліки немає у сцені.",
        hint: `line "${text}" is not in the scene. Use only ${speaker}'s original words.`,
      });
    }
  }
  return issues;
}
