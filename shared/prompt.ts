import type { Character, Framing, ShotDraft } from "./types.ts";

const FRAMING_TEXT: Record<Framing, string> = {
  wide: "Wide shot",
  medium: "Medium shot",
  "close-up": "Close-up",
  "over-shoulder": "Over-the-shoulder shot",
  insert: "Insert shot, detail",
};

/**
 * Image prompt for a shot. Appearance comes from the character card, never from
 * the LLM, so Maya looks the same in every frame.
 */
export function buildImagePrompt(
  shot: Pick<ShotDraft, "framing" | "setting" | "action" | "characters" | "outfits">,
  characters: Character[],
): string {
  const people = shot.characters.flatMap((id) => {
    const c = characters.find((item) => item.id === id);
    return c ? [`${c.name}: ${c.look}, wearing ${shot.outfits[id] || c.outfit}.`] : [];
  });
  return [
    `${FRAMING_TEXT[shot.framing]}. ${shot.setting}.`,
    `${shot.action.replace(/[.\s]+$/, "")}.`,
    ...people,
    "Vertical 9:16, cinematic lighting, no text.",
  ].join(" ");
}
